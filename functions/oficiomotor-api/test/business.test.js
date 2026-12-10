import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { handleBusinessRoute, isKnownBusinessPath } from "../src/business.js";

function storedHash(token) {
  return "sha256:" + createHash("sha256").update(token, "utf8").digest("base64url");
}

const ownerProfile = {
  user: { id: "user-1", nome: "Dono", papel: "dono" },
  oficina: { id: "office-1", plano: "completo" },
  podeGravar: true,
};

const basicOwnerProfile = {
  ...ownerProfile,
  oficina: { ...ownerProfile.oficina, plano: "basico" },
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


test("creating an order atomically increments the workshop counter and stores only the hash of the public token", async () => {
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
    profile: basicOwnerProfile,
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
  const created = staged.find((op) => op.action === "create" && op.tableId === "6b15fc450003d4ba9d5c");
  // O banco guarda só o hash; o token em claro só aparece nesta resposta.
  assert.match(created.data.token_publico, /^sha256:[A-Za-z0-9_-]{43}$/);
  assert.equal(created.data.token_publico, storedHash(state.result.body.data.token_publico));
  assert.notEqual(created.data.token_publico, state.result.body.data.token_publico);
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
      profile: basicOwnerProfile,
      json,
    }),
    (error) => error.status === 409 && error.code === "insufficient_stock",
  );
  assert.equal(transactionStarted, false);
});


test("creating a part stores the required vehicle type and initial stock movement atomically", async () => {
  const staged = [];
  let committed = false;
  const tables = {
    async createTransaction() {
      return { $id: "tx-part" };
    },
    async createOperations({ transactionId, operations }) {
      assert.equal(transactionId, "tx-part");
      staged.push(...operations);
    },
    async updateTransaction({ commit }) {
      committed = commit === true;
    },
    async getRow({ tableId, rowId }) {
      assert.equal(tableId, "6b15fe470024021d7470");
      return {
        $id: rowId,
        oficina_id: "office-1",
        nome: "Filtro QA",
        tipo_veiculo: "moto",
        quantidade_estoque: 2,
        estoque_minimo: 1,
      };
    },
  };
  const { state, json } = makeResponse();

  await handleBusinessRoute({
    req: {
      method: "POST",
      path: "/parts",
      bodyJson: {
        nome: "Filtro QA",
        codigo: "QA-FILTRO-01",
        preco_venda: 25.9,
        quantidade_estoque: 2,
        estoque_minimo: 1,
        tipo_veiculo: "moto",
      },
      headers: {},
    },
    res: {},
    tables,
    profile: ownerProfile,
    json,
  });

  assert.equal(state.result.status, 201);
  assert.equal(committed, true);
  const part = staged.find((operation) => operation.tableId === "6b15fe470024021d7470");
  assert.equal(part?.data.tipo_veiculo, "moto");
  const movement = staged.find((operation) => operation.tableId === "om_mov_estoque");
  assert.equal(movement?.data.peca_id, part?.rowId);
  assert.equal(movement?.data.origem, "cadastro_inicial");
  assert.equal(movement?.data.saldo_posterior, 2);
});

test("updating a part persists the both-vehicle compatibility value", async () => {
  let updated = null;
  const tables = {
    async getRow({ rowId }) {
      return { $id: rowId, oficina_id: "office-1", nome: "Filtro QA", tipo_veiculo: "moto" };
    },
    async updateRow(args) {
      updated = args;
      return { $id: args.rowId, oficina_id: "office-1", ...args.data };
    },
  };
  const { state, json } = makeResponse();

  await handleBusinessRoute({
    req: {
      method: "PATCH",
      path: "/parts/part-1",
      bodyJson: {
        nome: "Filtro QA",
        codigo: "QA-FILTRO-01",
        preco_venda: 25.9,
        estoque_minimo: 1,
        tipo_veiculo: "ambos",
      },
      headers: {},
    },
    res: {},
    tables,
    profile: ownerProfile,
    json,
  });

  assert.equal(state.result.status, 200);
  assert.equal(updated?.data.tipo_veiculo, "ambos");
});

test("part writes reject unsupported vehicle types before opening a transaction", async () => {
  let transactionStarted = false;
  const tables = {
    async createTransaction() {
      transactionStarted = true;
      return { $id: "unexpected" };
    },
  };
  const { json } = makeResponse();

  await assert.rejects(
    handleBusinessRoute({
      req: {
        method: "POST",
        path: "/parts",
        bodyJson: {
          nome: "Peça inválida",
          preco_venda: 10,
          tipo_veiculo: "caminhao",
        },
        headers: {},
      },
      res: {},
      tables,
      profile: ownerProfile,
      json,
    }),
    (error) => error.status === 422 && error.code === "invalid_vehicle_type",
  );
  assert.equal(transactionStarted, false);
});


