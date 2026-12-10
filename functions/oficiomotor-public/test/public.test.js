import test from "node:test";
import assert from "node:assert/strict";

process.env.APPWRITE_FUNCTION_API_ENDPOINT = "https://nyc.cloud.appwrite.io/v1";
process.env.APPWRITE_FUNCTION_PROJECT_ID = "6b15f1490026afaa0c2c";
import handler from "../index.js";
import { createHash } from "node:crypto";
import { respondQuote } from "../src/public-quote.js";

function storedHash(token) {
  return "sha256:" + createHash("sha256").update(token, "utf8").digest("base64url");
}

const future = new Date(Date.now() + 86400000).toISOString();
const expired = new Date(Date.now() - 86400000).toISOString();

function activeOrder(token, status = "orcamento", expires = future) {
  return {
    $id: "order-1",
    token_publico: token,
    status,
    token_publico_expira_em: expires,
  };
}

test("a public approval is one conditional database update", async () => {
  let call;
  const token = "a".repeat(64);
  const tables = {
    async listRows() {
      // Banco guarda só o hash do link novo.
      return { rows: [activeOrder(storedHash(token))] };
    },
    async updateRows(args) {
      call = args;
      return { total: 1, rows: [{ $id: "order-1" }] };
    },
  };

  const result = await respondQuote(tables, token, true);

  assert.equal(result, "aprovado");
  assert.equal(call.data.status, "aprovado");
  assert.ok(call.data.aprovado_em);
  const tokenQuery = JSON.parse(call.queries[0]);
  const expiryQuery = JSON.parse(call.queries[1]);
  const statusQuery = JSON.parse(call.queries[2]);
  assert.equal(tokenQuery.attribute, "token_publico");
  // Leitura dual: hash (link novo) ou token em claro (link antigo).
  assert.deepEqual(tokenQuery.values, [storedHash(token), token]);
  assert.equal(expiryQuery.attribute, "token_publico_expira_em");
  assert.equal(expiryQuery.method, "greaterThan");
  assert.equal(statusQuery.attribute, "status");
  assert.deepEqual(statusQuery.values, ["orcamento", "aguardando_aprovacao"]);
});

test("a public rejection does not set the approval timestamp", async () => {
  let call;
  const token = "b".repeat(64);
  const tables = {
    async listRows() {
      return { rows: [activeOrder(token)] };
    },
    async updateRows(args) {
      call = args;
      return { total: 1, rows: [{ $id: "order-1" }] };
    },
  };

  const result = await respondQuote(tables, token, false);

  assert.equal(result, "recusado");
  assert.deepEqual(call.data, { status: "cancelado" });
});

test("a second concurrent answer loses after the first status transition", async () => {
  const token = "c".repeat(64);
  const tables = {
    async updateRows() {
      return { total: 0, rows: [] };
    },
    async listRows() {
      return { rows: [activeOrder(token, "aprovado")] };
    },
  };

  const result = await respondQuote(tables, token, false);
  assert.equal(result, "ja_respondido");
});

test("an expired public token cannot be answered", async () => {
  let updateCalled = false;
  const token = "e".repeat(64);
  const tables = {
    async updateRows() {
      updateCalled = true;
      return { total: 1, rows: [{}] };
    },
    async listRows() {
      return { rows: [activeOrder(token, "orcamento", expired)] };
    },
  };
  const result = await respondQuote(tables, token, true);
  assert.equal(result, "nao_encontrado");
  assert.equal(updateCalled, false);
});

test("an unknown public token is not found after a conditional update matches nothing", async () => {
  const tables = {
    async updateRows() {
      return { total: 0, rows: [] };
    },
    async listRows() {
      return { rows: [] };
    },
  };

  const result = await respondQuote(tables, "d".repeat(64), true);
  assert.equal(result, "nao_encontrado");
});

test("malformed public quote tokens are rejected without querying TablesDB", async () => {
  const context = {
    response: null,
    res: {
      json(body, status = 200) {
        context.response = { body, status };
        return context.response;
      },
      text(body, status = 200) {
        context.response = { body, status };
        return context.response;
      },
    },
  };

  await handler({
    req: {
      method: "GET",
      path: "/quote/not-a-token",
      headers: { "x-appwrite-key": "test-function-key" },
    },
    res: context.res,
    log() {},
    error() {},
  });

  assert.equal(context.response.status, 404);
});
