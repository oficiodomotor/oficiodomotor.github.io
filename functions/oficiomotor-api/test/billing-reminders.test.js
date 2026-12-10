import test from "node:test";
import assert from "node:assert/strict";
import {
  billingReminderDispatchGuard,
  billingReminderEligibility,
  billingRemindersSendEnabled,
  buildBillingReminderPreview,
} from "../src/billing-reminders.js";

const today = "2026-12-09";

test("trial reminder windows are 3, 1, 0 and -1 days", () => {
  const office = (teste_ate) => ({ status_assinatura: "teste", teste_ate });
  assert.equal(billingReminderEligibility(office("2026-12-12"), today).janela, "faltam_3_dias");
  assert.equal(billingReminderEligibility(office("2026-12-10"), today).janela, "falta_1_dia");
  assert.equal(billingReminderEligibility(office("2026-12-09"), today).janela, "hoje");
  assert.equal(billingReminderEligibility(office("2026-12-08"), today).janela, "ontem");
  assert.equal(billingReminderEligibility(office("2026-12-11"), today).elegivel, false);
  assert.equal(billingReminderEligibility(office(null), today).motivo, "teste_sem_data");
});

test("billing reminder windows cover due date and tolerance", () => {
  const office = (vencimento_assinatura, extra = {}) => ({
    status_assinatura: "ativo",
    vencimento_assinatura,
    ...extra,
  });
  assert.equal(billingReminderEligibility(office("2026-12-14"), today).janela, "faltam_5_dias");
  assert.equal(billingReminderEligibility(office("2026-12-11"), today).janela, "faltam_2_dias");
  assert.equal(billingReminderEligibility(office("2026-12-09"), today).janela, "hoje");
  assert.equal(billingReminderEligibility(office("2026-12-08"), today).motivo, "vencimento_em_tolerancia");
  assert.equal(billingReminderEligibility(office("2026-12-04"), today).janela, "ha_5_dias");
  assert.equal(billingReminderEligibility(office("2026-12-20"), today).elegivel, false);
});

test("cancelled, blocked and dateless offices are not eligible", () => {
  assert.equal(
    billingReminderEligibility(
      { status_assinatura: "ativo", vencimento_assinatura: "2026-12-09", cancelamento_agendado: true },
      today,
    ).motivo,
    "cancelamento_agendado",
  );
  assert.equal(
    billingReminderEligibility({ status_assinatura: "bloqueado" }, today).motivo,
    "oficina_bloqueada",
  );
  assert.equal(
    billingReminderEligibility({ status_assinatura: "ativo", vencimento_assinatura: null }, today).motivo,
    "assinatura_sem_vencimento",
  );
});

test("preview builds suggested text and a stable dedupe key without sending", () => {
  const office = {
    $id: "office-1", nome: "Oficina Exemplo", plano: "basico",
    status_assinatura: "ativo", vencimento_assinatura: "2026-12-14",
  };
  const preview = buildBillingReminderPreview(office, { today, preco_centavos: 4990 });
  assert.equal(preview.janela, "faltam_5_dias");
  assert.equal(preview.envio_habilitado, false);
  assert.match(preview.texto, /Oficina Exemplo/);
  assert.match(preview.texto, /R\$\s?49,90\/mês/);
  assert.match(preview.texto, /14\/12\/2026/);
  assert.equal(
    preview.chave_antiduplicacao,
    "lembrete:office-1:assinatura:2026-12-14:faltam_5_dias",
  );
  const again = buildBillingReminderPreview(office, { today, preco_centavos: 4990 });
  assert.equal(again.chave_antiduplicacao, preview.chave_antiduplicacao);
  const otherWindow = buildBillingReminderPreview(office, { today: "2026-12-12" });
  assert.notEqual(otherWindow.chave_antiduplicacao, preview.chave_antiduplicacao);
});

test("preview covers trial end and returns null outside the windows", () => {
  const trial = buildBillingReminderPreview(
    { $id: "office-2", nome: "Moto Peças", status_assinatura: "teste", teste_ate: "2026-12-08" },
    { today },
  );
  assert.equal(trial.tipo, "teste");
  assert.match(trial.texto, /terminou ontem/);
  assert.equal(
    buildBillingReminderPreview(
      { $id: "office-3", status_assinatura: "ativo", vencimento_assinatura: "2026-12-20" },
      { today },
    ),
    null,
  );
});

test("dispatch guard is fail-closed with the flag off or on", () => {
  assert.equal(billingRemindersSendEnabled({}), false);
  assert.equal(billingRemindersSendEnabled({ BILLING_REMINDERS_SEND_ENABLED: "sim" }), false);
  assert.equal(billingRemindersSendEnabled({ BILLING_REMINDERS_SEND_ENABLED: "true" }), true);
  assert.deepEqual(billingReminderDispatchGuard({}), {
    permitido: false, envio_habilitado: false, motivo: "envio_desabilitado_por_flag",
  });
  assert.deepEqual(
    billingReminderDispatchGuard({ BILLING_REMINDERS_SEND_ENABLED: "true" }),
    { permitido: false, envio_habilitado: true, motivo: "provedor_de_envio_nao_configurado" },
  );
});
