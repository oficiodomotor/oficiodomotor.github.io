import test from "node:test";
import assert from "node:assert/strict";
import { billingReminderEligibility } from "../src/billing-reminders.js";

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
