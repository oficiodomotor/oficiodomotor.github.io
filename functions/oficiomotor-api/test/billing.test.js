import test from "node:test";
import assert from "node:assert/strict";
import {
  ensureBillingPlans,
  handleBillingRoute,
  isKnownBillingPath,
} from "../src/billing.js";

const owner = {
  user: { id: "owner-1", nome: "Dono", papel: "dono" },
  oficina: { id: "office-1" },
  podeGravar: true,
};
const mechanic = {
  user: { id: "mechanic-1", nome: "Mecânico", papel: "mecanico" },
  oficina: { id: "office-1" },
  podeGravar: true,
};

function response() {
  const state = { result: null };
  const json = (_res, _req, body, status = 200) => {
    state.result = { body, status };
    return state.result;
  };
  return { state, json };
}

test("billing plan defaults are seeded exactly once from the source migration prices", async () => {
  const rows = [];
  const tables = {
    async listRows() { return { rows: [...rows] }; },
    async createRow(args) {
      const row = { $id: args.rowId, ...args.data };
      rows.push(row);
      return row;
    },
  };
  const first = await ensureBillingPlans(tables);
  const second = await ensureBillingPlans(tables);
  assert.equal(first.length, 2);
  assert.equal(second.length, 2);
  assert.deepEqual(
    second.map((row) => [row.plano, row.preco_centavos]).sort(),
    [["basico", 4990], ["completo", 7990]],
  );
});

test("recognizes only implemented billing endpoints", () => {
  assert.equal(isKnownBillingPath("GET", "/billing/plans"), true);
  assert.equal(isKnownBillingPath("GET", "/billing/payments"), true);
  assert.equal(isKnownBillingPath("POST", "/billing/pix"), true);
  assert.equal(isKnownBillingPath("POST", "/billing/cancel"), true);
  assert.equal(isKnownBillingPath("POST", "/billing/confirm"), false);
});

test("plan prices come from the server-side plans table and are returned in decimal reais", async () => {
  let args = null;
  const tables = {
    async listRows(value) {
      args = value;
      return { rows: [{ $id: "plan-basic", plano: "basico", preco_centavos: 4990 }] };
    },
    async createRow(value) {
      return { $id: value.rowId, ...value.data };
    },
  };
  const { state, json } = response();
  await handleBillingRoute({
    req: { method: "GET", path: "/billing/plans" },
    res: {},
    tables,
    profile: mechanic,
    json,
  });
  assert.equal(state.result.body.data[0].preco, 49.9);
  assert.equal(args.tableId, "om_planos_cobranca");
});

test("only owners can read billing history", async () => {
  let readCalled = false;
  const tables = { async listRows() { readCalled = true; return { rows: [] }; } };
  const { json } = response();
  await assert.rejects(
    handleBillingRoute({
      req: { method: "GET", path: "/billing/payments" },
      res: {},
      tables,
      profile: mechanic,
      json,
    }),
    (error) => error.status === 403 && error.code === "owner_required",
  );
  assert.equal(readCalled, false);
});

test("PIX creation refuses to proceed without production credentials", async () => {
  let created = false;
  const tables = { async createRow() { created = true; } };
  const { json } = response();
  await assert.rejects(
    handleBillingRoute({
      req: {
        method: "POST",
        path: "/billing/pix",
        bodyJson: { plano: "basico", valor: 0.01 },
      },
      res: {},
      tables,
      profile: owner,
      json,
      env: {},
    }),
    (error) => error.status === 503 && error.code === "billing_not_configured",
  );
  assert.equal(created, false);
});

test("PIX amount is server-priced and saved as integer cents", async () => {
  const stored = [];
  const operations = [];
  const requests = [];
  const tables = {
    async getRow() {
      return { $id: "office-1", nome: "Oficina Teste" };
    },
    async listRows(args) {
      if (args.tableId === "om_planos_cobranca") {
        return { rows: [{ $id: "plan-1", plano: "basico", preco_centavos: 4990 }] };
      }
      return { rows: [] };
    },
    async createRow(args) {
      stored.push(args);
      return { $id: args.rowId, ...args.data };
    },
    async updateRow(args) {
      return { $id: args.rowId, ...args.data };
    },
    async createTransaction() { return { $id: "tx-1" }; },
    async createOperations(args) { operations.push(...args.operations); },
    async updateTransaction(args) { assert.equal(args.commit, true); },
  };
  const fetchImpl = async (url, init = {}) => {
    requests.push({ url, init });
    if (url.endsWith("/pix/addressKeys?offset=0&limit=100")) {
      return { ok: true, async json() { return { data: [{ key: "pix-key", status: "ACTIVE" }] }; } };
    }
    return {
      ok: true,
      async json() {
        return {
          id: "qr-1",
          payload: "PIX-COPY-CODE",
          encodedImage: "base64-image",
          expirationDate: "2026-12-07T15:00:00.000Z",
        };
      },
    };
  };
  const { state, json } = response();
  await handleBillingRoute({
    req: {
      method: "POST",
      path: "/billing/pix",
      bodyJson: { plano: "basico", valor: 0.01 },
    },
    res: {},
    tables,
    profile: owner,
    json,
    fetchImpl,
    env: { ASAAS_API_KEY: "test-key", ASAAS_API_URL: "https://api.asaas.com/v3" },
  });
  assert.equal(state.result.status, 200);
  const savedPayment = stored.find((row) => row.data.status === "aguardando_pagamento");
  assert.ok(savedPayment);
  assert.equal(savedPayment.data.valor_centavos, 4990);
  assert.equal(savedPayment.data.active_payment_key, "office-1");
  assert.match(requests[1].init.body, /"value":49\.9/);
  assert.equal(requests[1].init.headers.access_token, "test-key");
  assert.equal(state.result.body.paymentId, savedPayment.rowId);
  assert.equal(operations.length, 2);
});

test("cancellation is committed with its audit and notification records", async () => {
  const operations = [];
  const tables = {
    async getRow() {
      return { $id: "office-1", status_assinatura: "ativo", vencimento_assinatura: "2026-12-30" };
    },
    async createTransaction() { return { $id: "tx-2" }; },
    async createOperations(args) { operations.push(...args.operations); },
    async updateTransaction(args) { assert.equal(args.commit, true); },
  };
  const { state, json } = response();
  await handleBillingRoute({
    req: { method: "POST", path: "/billing/cancel" },
    res: {},
    tables,
    profile: owner,
    json,
  });
  assert.equal(state.result.body.cancelamento_agendado, true);
  assert.equal(operations.length, 3);
  assert.equal(operations[0].tableId, "6b15f7d10010177bc5f2");
  assert.equal(operations[0].data.cancelamento_agendado, true);
  assert.equal(operations[1].tableId, "om_eventos_cobranca");
  assert.equal(operations[2].tableId, "om_notificacoes");
});
