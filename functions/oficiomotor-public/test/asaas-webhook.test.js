import test from "node:test";
import assert from "node:assert/strict";
import { handleAsaasWebhook } from "../src/asaas-webhook.js";

function response() {
  const state = { result: null };
  const json = (_res, _req, body, status = 200) => {
    state.result = { body, status };
    return state.result;
  };
  return { state, json };
}

const env = {
  ASAAS_WEBHOOK_TOKEN: "long-random-webhook-token",
  ASAAS_API_KEY: "provider-key",
  ASAAS_API_URL: "https://api.asaas.com/v3",
};

const event = {
  id: "evt_123456",
  event: "PAYMENT_RECEIVED",
  payment: { id: "pay_123" },
};

function makeTables({ duplicate = false, amountCents = 4990 } = {}) {
  const operations = [];
  const tables = {
    operations,
    async listRows(args) {
      if (args.tableId === "om_asaas_webhook") {
        return { rows: duplicate ? [{ $id: "evt-row", evento_id: "evt_123456" }] : [] };
      }
      if (args.tableId === "om_pagamentos") {
        return {
          rows: [{
            $id: "pay-local-1",
            oficina_id: "office-1",
            plano: "basico",
            valor_centavos: amountCents,
            status: "aguardando_pagamento",
            provedor: "asaas",
            asaas_payment_id: null,
            asaas_pix_qrcode_id: "qr_123",
            active_payment_key: "office-1",
          }],
        };
      }
      return { rows: [] };
    },
    async getRow({ tableId }) {
      if (tableId === "6b15f7d10010177bc5f2") {
        return {
          $id: "office-1",
          status_assinatura: "teste",
          teste_ate: "2026-12-14",
          vencimento_assinatura: null,
          dia_ciclo: null,
        };
      }
      return null;
    },
    async createTransaction() { return { $id: "tx-webhook" }; },
    async createOperations(args) { operations.push(...args.operations); },
    async updateTransaction(args) { assert.equal(args.commit, true); },
  };
  return tables;
}

function providerFetch(payment) {
  let requestedUrl = null;
  const fetchImpl = async (url, init) => {
    requestedUrl = url;
    assert.equal(init.method, "GET");
    assert.equal(init.headers.access_token, env.ASAAS_API_KEY);
    return {
      ok: true,
      async json() { return payment; },
    };
  };
  fetchImpl.getRequestedUrl = () => requestedUrl;
  return fetchImpl;
}

test("wrong webhook token is rejected before contacting Asaas", async () => {
  let fetched = false;
  const { json } = response();
  const result = await handleAsaasWebhook({
    req: {
      method: "POST",
      headers: { "asaas-access-token": "wrong" },
      bodyJson: event,
    },
    res: {},
    tables: {},
    json,
    env,
    fetchImpl: async () => { fetched = true; },
  });
  assert.equal(result.status, 401);
  assert.equal(fetched, false);
});

test("duplicate webhook event is acknowledged without querying the provider", async () => {
  const { state, json } = response();
  const tables = makeTables({ duplicate: true });
  let fetched = false;
  await handleAsaasWebhook({
    req: {
      method: "POST",
      headers: { "asaas-access-token": env.ASAAS_WEBHOOK_TOKEN },
      bodyJson: event,
    },
    res: {},
    tables,
    json,
    env,
    fetchImpl: async () => { fetched = true; },
  });
  assert.equal(state.result.body.duplicate, true);
  assert.equal(fetched, false);
});

test("non-payment events are ignored", async () => {
  const { state, json } = response();
  let fetched = false;
  await handleAsaasWebhook({
    req: {
      method: "POST",
      headers: { "asaas-access-token": env.ASAAS_WEBHOOK_TOKEN },
      bodyJson: { ...event, event: "PAYMENT_CREATED" },
    },
    res: {},
    tables: {},
    json,
    env,
    fetchImpl: async () => { fetched = true; },
  });
  assert.equal(state.result.body.ignored, true);
  assert.equal(fetched, false);
});

