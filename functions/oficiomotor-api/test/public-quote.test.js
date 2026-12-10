import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { handlePublicQuote, respondQuote } from "../src/public-quote.js";

const future = new Date(Date.now() + 86400000).toISOString();
const expired = new Date(Date.now() - 86400000).toISOString();
function storedHash(token) {
  return "sha256:" + createHash("sha256").update(token, "utf8").digest("base64url");
}
function activeOrder(token, status = "orcamento", expires = future) {
  return { $id: "order-1", token_publico: token, status, token_publico_expira_em: expires };
}

test("approval uses a conditional update on token and awaiting status", async () => {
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

test("rejection changes status without setting approved_at", async () => {
  let call;
  const tables = {
    async listRows() {
      // Link antigo: token em claro gravado continua válido até expirar.
      return { rows: [activeOrder("b".repeat(64))] };
    },
    async updateRows(args) {
      call = args;
      return { total: 1, rows: [{ $id: "order-1" }] };
    },
  };
  const result = await respondQuote(tables, "b".repeat(64), false);
  assert.equal(result, "recusado");
  assert.deepEqual(call.data, { status: "cancelado" });
});

test("only the first simultaneous response wins", async () => {
  const tables = {
    async updateRows() {
      return { total: 0, rows: [] };
    },
    async listRows() {
      return { rows: [activeOrder("c".repeat(64), "aprovado")] };
    },
  };
  assert.equal(await respondQuote(tables, "c".repeat(64), false), "ja_respondido");
});

test("unknown token cannot be answered", async () => {
  const tables = {
    async updateRows() { return { total: 0, rows: [] }; },
    async listRows() { return { rows: [] }; },
  };
  assert.equal(await respondQuote(tables, "d".repeat(64), true), "nao_encontrado");
});

test("public quote includes only customer-visible data and never exposes Drive IDs", async () => {
  const tables = {
    async listRows({ tableId }) {
      if (tableId === "6b15fc450003d4ba9d5c") {
        return { rows: [{
          $id: "order-1",
          oficina_id: "office-1",
          cliente_id: "client-1",
          moto_id: "moto-1",
          numero: 15,
          token_publico: storedHash("e".repeat(64)),
          token_publico_expira_em: future,
          status: "orcamento",
          valor_total_centavos: 12000,
          defeito_relatado: "Falha ao ligar",
          km_entrada: 12345,
          criado_em: "2026-12-07T10:00:00.000Z",
        }] };
      }
      if (tableId === "6b15fd1f0031a6cb60b8") {
        return { rows: [{
          oficina_id: "office-1",
          os_id: "order-1",
          tipo: "servico",
          descricao: "Revisão",
          quantidade: 1,
          valor_unitario_centavos: 12000,
        }] };
      }
      return { rows: [] };
    },
    async getRow({ tableId }) {
      if (tableId === "6b15f7d10010177bc5f2") {
        return {
          nome: "Oficina Exemplo",
          telefone: "11987654321",
          endereco: "Rua Central",
          team_id: "private-team-id",
        };
      }
      if (tableId === "6b15fb2d0000897b8d30") {
        return { nome: "Cliente Exemplo", email: "private@example.com" };
      }
      if (tableId === "6b15fbac0027176b74be") {
        return { placa: "ABC1D23", marca: "Honda", modelo: "CG" };
      }
      return null;
    },
  };

  let response;
  const result = await handlePublicQuote({
    req: { method: "GET", path: "/quote/" + "e".repeat(64) },
    res: {},
    tables,
    json(_res, _req, body, status = 200) {
      response = { body, status };
      return response;
    },
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.data.os.valor_total, 120);
  assert.equal(result.body.data.cliente, "Cliente Exemplo");
  assert.equal(result.body.data.fotos.length, 0);
  const text = JSON.stringify(result.body);
  assert.equal(text.includes("private-team-id"), false);
  assert.equal(text.includes("private@example.com"), false);
  assert.equal(text.includes("drive_file_id"), false);
  assert.equal(text.includes("token_publico"), false);
  assert.equal(text.includes(storedHash("e".repeat(64))), false);
  assert.equal(text.includes("e".repeat(64)), false);
});

test("malformed public token returns 404 without reading TablesDB", async () => {
  let queried = false;
  const tables = {
    async listRows() { queried = true; return { rows: [] }; },
    async updateRows() { queried = true; return { total: 0, rows: [] }; },
  };
  let result;
  await handlePublicQuote({
    req: { method: "GET", path: "/quote/not-a-token" },
    res: {},
    tables,
    json(_res, _req, body, status = 200) {
      result = { body, status };
      return result;
    },
  });
  assert.equal(result.status, 404);
  assert.equal(queried, false);
});

test("public photo proxy returns private bytes only for a photo belonging to the quoted order", async () => {
  const order = {
    $id: "order-1",
    oficina_id: "office-1",
    token_publico: storedHash("f".repeat(64)),
    token_publico_expira_em: future,
  };
  let driveCalled = false;
  const tables = {
    async listRows({ tableId }) {
      if (tableId === "6b15fc450003d4ba9d5c") return { rows: [order] };
      return { rows: [] };
    },
    async getRow({ tableId, rowId }) {
      if (tableId === "6b15fd8a00294c5f3c58" && rowId === "photo-1") {
        return {
          $id: "photo-1",
          oficina_id: "office-1",
          os_id: "order-1",
          status_upload: "pronto",
          drive_file_id: "private-drive-file-id",
        };
      }
      return null;
    },
  };

  const response = await handlePublicQuote({
    req: {
      method: "GET",
      path: "/quote/" + "f".repeat(64) + "/photos/photo-1",
      headers: { origin: "https://oficiodomotor.pages.dev" },
    },
    res: {},
    tables,
    json(_res, _req, body, status = 200) {
      return new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    },
    driveFactory: () => ({
      async downloadFile(fileId) {
        driveCalled = true;
        assert.equal(fileId, "private-drive-file-id");
        return {
          bytes: new Uint8Array([255, 216, 255, 217]),
          contentType: "image/jpeg",
        };
      },
    }),
  });

  assert.equal(driveCalled, true);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/jpeg");
  assert.equal(
    response.headers.get("access-control-allow-origin"),
    "https://oficiodomotor.pages.dev",
  );
  assert.deepEqual(
    Array.from(new Uint8Array(await response.arrayBuffer())),
    [255, 216, 255, 217],
  );
});

test("public photo proxy rejects photos belonging to another OS without contacting Drive", async () => {
  let driveCalled = false;
  const tables = {
    async listRows({ tableId }) {
      if (tableId === "6b15fc450003d4ba9d5c") {
        return { rows: [{
          $id: "order-1",
          oficina_id: "office-1",
          token_publico: "a".repeat(64),
          token_publico_expira_em: future,
        }] };
      }
      return { rows: [] };
    },
    async getRow({ tableId }) {
      if (tableId === "6b15fd8a00294c5f3c58") {
        return {
          $id: "photo-foreign",
          oficina_id: "office-1",
          os_id: "order-2",
          status_upload: "pronto",
          drive_file_id: "private-drive-file-id",
        };
      }
      return null;
    },
  };

  let response;
  await handlePublicQuote({
    req: {
      method: "GET",
      path: "/quote/" + "a".repeat(64) + "/photos/photo-foreign",
      headers: {},
    },
    res: {},
    tables,
    json(_res, _req, body, status = 200) {
      response = { body, status };
      return response;
    },
    driveFactory: () => {
      driveCalled = true;
      return {};
    },
  });

  assert.equal(response.status, 404);
  assert.equal(response.body.error, "photo_not_found");
  assert.equal(driveCalled, false);
});

test("expired public token cannot be read or answered", async () => {
  let updateCalled = false;
  const token = "9".repeat(64);
  const tables = {
    async listRows() {
      return { rows: [activeOrder(storedHash(token), "orcamento", expired)] };
    },
    async updateRows() {
      updateCalled = true;
      return { total: 1, rows: [{}] };
    },
  };
  assert.equal(await respondQuote(tables, token, true), "nao_encontrado");
  assert.equal(updateCalled, false);

  let result;
  await handlePublicQuote({
    req: { method: "GET", path: "/quote/" + token },
    res: {},
    tables,
    json(_res, _req, body, status = 200) {
      result = { body, status };
      return result;
    },
  });
  assert.equal(result.status, 404);
  assert.equal(result.body.error, "quote_not_found");
});

test("the stored hash itself is not a usable token", async () => {
  let queried = false;
  const tables = {
    async listRows() { queried = true; return { rows: [] }; },
    async updateRows() { queried = true; return { total: 0, rows: [] }; },
  };
  let result;
  await handlePublicQuote({
    req: { method: "GET", path: "/quote/" + storedHash("a".repeat(64)) },
    res: {},
    tables,
    json(_res, _req, body, status = 200) {
      result = { body, status };
      return result;
    },
  });
  assert.equal(result.status, 404);
  assert.equal(queried, false);
});
