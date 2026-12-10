// Elegibilidade de lembretes de cobrança/teste.
//
// Módulo puro: apenas calcula SE uma oficina estaria em uma janela de aviso
// em uma data. Não envia e-mail/mensagem, não agenda job e não grava nada.
// A ativação do envio exige decisão de canal/provedor e consentimento/base
// legal definidos fora deste código (ver BILLING_REMINDERS.md).

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function todayInSaoPaulo(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function parseDateOnly(value) {
  const text = String(value ?? "").slice(0, 10);
  if (!DATE_RE.test(text)) return null;
  const time = Date.parse(text + "T00:00:00Z");
  return Number.isFinite(time) ? text : null;
}

export function daysBetween(fromDate, toDate) {
  const from = parseDateOnly(fromDate);
  const to = parseDateOnly(toDate);
  if (!from || !to) return null;
  return Math.round(
    (Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000,
  );
}

// Janelas (dias até a data de referência; negativo = já passou).
// Teste: avisar 3 e 1 dia antes do fim, no último dia e 1 dia após encerrar.
// Assinatura paga: 5 e 2 dias antes do vencimento, no vencimento, 1 dia após
// (início da tolerância de 5 dias já existente) e no último dia de tolerância.
export const TRIAL_REMINDER_WINDOWS = Object.freeze([3, 1, 0, -1]);
export const BILLING_REMINDER_WINDOWS = Object.freeze([5, 2, 0, -1, -5]);

function windowName(days) {
  if (days > 1) return `faltam_${days}_dias`;
  if (days === 1) return "falta_1_dia";
  if (days === 0) return "hoje";
  if (days === -1) return "ontem";
  return `ha_${Math.abs(days)}_dias`;
}

/**
 * @param {object} office linha da oficina (status_assinatura, teste_ate,
 *   vencimento_assinatura, cancelamento_agendado)
 * @param {string} [today] data YYYY-MM-DD (padrão: hoje em America/Sao_Paulo)
 * @returns {{elegivel: boolean, tipo: string|null, janela: string|null,
 *   dias_para_referencia: number|null, motivo: string}}
 */
export function billingReminderEligibility(office, today = todayInSaoPaulo()) {
  const status = String(office?.status_assinatura ?? "");

  if (status === "teste") {
    const days = daysBetween(today, office?.teste_ate);
    if (days === null) {
      return { elegivel: false, tipo: "teste", janela: null, dias_para_referencia: null, motivo: "teste_sem_data" };
    }
    const eligible = TRIAL_REMINDER_WINDOWS.includes(days);
    return {
      elegivel: eligible,
      tipo: "teste",
      janela: eligible ? windowName(days) : null,
      dias_para_referencia: days,
      motivo: eligible ? "fim_do_teste_proximo" : "fora_da_janela",
    };
  }

  if (status === "ativo") {
    if (office?.cancelamento_agendado === true) {
      return { elegivel: false, tipo: "assinatura", janela: null, dias_para_referencia: daysBetween(today, office?.vencimento_assinatura), motivo: "cancelamento_agendado" };
    }
    const days = daysBetween(today, office?.vencimento_assinatura);
    if (days === null) {
      return { elegivel: false, tipo: "assinatura", janela: null, dias_para_referencia: null, motivo: "assinatura_sem_vencimento" };
    }
    const eligible = BILLING_REMINDER_WINDOWS.includes(days);
    return {
      elegivel: eligible,
      tipo: "assinatura",
      janela: eligible ? windowName(days) : null,
      dias_para_referencia: days,
      motivo: eligible
        ? (days < 0 ? "vencimento_em_tolerancia" : "vencimento_proximo")
        : "fora_da_janela",
    };
  }

  return {
    elegivel: false,
    tipo: null,
    janela: null,
    dias_para_referencia: null,
    motivo: status === "bloqueado" ? "oficina_bloqueada" : "status_desconhecido",
  };
}

// ---------------------------------------------------------------------------
// Prévia da régua de cobrança (sem envio) e trava de disparo.
//
// A prévia é apenas leitura para o painel administrativo: monta o texto
// sugerido por oficina elegível e a chave de antiduplicação que um futuro
// envio deverá gravar ANTES de disparar (ver BILLING_REMINDERS.md). Nada aqui
// envia e-mail/WhatsApp, agenda job ou grava no banco.

export const BILLING_REMINDERS_SEND_FLAG = "BILLING_REMINDERS_SEND_ENABLED";

// Desligada por padrão: só o valor exato "true" (sem caixa) liga a flag.
export function billingRemindersSendEnabled(env = {}) {
  return String(env?.[BILLING_REMINDERS_SEND_FLAG] ?? "").trim().toLowerCase() === "true";
}

// Trava fail-closed do disparo. Mesmo com a flag ligada, esta Function não
// tem provedor de envio configurado (o Gmail SMTP existente fica na Function
// pública, só para confirmação/recuperação de conta) nem a tabela de
// antiduplicação; portanto o disparo continua proibido até essas peças
// existirem e serem aprovadas. Nunca retorna permitido nesta versão.
export function billingReminderDispatchGuard(env = {}) {
  if (!billingRemindersSendEnabled(env)) {
    return { permitido: false, envio_habilitado: false, motivo: "envio_desabilitado_por_flag" };
  }
  return { permitido: false, envio_habilitado: true, motivo: "provedor_de_envio_nao_configurado" };
}

function formatDateBr(dateOnly) {
  const [year, month, day] = String(dateOnly).slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

function formatBrlFromCents(cents) {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function planLabel(plano) {
  return plano === "completo" ? "Completo" : plano === "basico" ? "Básico" : null;
}

// Chave determinística de antiduplicação: uma oficina recebe no máximo um
// lembrete por (tipo, data de referência, janela). Um futuro envio deve
// inserir esta chave em tabela com índice único antes de disparar; se a
// inserção conflitar, o lembrete já foi tratado e não deve ser reenviado.
export function billingReminderDedupeKey({ oficina_id, tipo, janela, data_referencia } = {}) {
  const parts = [oficina_id, tipo, data_referencia, janela].map((v) => String(v ?? "").trim());
  if (parts.some((v) => !v)) return null;
  return `lembrete:${parts.join(":")}`;
}

/**
 * Monta a prévia do lembrete de uma oficina, ou null se ela não estiver
 * elegível hoje. Não envia nada.
 * @param {object} office linha da oficina ($id/id, nome, plano,
 *   status_assinatura, teste_ate, vencimento_assinatura, cancelamento_agendado)
 * @param {{today?: string, preco_centavos?: number|null}} [options]
 */
export function buildBillingReminderPreview(office, { today = todayInSaoPaulo(), preco_centavos = null } = {}) {
  const eligibility = billingReminderEligibility(office, today);
  if (!eligibility.elegivel) return null;

  const oficinaId = office?.$id ?? office?.id ?? null;
  const nome = String(office?.nome ?? "").trim() || "sua oficina";
  const dataReferencia = String(
    eligibility.tipo === "teste" ? office?.teste_ate : office?.vencimento_assinatura,
  ).slice(0, 10);
  const days = eligibility.dias_para_referencia;
  const plano = planLabel(office?.plano);
  const precoCentavos =
    Number.isSafeInteger(Number(preco_centavos)) && Number(preco_centavos) > 0
      ? Number(preco_centavos)
      : null;
  const precoTexto = precoCentavos ? ` de ${formatBrlFromCents(precoCentavos)}/mês` : "";
  const dataTexto = formatDateBr(dataReferencia);

  let assunto;
  let corpo;
  if (eligibility.tipo === "teste") {
    const quando = days > 1 ? `termina em ${days} dias (${dataTexto})`
      : days === 1 ? `termina amanhã (${dataTexto})`
      : days === 0 ? `termina hoje (${dataTexto})`
      : `terminou ontem (${dataTexto})`;
    assunto = `Seu teste grátis do Ofício do Motor ${days < 0 ? "terminou" : "está acabando"}`;
    corpo =
      `Olá, ${nome}! Seu teste grátis do Ofício do Motor ${quando}. ` +
      `Para continuar usando o sistema sem interrupção, escolha um plano` +
      `${plano ? ` (o seu atual é o ${plano}${precoTexto})` : precoTexto} e pague via Pix ` +
      `em https://oficiodomotor.pages.dev. Se já assinou, ignore esta mensagem.`;
  } else {
    const quando = days > 1 ? `vence em ${days} dias (${dataTexto})`
      : days === 1 ? `vence amanhã (${dataTexto})`
      : days === 0 ? `vence hoje (${dataTexto})`
      : days === -1 ? `venceu ontem (${dataTexto}) e está no período de tolerância`
      : `venceu em ${dataTexto} e hoje é o último dia de tolerância`;
    assunto = days < 0
      ? "Sua assinatura do Ofício do Motor venceu"
      : "Sua assinatura do Ofício do Motor está vencendo";
    corpo =
      `Olá, ${nome}! A assinatura${plano ? ` do plano ${plano}` : ""}${precoTexto} ` +
      `do Ofício do Motor ${quando}. Para renovar via Pix e manter o acesso, ` +
      `acesse https://oficiodomotor.pages.dev. Se já pagou, ignore esta mensagem.`;
  }

  return {
    oficina_id: oficinaId,
    oficina_nome: nome,
    plano: office?.plano ?? null,
    status_assinatura: office?.status_assinatura ?? null,
    tipo: eligibility.tipo,
    janela: eligibility.janela,
    dias_para_referencia: days,
    data_referencia: dataReferencia,
    preco_centavos: precoCentavos,
    assunto,
    texto: corpo,
    chave_antiduplicacao: billingReminderDedupeKey({
      oficina_id: oficinaId,
      tipo: eligibility.tipo,
      janela: eligibility.janela,
      data_referencia: dataReferencia,
    }),
    envio_habilitado: false,
  };
}
