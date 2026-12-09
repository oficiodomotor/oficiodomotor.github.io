import test from "node:test";
import assert from "node:assert/strict";
import { computeAdminMetrics } from "../src/admin-metrics.js";

// 2026-12-09 15:00 UTC = 2026-12-09 em America/Sao_Paulo.
const now = new Date("2026-12-09T15:00:00Z");
const plans = [
  { plano: "basico", preco_centavos: 4990 },
  { plano: "completo", preco_centavos: 7990 },
];

test("metrics classify offices and estimate MRR from current prices", () => {
  const offices = [
    { $id: "a", plano: "basico", status_assinatura: "ativo", vencimento_assinatura: "2026-12-20" },
    { $id: "b", plano: "completo", status_assinatura: "ativo", vencimento_assinatura: "2026-12-12" },
    { $id: "c", plano: "basico", status_assinatura: "ativo", vencimento_assinatura: null },
    { $id: "d", plano: "completo", status_assinatura: "ativo", vencimento_assinatura: "2026-12-07" },
    { $id: "e", plano: "basico", status_assinatura: "ativo", vencimento_assinatura: "2026-11-20" },
    { $id: "f", plano: "basico", status_assinatura: "teste", teste_ate: "2026-12-11" },
    { $id: "g", plano: "basico", status_assinatura: "teste", teste_ate: "2026-12-01" },
    { $id: "h", plano: "basico", status_assinatura: "bloqueado" },
    { $id: "i", plano: "completo", status_assinatura: "ativo", vencimento_assinatura: "2026-12-01", cancelamento_agendado: true },
  ];
  const metrics = computeAdminMetrics({ offices, payments: [], plans, now });
  assert.equal(metrics.referencia_data, "2026-12-09");
  assert.deepEqual(metrics.oficinas, {
    total: 9,
    teste_ativo: 1,
    teste_encerrado: 1,
    ativo: 3,
    ativo_sem_vencimento: 1,
    em_tolerancia: 1,
    vencido_bloqueado: 1,
    bloqueado: 1,
    cancelamento_agendado: 1,
    cancelado_efetivo: 1,
    outro_status: 0,
  });
  // MRR: a (49,90) + b (79,90) + c legado sem vencimento (49,90).
  assert.equal(metrics.mrr_estimado.valor, 179.7);
  assert.equal(metrics.mrr_estimado.oficinas_incluidas, 3);
  assert.equal(metrics.vencimentos.assinaturas_proximos_7_dias, 1);
  assert.equal(metrics.vencimentos.valor_proximos_7_dias, 79.9);
  assert.equal(metrics.vencimentos.testes_encerrando_proximos_3_dias, 1);
  assert.equal(metrics.lembretes_elegiveis_hoje["teste:faltam_2_dias"], undefined);
  assert.equal(metrics.lembretes_elegiveis_hoje["assinatura:faltam_5_dias"], undefined);
});

test("confirmed Pix revenue uses confirmation date and distinct offices", () => {
  const payments = [
    { oficina_id: "a", status: "confirmado", valor_centavos: 4990, confirmado_em: "2026-12-08T15:00:00Z" },
    { oficina_id: "a", status: "confirmado", valor_centavos: 4990, confirmado_em: "2026-11-20T15:00:00Z" },
    { oficina_id: "b", status: "confirmado", valor_centavos: 7990, confirmado_em: "2026-10-01T15:00:00Z" },
    { oficina_id: "c", status: "aguardando_pagamento", valor_centavos: 4990, confirmado_em: null },
    { oficina_id: "d", status: "expirado", valor_centavos: 4990, confirmado_em: "2026-12-08T15:00:00Z" },
  ];
  const offices = [{ $id: "a" }, { $id: "b" }, { $id: "c" }, { $id: "d" }];
  const metrics = computeAdminMetrics({ offices, payments, plans, now });
  assert.equal(metrics.pagamentos_confirmados.oficinas_com_pagamento, 2);
  assert.equal(metrics.pagamentos_confirmados.participacao_sobre_total, 0.5);
  assert.equal(metrics.pagamentos_confirmados.receita_ultimos_30_dias, 99.8);
  assert.equal(metrics.pagamentos_confirmados.pagamentos_ultimos_30_dias, 2);
  assert.equal(metrics.pagamentos_confirmados.receita_mes_corrente, 49.9);
});

test("metrics tolerate empty data without inventing conversion", () => {
  const metrics = computeAdminMetrics({ offices: [], payments: [], plans: [], now });
  assert.equal(metrics.mrr_estimado.valor, 0);
  assert.equal(metrics.pagamentos_confirmados.participacao_sobre_total, null);
});