test("PIX confirmation rechecks Asaas and atomically activates subscription", async () => {
  const { state, json } = response();
  const tables = makeTables();
  const fetchImpl = providerFetch({
    id: "pay_123",
    status: "RECEIVED",
    billingType: "PIX",
    value: 49.9,
    pixQrCodeId: "qr_123",
    externalReference: "pay-local-1",
  });
  await handleAsaasWebhook({
    req: {
      method: "POST",
      headers: { "asaas-access-token": env.ASAAS_WEBHOOK_TOKEN },
      bodyJson: event,
    },
    res: {},
    tables,
    json,
    env,
    fetchImpl,
  });
  assert.equal(state.result.status, 200);
  assert.equal(state.result.body.processed, true);
  assert.equal(state.result.body.dueDate, "2027-01-14");
  assert.match(fetchImpl.getRequestedUrl(), /\/payments\/pay_123$/);
  assert.equal(tables.operations.length, 5);
  assert.equal(tables.operations[0].tableId, "om_asaas_webhook");
  const paymentUpdate = tables.operations.find((op) => op.tableId === "om_pagamentos");
  assert.equal(paymentUpdate.data.status, "confirmado");
  assert.equal(paymentUpdate.data.asaas_payment_id, "pay_123");
  assert.equal(paymentUpdate.data.active_payment_key, null);
  const officeUpdate = tables.operations.find((op) => op.tableId === "6b15f7d10010177bc5f2");
  assert.equal(officeUpdate.data.status_assinatura, "ativo");
  assert.equal(officeUpdate.data.plano, "basico");
  assert.equal(officeUpdate.data.vencimento_assinatura, "2027-01-14");
  assert.equal(tables.operations.some((op) => op.tableId === "om_notificacoes"), true);
});

test("static QR confirmation can be linked by unique pixQrCodeId without externalReference", async () => {
  const { state, json } = response();
  const tables = makeTables();
  await handleAsaasWebhook({
    req: {
      method: "POST",
      headers: { "asaas-access-token": env.ASAAS_WEBHOOK_TOKEN },
      bodyJson: event,
    },
    res: {},
    tables,
    json,
    env,
    fetchImpl: providerFetch({
      id: "pay_123",
      status: "RECEIVED",
      billingType: "PIX",
      value: 49.9,
      pixQrCodeId: "qr_123",
    }),
  });
  assert.equal(state.result.status, 200);
  assert.equal(state.result.body.processed, true);
  assert.equal(state.result.body.dueDate, "2027-01-14");
  assert.equal(tables.operations.length, 5);
});

test("payment amount mismatch cannot activate a subscription", async () => {
  const { state, json } = response();
  const tables = makeTables();
  await handleAsaasWebhook({
    req: {
      method: "POST",
      headers: { "asaas-access-token": env.ASAAS_WEBHOOK_TOKEN },
      bodyJson: event,
    },
    res: {},
    tables,
    json,
    env,
    fetchImpl: providerFetch({
      id: "pay_123",
      status: "RECEIVED",
      billingType: "PIX",
      value: 50,
      pixQrCodeId: "qr_123",
      externalReference: "pay-local-1",
    }),
  });
  assert.equal(state.result.status, 400);
  assert.equal(state.result.body.error, "payment_amount_mismatch");
  assert.equal(tables.operations.length, 0);
});

test("external reference and QR reference must match the same local payment", async () => {
  const { state, json } = response();
  const tables = makeTables();
  await handleAsaasWebhook({
    req: {
      method: "POST",
      headers: { "asaas-access-token": env.ASAAS_WEBHOOK_TOKEN },
      bodyJson: event,
    },
    res: {},
    tables,
    json,
    env,
    fetchImpl: providerFetch({
      id: "pay_123",
      status: "RECEIVED",
      billingType: "PIX",
      value: 49.9,
      pixQrCodeId: "qr_123",
      externalReference: "another-local-payment",
    }),
  });
  assert.equal(state.result.status, 400);
  assert.equal(state.result.body.error, "payment_reference_mismatch");
  assert.equal(tables.operations.length, 0);
});
