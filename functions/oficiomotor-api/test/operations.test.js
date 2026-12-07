import test from "node:test";
import assert from "node:assert/strict";
import {
  handleOperationRoute,
  isKnownOperationPath,
} from "../src/operations.js";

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

test("recognizes only the supported operations routes", () => {
  assert.equal(isKnownOperationPath("POST", "/orders/os-1/assignment"), true);
  assert.equal(isKnownOperationPath("GET", "/orders/os-1/assignment-history"), true);
  assert.equal(isKnownOperationPath("POST", "/orders/os-1/observations"), true);
  assert.equal(isKnownOperationPath("POST", "/parts/part-1/stock-adjustments"), true);
  assert.equal(isKnownOperationPath("GET", "/parts/part-1/stock-history"), true);
  assert.equal(isKnownOperationPath("POST", "/admin/export"), false);
});

test("assignment validates employee office and commits assignment with history atomically", async () => {
  const staged = [];
  let committed = false;
  const tables = {
    async getRow({ tableId, rowId }) {
      if (tableId === "6b15fc450003d4ba9d5c") {
        return { $id: rowId, oficina_id: "office-1", mecanico_id: null };
      }
      return { $id: rowId, oficina_id: "office-1", papel: "funcionario" };
    },
    async createTransaction() { return { $id: "tx-1" }; },
    async createOperations(args) { staged.push(...args.operations); },
    async updateTransaction(args) { committed = args.commit === true; },
  };
  const { state, json } = response();
  await handleOperationRoute({
    req: {
      method: "POST",
      path: "/orders/os-1/assignment",
      bodyJson: { funcionario_id: "employee-1" },
    },
    res: {},
    tables,
    profile: owner,
    json,
  });
  assert.equal(state.result.status, 200);
  assert.equal(state.result.body.changed, true);
  assert.equal(committed, true);
  assert.equal(staged.length, 2);
  assert.equal(staged[0].tableId, "6b15fc450003d4ba9d5c");
  assert.equal(staged[0].data.mecanico_id, "employee-1");
  assert.equal(staged[1].tableId, "om_os_atribuicao");
  assert.equal(staged[1].data.atribuido_por, "owner-1");
});

test("assignment refuses a user from another workshop before opening a transaction", async () => {
  let transactionStarted = false;
  const tables = {
    async getRow({ tableId, rowId }) {
      if (tableId === "6b15fc450003d4ba9d5c") {
        return { $id: rowId, oficina_id: "office-1", mecanico_id: null };
      }
      return { $id: rowId, oficina_id: "office-2", papel: "funcionario" };
    },
    async createTransaction() { transactionStarted = true; return { $id: "tx" }; },
  };
  const { json } = response();
  await assert.rejects(
    handleOperationRoute({
      req: {
        method: "POST",
        path: "/orders/os-1/assignment",
        bodyJson: { funcionario_id: "foreign-employee" },
      },
      res: {},
      tables,
      profile: owner,
      json,
    }),
    (error) => error.status === 404 && error.code === "not_found",
  );
  assert.equal(transactionStarted, false);
});

test("mechanic cannot view or add an observation to an unassigned order", async () => {
  let createCalled = false;
  const tables = {
    async getRow() {
      return { $id: "os-1", oficina_id: "office-1", mecanico_id: "someone-else" };
    },
    async createRow() { createCalled = true; },
  };
  const { json } = response();
  await assert.rejects(
    handleOperationRoute({
      req: {
        method: "POST",
        path: "/orders/os-1/observations",
        bodyJson: { texto: "Nota" },
      },
      res: {},
      tables,
      profile: mechanic,
      json,
    }),
    (error) => error.status === 404 && error.code === "not_found",
  );
  assert.equal(createCalled, false);
});

test("observation text is validated and written with the authenticated author", async () => {
  let created = null;
  const tables = {
    async getRow() {
      return { $id: "os-1", oficina_id: "office-1", mecanico_id: "mechanic-1" };
    },
    async createRow(args) { created = args; },
  };
  const { state, json } = response();
  await handleOperationRoute({
    req: {
      method: "POST",
      path: "/orders/os-1/observations",
      bodyJson: { texto: "  Conferi o sistema elétrico.  " },
    },
    res: {},
    tables,
    profile: mechanic,
    json,
  });
  assert.equal(state.result.status, 201);
  assert.equal(created.data.oficina_id, "office-1");
  assert.equal(created.data.autor_id, "mechanic-1");
  assert.equal(created.data.texto, "Conferi o sistema elétrico.");
});

test("stock adjustment writes part balance and ledger row in one transaction", async () => {
  const staged = [];
  let committed = false;
  const tables = {
    async getRow() {
      return { $id: "part-1", oficina_id: "office-1", quantidade_estoque: 5 };
    },
    async createTransaction() { return { $id: "tx-2" }; },
    async createOperations(args) { staged.push(...args.operations); },
    async updateTransaction(args) { committed = args.commit === true; },
  };
  const { state, json } = response();
  await handleOperationRoute({
    req: {
      method: "POST",
      path: "/parts/part-1/stock-adjustments",
      bodyJson: { nova_quantidade: 9, motivo: "Contagem física" },
    },
    res: {},
    tables,
    profile: owner,
    json,
  });
  assert.equal(state.result.body.quantidade_estoque, 9);
  assert.equal(committed, true);
  assert.equal(staged.length, 2);
  assert.equal(staged[0].data.quantidade_estoque, 9);
  assert.equal(staged[1].tableId, "om_mov_estoque");
  assert.equal(staged[1].data.quantidade_delta, 4);
  assert.equal(staged[1].data.saldo_anterior, 5);
  assert.equal(staged[1].data.saldo_posterior, 9);
});

test("stock adjustment rejects negative balances and does not open a transaction", async () => {
  let transactionStarted = false;
  const tables = {
    async getRow() {
      return { $id: "part-1", oficina_id: "office-1", quantidade_estoque: 5 };
    },
    async createTransaction() { transactionStarted = true; return { $id: "tx" }; },
  };
  const { json } = response();
  await assert.rejects(
    handleOperationRoute({
      req: {
        method: "POST",
        path: "/parts/part-1/stock-adjustments",
        bodyJson: { nova_quantidade: -1, motivo: "Contagem física" },
      },
      res: {},
      tables,
      profile: owner,
      json,
    }),
    (error) => error.status === 422 && error.code === "invalid_stock_quantity",
  );
  assert.equal(transactionStarted, false);
});

test("mechanics cannot make manual stock adjustments", async () => {
  let readCalled = false;
  const tables = {
    async getRow() { readCalled = true; return null; },
  };
  const { json } = response();
  await assert.rejects(
    handleOperationRoute({
      req: {
        method: "POST",
        path: "/parts/part-1/stock-adjustments",
        bodyJson: { nova_quantidade: 8, motivo: "Contagem física" },
      },
      res: {},
      tables,
      profile: mechanic,
      json,
    }),
    (error) => error.status === 403 && error.code === "owner_required",
  );
  assert.equal(readCalled, false);
});
