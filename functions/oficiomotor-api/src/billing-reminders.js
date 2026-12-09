// Elegibilidade de lembretes de cobrança/teste.
//
// Módulo puro: apenas calcula SE uma oficina estaria em uma janela de aviso
// em uma data. Não envia e-mail/mensagem, não agenda job e não grava nada.
// A ativação do envio exige decisão de canal/provedor e consentimento/base
// legal definidos fora deste código (ver FASE2_ATIVACAO.md).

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
