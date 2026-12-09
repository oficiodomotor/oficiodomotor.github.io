// Métricas administrativas agregadas, derivadas apenas de dados já existentes
// (oficinas, pagamentos Pix e preços dos planos). Sem PII: só contagens e somas.
//
// Definições e limites (também em FASE2_ATIVACAO.md):
// - MRR estimado: soma do preço vigente do plano das oficinas com status
//   "ativo" e vencimento hoje ou no futuro (ou sem vencimento cadastrado,
//   caso legado contado à parte). Não inclui tolerância vencida, teste nem
//   bloqueadas. É estimativa de receita recorrente contratada, não caixa:
//   a cobrança é Pix mensal avulso, sem débito automático.
// - Conversão trial→pago de coorte NÃO é calculável com os dados atuais
//   (não há registro de quando cada oficina saiu do trial). Em vez disso,
//   expomos quantas oficinas já tiveram ao menos um pagamento confirmado e
//   essa participação sobre o total, sem chamar isso de conversão.
// - Receita Pix recente: pagamentos com status "confirmado" pela data de
//   confirmação (confirmado_em), últimos 30 dias e mês corrente
//   (America/Sao_Paulo).

import { billingReminderEligibility, daysBetween, todayInSaoPaulo } from "./billing-reminders.js";

function cents(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : 0;
}

function dateOnlyInSaoPaulo(value) {
  const time = Date.parse(String(value ?? ""));
  if (!Number.isFinite(time)) return null;
  return todayInSaoPaulo(new Date(time));
}

export function computeAdminMetrics({ offices = [], payments = [], plans = [], now = new Date() } = {}) {
  const today = todayInSaoPaulo(now);
  const priceByPlan = new Map(
    plans.map((plan) => [String(plan.plano ?? ""), cents(plan.preco_centavos)]),
  );

  const counts = {
    total: offices.length,
    teste_ativo: 0,
    teste_encerrado: 0,
    ativo: 0,
    ativo_sem_vencimento: 0,
    em_tolerancia: 0,
    vencido_bloqueado: 0,
    bloqueado: 0,
    cancelamento_agendado: 0,
    cancelado_efetivo: 0,
    outro_status: 0,
  };
  let mrrCents = 0;
  let mrrOffices = 0;
  let mrrWithoutPrice = 0;
  let dueNext7Count = 0;
  let dueNext7Cents = 0;
  let trialEndingNext3 = 0;
  const reminderWindows = {};

  for (const office of offices) {
    const status = String(office?.status_assinatura ?? "");
    const cancelled = office?.cancelamento_agendado === true;
    if (cancelled) counts.cancelamento_agendado += 1;

    if (status === "teste") {
      const days = daysBetween(today, office?.teste_ate);
      if (days !== null && days >= 0) {
        counts.teste_ativo += 1;
        if (days <= 3) trialEndingNext3 += 1;
      } else {
        counts.teste_encerrado += 1;
      }
    } else if (status === "ativo") {
      const days = daysBetween(today, office?.vencimento_assinatura);
      if (days === null) {
        counts.ativo += 1;
        counts.ativo_sem_vencimento += 1;
      } else if (days >= 0) {
        counts.ativo += 1;
        if (!cancelled && days <= 7) {
          dueNext7Count += 1;
          dueNext7Cents += priceByPlan.get(String(office?.plano ?? "")) ?? 0;
        }
      } else if (cancelled) {
        counts.cancelado_efetivo += 1;
      } else if (days >= -5) {
        counts.em_tolerancia += 1;
      } else {
        counts.vencido_bloqueado += 1;
      }

      // MRR: somente período pago vigente (inclui legado sem vencimento).
      if (days === null || days >= 0) {
        const price = priceByPlan.get(String(office?.plano ?? ""));
        if (price === undefined) {
          mrrWithoutPrice += 1;
        } else {
          mrrCents += price;
          mrrOffices += 1;
        }
      }
    } else if (status === "bloqueado") {
      counts.bloqueado += 1;
    } else {
      counts.outro_status += 1;
    }

    const reminder = billingReminderEligibility(office, today);
    if (reminder.elegivel) {
      const key = `${reminder.tipo}:${reminder.janela}`;
      reminderWindows[key] = (reminderWindows[key] ?? 0) + 1;
    }
  }

  const confirmed = payments.filter((payment) => payment?.status === "confirmado");
  const officesWithConfirmedPayment = new Set(
    confirmed.map((payment) => payment?.oficina_id).filter(Boolean),
  ).size;

  let revenue30Cents = 0;
  let revenue30Count = 0;
  let revenueMonthCents = 0;
  let revenueMonthCount = 0;
  const monthPrefix = today.slice(0, 7);
  for (const payment of confirmed) {
    const confirmedDate = dateOnlyInSaoPaulo(payment?.confirmado_em);
    if (!confirmedDate) continue;
    const ageDays = daysBetween(confirmedDate, today);
    if (ageDays !== null && ageDays >= 0 && ageDays < 30) {
      revenue30Cents += cents(payment?.valor_centavos);
      revenue30Count += 1;
    }
    if (confirmedDate.startsWith(monthPrefix)) {
      revenueMonthCents += cents(payment?.valor_centavos);
      revenueMonthCount += 1;
    }
  }

  return {
    gerado_em: now.toISOString(),
    referencia_data: today,
    oficinas: counts,
    mrr_estimado: {
      valor: mrrCents / 100,
      oficinas_incluidas: mrrOffices,
      oficinas_sem_preco_conhecido: mrrWithoutPrice,
    },
    pagamentos_confirmados: {
      oficinas_com_pagamento: officesWithConfirmedPayment,
      participacao_sobre_total: offices.length
        ? Math.round((officesWithConfirmedPayment / offices.length) * 1000) / 1000
        : null,
      receita_ultimos_30_dias: revenue30Cents / 100,
      pagamentos_ultimos_30_dias: revenue30Count,
      receita_mes_corrente: revenueMonthCents / 100,
      pagamentos_mes_corrente: revenueMonthCount,
    },
    vencimentos: {
      assinaturas_proximos_7_dias: dueNext7Count,
      valor_proximos_7_dias: dueNext7Cents / 100,
      testes_encerrando_proximos_3_dias: trialEndingNext3,
    },
    lembretes_elegiveis_hoje: reminderWindows,
  };
}
