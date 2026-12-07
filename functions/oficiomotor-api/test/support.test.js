import test from "node:test";
import assert from "node:assert/strict";
import {
  handleSupportRoute,
  isKnownSupportPath,
} from "../src/support.js";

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

test("recognizes workshop features, notification and support routes", () => {
  assert.equal(isKnownSupportPath("GET", "/workshop/features"), true);
  assert.equal(isKnownSupportPath("GET", "/notifications"), true);
  assert.equal(isKnownSupportPath("PATCH", "/notifications/n-1"), true);
  assert.equal(isKnownSupportPath("GET", "/support/requests"), true);
  assert.equal(isKnownSupportPath("POST", "/support/requests"), true);
  assert.equal(isKnownSupportPath("POST", "/admin/export"), false);
});

test("feature flags are always scoped to the authenticated workshop", async () => {
  let query = null;
  const tables = {
    async listRows(args) {
      query = args;
      return { rows: [{ $id: "flag-1", oficina_id: "office-1", chave: "photos", habilitado: true }] };
    },
  };
  const { state, json } = response();
  await handleSupportRoute({
    req: { method: "GET", path: "/workshop/features" },
    res: {},
    tables,
    profile: mechanic,
    json,
  });
  assert.equal(state.result.body.data[0].chave, "photos");
  assert.ok(query.queries.some((item) => JSON.stringify(item).includes("office-1")));
});

test("only owner can list billing notifications", async () => {
  let readCalled = false;
  const tables = {
    async listRows() { readCalled = true; return { rows: [] }; },
  };
  const { json } = response();
  await assert.rejects(
    handleSupportRoute({
      req: { method: "GET", path: "/notifications" },
      res: {},
      tables,
      profile: mechanic,
      json,
    }),
    (error) => error.status === 403 && error.code === "owner_required",
  );
  assert.equal(readCalled, false);
});

test("notification update rejects a notification owned by another workshop", async () => {
  let updateCalled = false;
  const tables = {
    async getRow() {
      return { $id: "n-1", oficina_id: "office-2", lida_em: null };
    },
    async updateRow() { updateCalled = true; },
  };
  const { json } = response();
  await assert.rejects(
    handleSupportRoute({
      req: {
        method: "PATCH",
        path: "/notifications/n-1",
        bodyJson: { lida: true },
      },
      res: {},
      tables,
      profile: owner,
      json,
    }),
    (error) => error.status === 404 && error.code === "not_found",
  );
  assert.equal(updateCalled, false);
});

test("support request validates category and text before writing", async () => {
  let created = null;
  const tables = {
    async createRow(args) { created = args; return { $id: "support-1", ...args.data }; },
  };
  const { state, json } = response();
  await handleSupportRoute({
    req: {
      method: "POST",
      path: "/support/requests",
      bodyJson: {
        categoria: "melhoria",
        escopo: "exclusivo",
        titulo: "Adicionar filtro por placa",
        descricao: "Precisamos filtrar os atendimentos pela placa da moto.",
      },
    },
    res: {},
    tables,
    profile: owner,
    json,
  });
  assert.equal(state.result.status, 201);
  assert.equal(created.data.oficina_id, "office-1");
  assert.equal(created.data.criado_por, "owner-1");
  assert.equal(created.data.status, "pendente");
});

test("mechanic cannot create a support request", async () => {
  let createCalled = false;
  const tables = {
    async createRow() { createCalled = true; },
  };
  const { json } = response();
  await assert.rejects(
    handleSupportRoute({
      req: {
        method: "POST",
        path: "/support/requests",
        bodyJson: {
          categoria: "duvida",
          escopo: "geral",
          titulo: "Ajuda",
          descricao: "Preciso de orientação sobre o sistema.",
        },
      },
      res: {},
      tables,
      profile: mechanic,
      json,
    }),
    (error) => error.status === 403 && error.code === "owner_required",
  );
  assert.equal(createCalled, false);
});