test("order detail includes motorcycle vehicle type for compatible catalog filtering", async () => {
  const tables = {
    async getRow({ tableId, rowId }) {
      if (tableId === "6b15fc450003d4ba9d5c" && rowId === "order-qa") {
        return {
          $id: "order-qa",
          oficina_id: "office-1",
          cliente_id: "client-qa",
          moto_id: "motorcycle-qa",
          status: "orcamento",
          valor_total_centavos: 0,
        };
      }
      if (tableId === "6b15fb2d0000897b8d30" && rowId === "client-qa") {
        return {
          $id: "client-qa",
          oficina_id: "office-1",
          nome: "Cliente QA",
          telefone: "79998424306",
        };
      }
      if (tableId === "6b15fbac0027176b74be" && rowId === "motorcycle-qa") {
        return {
          $id: "motorcycle-qa",
          oficina_id: "office-1",
          placa: "QAT6E28",
          marca: "Honda",
          modelo: "CG 160 QA",
          tipo_veiculo: "moto",
        };
      }
      return null;
    },
    async listRows() {
      return { rows: [] };
    },
  };
  const { state, json } = makeResponse();

  await handleBusinessRoute({
    req: { method: "GET", path: "/orders/order-qa", headers: {} },
    res: {},
    tables,
    profile: ownerProfile,
    json,
  });

  assert.equal(state.result.status, 200);
  assert.equal(state.result.body.data.motos.tipo_veiculo, "moto");
});


test("order photo listing exposes the Appwrite photo ID as the signed-content path", async () => {
  const tables = {
    async getRow({ tableId, rowId }) {
      assert.equal(tableId, "6b15fc450003d4ba9d5c");
      assert.equal(rowId, "order-qa");
      return { $id: "order-qa", oficina_id: "office-1", mecanico_id: null };
    },
    async listRows({ tableId, queries }) {
      assert.equal(tableId, "6b15fd8a00294c5f3c58");
      assert.ok(queries.some((query) => {
        const parsed = JSON.parse(query);
        return parsed.method === "equal" &&
          parsed.attribute === "os_id" &&
          parsed.values.includes("order-qa");
      }));
      return {
        rows: [{
          $id: "photo-qa",
          oficina_id: "office-1",
          os_id: "order-qa",
          drive_file_id: "drive-file-qa",
          nome_arquivo: "ofm-qa-photo.jpg",
          mime_type: "image/jpeg",
          tamanho_bytes: 29000,
          status_upload: "pronto",
          criado_em: "2026-12-08T12:00:00.000Z",
        }],
      };
    },
  };
  const { state, json } = makeResponse();

  await handleBusinessRoute({
    req: { method: "GET", path: "/orders/order-qa/photos", headers: {} },
    res: {},
    tables,
    profile: ownerProfile,
    json,
  });

  assert.equal(state.result.status, 200);
  assert.equal(state.result.body.data.length, 1);
  assert.equal(state.result.body.data[0].id, "photo-qa");
  assert.equal(state.result.body.data[0].path, "photo-qa");
  assert.equal(state.result.body.data[0].status_upload, "pronto");
});


test("basic plan cannot use complete-plan resources through the API", async () => {
  const attempts = [
    { method: "GET", path: "/parts" },
    { method: "POST", path: "/parts", bodyJson: { nome: "Filtro", tipo_veiculo: "moto" } },
    { method: "PATCH", path: "/parts/part-1", bodyJson: { nome: "Filtro", tipo_veiculo: "moto" } },
    { method: "DELETE", path: "/parts/part-1" },
    { method: "GET", path: "/reminders" },
    { method: "POST", path: "/reminders", bodyJson: { moto_id: "moto-1", tipo: "oleo", data_prevista: "2026-12-20" } },
    { method: "PATCH", path: "/reminders/reminder-1", bodyJson: { enviado: true } },
    { method: "DELETE", path: "/reminders/reminder-1" },
    { method: "GET", path: "/finance" },
    { method: "POST", path: "/finance", bodyJson: { tipo: "saida", descricao: "Teste", valor: 10 } },
    { method: "PATCH", path: "/finance/finance-1", bodyJson: { pago: true } },
    { method: "DELETE", path: "/finance/finance-1" },
  ];
  let writes = 0;
  const tables = {
    async getRow({ rowId }) {
      return { $id: rowId, oficina_id: "office-1" };
    },
    async listRows() { return { rows: [] }; },
    async createRow() { writes += 1; },
    async updateRow() { writes += 1; },
    async deleteRow() { writes += 1; },
    async createTransaction() { writes += 1; return { $id: "unexpected" }; },
  };
  const { json } = makeResponse();

  for (const attempt of attempts) {
    await assert.rejects(
      handleBusinessRoute({
        req: { ...attempt, headers: {} },
        res: {},
        tables,
        profile: basicOwnerProfile,
        json,
      }),
      (error) => error.status === 403 && error.code === "complete_plan_required",
      attempt.method + " " + attempt.path,
    );
  }
  assert.equal(writes, 0);
});

