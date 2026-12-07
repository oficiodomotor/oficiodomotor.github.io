import test from "node:test";
import assert from "node:assert/strict";
import { handleBusinessRoute, isKnownBusinessPath } from "../src/business.js";

const ownerProfile = {
  user: { id: "user-1", nome: "Dono", papel: "dono" },
  oficina: { id: "office-1" },
  podeGravar: true,
};

function makeResponse() {
  const state = { result: null };
  const json = (_res, _req, body, status = 200) => {
    state.result = { body, status };
    return state.result;
  };
  return { state, json };
}

test("client listing always filters by the authenticated workshop", async () => {
  const captured = [];
  let call = 0;
  const tables = {
    async listRows(args) {
      captured.push(args);
      call += 1;
      if (call === 1) {
        return {
          rows: [{
            $id: "client-1",
            oficina_id: "office-1",
            nome: "Cliente",
            telefone: null,
            observacoes: null,
          }],
        };
      }
      return { rows: [] };
    },
  };
  const { state, json } = makeResponse();

  await handleBusinessRoute({
    req: { method: "GET", path: "/clients", headers: {} },
    res: {},
    tables,
    profile: ownerProfile,
    json,
  });

  assert.equal(state.result.status, 200);
  assert.equal(state.result.body.data[0].$id, "client-1");
  assert.equal(captured.length, 2);
  const officeFilters = captured.map((callArgs) =>
    callArgs.queries.some((query) => {
      const parsed = JSON.parse(query);
      return parsed.method === "equal" &&
        parsed.attribute === "oficina_id" &&
        parsed.values.includes("office-1");
    }),
  );
  assert.deepEqual(officeFilters, [true, true]);
});

test("a row from another workshop cannot be updated by ID", async () => {
  let updateCalled = false;
  const tables = {
    async getRow() {
      return {
        $id: "client-foreign",
        oficina_id: "office-2",
        nome: "Outro cliente",
      };
    },
    async updateRow() {
      updateCalled = true;
    },
  };
  const { json } = makeResponse();

  await assert.rejects(
    handleBusinessRoute({
      req: {
        method: "PATCH",
        path: "/clients/client-foreign",
        bodyJson: { nome: "Tentativa" },
        headers: {},
      },
      res: {},
      tables,
      profile: ownerProfile,
      json,
    }),
    (error) => error.status === 404 && error.code === "not_found",
  );
  assert.equal(updateCalled, false);
});

test("mechanics cannot read workshop finances", async () => {
  let tableReadCalled = false;
  const tables = {
    async listRows() {
      tableReadCalled = true;
      return { rows: [] };
    },
  };
  const { json } = makeResponse();

  await assert.rejects(
    handleBusinessRoute({
      req: { method: "GET", path: "/finance", headers: {} },
      res: {},
      tables,
      profile: {
        ...ownerProfile,
        user: { ...ownerProfile.user, papel: "mecanico" },
      },
      json,
    }),
    (error) => error.status === 403 && error.code === "owner_required",
  );
  assert.equal(tableReadCalled, false);
});

test("a mechanic cannot create a reminder for another workshop motorcycle", async () => {
  let createCalled = false;
  const tables = {
    async getRow() {
      return { $id: "moto-foreign", oficina_id: "office-2" };
    },
    async createRow() {
      createCalled = true;
    },
  };
  const { json } = makeResponse();

  await assert.rejects(
    handleBusinessRoute({
      req: {
        method: "POST",
        path: "/reminders",
        bodyJson: {
          moto_id: "moto-foreign",
          tipo: "oleo",
          data_prevista: "2026-12-20",
        },
        headers: {},
      },
      res: {},
      tables,
      profile: {
        ...ownerProfile,
        user: { ...ownerProfile.user, papel: "mecanico" },
      },
      json,
    }),
    (error) => error.status === 404 && error.code === "not_found",
  );
  assert.equal(createCalled, false);
});

test("only known business routes are dispatched to authentication", () => {
  assert.equal(isKnownBusinessPath("GET", "/orders/order-1/items"), true);
  assert.equal(isKnownBusinessPath("GET", "/workshop/settings"), true);
  assert.equal(isKnownBusinessPath("GET", "/admin/export"), false);
});


test("creating an order atomically increments the workshop counter and stores a strong public token", async () => {
  let staged = [];
  let committed = false;
  const tables = {
    async getRow({ rowId }) {
      if (rowId === "client-1") {
        return { $id: "client-1", oficina_id: "office-1", nome: "Cliente" };
      }
      if (rowId === "moto-1") {
        return {
          $id: "moto-1",
          oficina_id: "office-1",
          cliente_id: "client-1",
          km_atual: 1000,
        };
      }
      if (rowId === "office-1") {
        return {
          $id: "office-1",
          oficina_id: "office-1",
          proximo_numero_os: 7,
        };
      }
      return null;
    },
    async createTransaction() {
      return { $id: "tx-order" };
    },
    async createOperations({ operations }) {
      staged = operations;
    },
    async updateTransaction({ commit }) {
      committed = commit === true;
      return { status: "committed" };
    },
  };
  const { state, json } = makeResponse();

  await handleBusinessRoute({
    req: {
      method: "POST",
      path: "/orders",
      bodyJson: {
        cliente_id: "client-1",
        moto_id: "moto-1",
        defeito_relatado: "Falha na partida",
        km_entrada: 1234,
      },
      headers: {},
    },
    res: {},
    tables,
    profile: ownerProfile,
    json,
  });

  assert.equal(state.result.status, 201);
  assert.equal(state.result.body.data.numero, 7);
  assert.match(state.result.body.data.token_publico, /^[a-f0-9]{64}$/);
  assert.equal(committed, true);
  assert.equal(staged.length, 3);
  assert.equal(
    staged.some((op) =>
      op.action === "update" &&
      op.tableId === "6b15f7d10010177bc5f2" &&
      op.data.proximo_numero_os === 8,
    ),
    true,
  );
  assert.equal(
    staged.some((op) =>
      op.action === "create" &&
      op.tableId === "6b15fc450003d4ba9d5c" &&
      op.data.numero === 7 &&
      op.data.km_entrada === 1234,
    ),
    true,
  );
});

test("a status change to in-progress refuses insufficient stock before opening a transaction", async () => {
  let transactionStarted = false;
  const tables = {
    async getRow({ rowId }) {
      if (rowId === "order-1") {
        return {
          $id: "order-1",
          oficina_id: "office-1",
          status: "aprovado",
          estoque_baixado: false,
        };
      }
      if (rowId === "part-1") {
        return {
          $id: "part-1",
          oficina_id: "office-1",
          nome: "Filtro",
          quantidade_estoque: 1,
        };
      }
      return null;
    },
    async listRows({ tableId }) {
      if (tableId === "6b15fd1f0031a6cb60b8") {
        return {
          rows: [{
            $id: "item-1",
            oficina_id: "office-1",
            os_id: "order-1",
            tipo: "peca",
            peca_id: "part-1",
            quantidade: 2,
            valor_unitario_centavos: 1000,
          }],
        };
      }
      return { rows: [] };
    },
    async createTransaction() {
      transactionStarted = true;
      return { $id: "unexpected" };
    },
  };
  const { json } = makeResponse();

  await assert.rejects(
    handleBusinessRoute({
      req: {
        method: "PATCH",
        path: "/orders/order-1/status",
        bodyJson: { status: "em_andamento" },
        headers: {},
      },
      res: {},
      tables,
      profile: ownerProfile,
      json,
    }),
    (error) => error.status === 409 && error.code === "insufficient_stock",
  );
  assert.equal(transactionStarted, false);
});