test("complete plan can list parts, reminders and finance", async () => {
  const tables = {
    async listRows() { return { rows: [] }; },
  };
  for (const path of ["/parts", "/reminders", "/finance"]) {
    const { state, json } = makeResponse();
    await handleBusinessRoute({
      req: { method: "GET", path, headers: {} },
      res: {},
      tables,
      profile: ownerProfile,
      json,
    });
    assert.equal(state.result.status, 200, path);
    assert.deepEqual(state.result.body.data, [], path);
  }
});

test("complete plan can create a reminder and a finance entry", async () => {
  const created = [];
  const tables = {
    async getRow({ rowId }) {
      return { $id: rowId, oficina_id: "office-1" };
    },
    async createRow(args) {
      created.push(args);
      return { $id: args.rowId, ...args.data };
    },
  };

  const reminder = makeResponse();
  await handleBusinessRoute({
    req: {
      method: "POST",
      path: "/reminders",
      bodyJson: { moto_id: "moto-1", tipo: "oleo", data_prevista: "2026-12-20" },
      headers: {},
    },
    res: {},
    tables,
    profile: ownerProfile,
    json: reminder.json,
  });
  assert.equal(reminder.state.result.status, 201);

  const finance = makeResponse();
  await handleBusinessRoute({
    req: {
      method: "POST",
      path: "/finance",
      bodyJson: { tipo: "saida", descricao: "Insumos", valor: 25.5, data: "2026-12-09" },
      headers: {},
    },
    res: {},
    tables,
    profile: ownerProfile,
    json: finance.json,
  });
  assert.equal(finance.state.result.status, 201);
  assert.equal(created.length, 2);
});

test("resending a quote link stores only the new hash and invalidates the previous link", async () => {
  const previousToken = "d".repeat(64);
  let updated;
  const tables = {
    async getRow({ rowId }) {
      if (rowId === "order-1") {
        return {
          $id: "order-1",
          oficina_id: "office-1",
          status: "aprovado",
          token_publico: storedHash(previousToken),
          token_publico_expira_em: new Date(Date.now() + 86400000).toISOString(),
        };
      }
      return null;
    },
    async updateRow(args) {
      updated = args;
      return {};
    },
  };
  const { state, json } = makeResponse();
  await handleBusinessRoute({
    req: { method: "POST", path: "/orders/order-1/quote-link", bodyJson: {}, headers: {} },
    res: {},
    tables,
    profile: ownerProfile,
    json,
  });
  assert.equal(state.result.status, 200);
  assert.match(state.result.body.token, /^[a-f0-9]{64}$/);
  assert.notEqual(state.result.body.token, previousToken);
  assert.equal(updated.data.token_publico, storedHash(state.result.body.token));
  assert.notEqual(updated.data.token_publico, storedHash(previousToken));
  assert.ok(updated.data.token_publico_expira_em);
});

test("order detail never exposes the public token or its hash", async () => {
  const tables = {
    async getRow({ rowId }) {
      if (rowId === "order-1") {
        return {
          $id: "order-1",
          oficina_id: "office-1",
          cliente_id: "client-1",
          moto_id: "moto-1",
          mecanico_id: null,
          numero: 3,
          status: "orcamento",
          valor_total_centavos: 5000,
          token_publico: storedHash("a".repeat(64)),
          token_publico_expira_em: new Date(Date.now() + 86400000).toISOString(),
        };
      }
      if (rowId === "client-1") return { $id: "client-1", oficina_id: "office-1", nome: "Cliente", telefone: null };
      if (rowId === "moto-1") return { $id: "moto-1", oficina_id: "office-1", placa: "ABC1D23", marca: "Honda", modelo: "CG" };
      return null;
    },
    async listRows() {
      return { rows: [] };
    },
  };
  const { state, json } = makeResponse();
  await handleBusinessRoute({
    req: { method: "GET", path: "/orders/order-1", headers: {} },
    res: {},
    tables,
    profile: ownerProfile,
    json,
  });
  assert.equal(state.result.status, 200);
  assert.equal("token_publico" in state.result.body.data, false);
  assert.equal(JSON.stringify(state.result.body).includes(storedHash("a".repeat(64))), false);
});
