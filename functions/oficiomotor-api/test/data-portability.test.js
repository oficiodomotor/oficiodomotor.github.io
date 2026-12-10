import test from "node:test";
import assert from "node:assert/strict";
import { handleBusinessRoute, isKnownBusinessPath } from "../src/business.js";

const ownerProfile = {
  user: { id: "user-1", nome: "Dono", papel: "dono" },
  oficina: { id: "office-1", plano: "completo", tipo_atendimento: "ambos" },
  podeGravar: true,
};
const basicOwnerProfile = {
  ...ownerProfile,
  oficina: { ...ownerProfile.oficina, plano: "basico" },
};
const mechanicProfile = {
  ...ownerProfile,
  user: { ...ownerProfile.user, papel: "mecanico" },
};

function makeResponse() {
  const state = { result: null };
  const json = (_res, _req, body, status = 200) => {
    state.result = { body, status };
    return state.result;
  };
  return { state, json };
}

function officeFilterOf(callArgs) {
  return callArgs.queries.some((query) => {
    const parsed = JSON.parse(query);
    return parsed.method === "equal" &&
      parsed.attribute === "oficina_id" &&
      parsed.values.includes("office-1");
  });
}

test("export routes are known business paths", () => {
  assert.equal(isKnownBusinessPath("GET", "/workshop/export"), true);
  assert.equal(isKnownBusinessPath("POST", "/workshop/import"), true);
});

test("owner exports only own workshop rows, without internal fields", async () => {
  const captured = [];
  const tables = {
    async listRows(args) {
      captured.push(args);
      return {
        rows: [{
          $id: "order-1",
          oficina_id: "office-1",
          numero: 7,
          cliente_id: "client-1",
          moto_id: "moto-1",
          status: "entregue",
          defeito_relatado: "Troca de óleo",
          km_entrada: 10000,
          valor_total: "150.00",
          valor_total_centavos: 15000,
          token_publico: "segredo-que-nao-pode-sair",
          criado_em: "2026-12-01T00:00:00.000Z",
          aprovado_em: null,
          entregue_em: null,
        }],
      };
    },
  };
  const { state, json } = makeResponse();
  await handleBusinessRoute({
    req: { method: "GET", path: "/workshop/export", query: { conjunto: "ordens_servico", limite: "1000" }, headers: {} },
    res: {}, tables, profile: ownerProfile, json,
  });
  assert.equal(state.result.status, 200);
  assert.equal(captured.length, 1);
  assert.equal(officeFilterOf(captured[0]), true);
  const linha = state.result.body.linhas[0];
  assert.equal(linha.id, "order-1");
  assert.equal(linha.valor_total, 150);
  assert.equal("token_publico" in linha, false);
  assert.equal("oficina_id" in linha, false);
  assert.equal(state.result.body.tem_mais, false);
});

test("mechanic cannot export and basic plan cannot export finance/parts", async () => {
  const tables = { async listRows() { return { rows: [] }; } };
  const { json } = makeResponse();
  await assert.rejects(
    handleBusinessRoute({
      req: { method: "GET", path: "/workshop/export", query: { conjunto: "clientes" }, headers: {} },
      res: {}, tables, profile: mechanicProfile, json,
    }),
    (error) => error.status === 403 && error.code === "owner_required",
  );
  for (const conjunto of ["financeiro", "pecas"]) {
    await assert.rejects(
      handleBusinessRoute({
        req: { method: "GET", path: "/workshop/export", query: { conjunto }, headers: {} },
        res: {}, tables, profile: basicOwnerProfile, json,
      }),
      (error) => error.status === 403 && error.code === "complete_plan_required",
    );
  }
});

test("export pagination caps page size and reports tem_mais", async () => {
  let limitQuery = null;
  const tables = {
    async listRows(args) {
      limitQuery = args.queries.map((q) => JSON.parse(q)).find((q) => q.method === "limit");
      return {
        rows: Array.from({ length: 1001 }, (_, i) => ({
          $id: "client-" + i, oficina_id: "office-1", nome: "Cliente " + i,
          telefone: null, observacoes: null, criado_em: null,
        })),
      };
    },
  };
  const { state, json } = makeResponse();
  await handleBusinessRoute({
    req: { method: "GET", path: "/workshop/export", query: { conjunto: "clientes", limite: "99999" }, headers: {} },
    res: {}, tables, profile: ownerProfile, json,
  });
  assert.deepEqual(limitQuery.values, [1001]);
  assert.equal(state.result.body.linhas.length, 1000);
  assert.equal(state.result.body.tem_mais, true);
});

function importTables(existing = {}) {
  const created = [];
  const tables = {
    created,
    async listRows(args) {
      // Identifica a tabela pelo ID conhecido do schema.
      const byTable = {
        "6b15fb2d0000897b8d30": existing.clientes ?? [],
        "6b15fbac0027176b74be": existing.motos ?? [],
        "6b15fe470024021d7470": existing.pecas ?? [],
      };
      return { rows: byTable[args.tableId] ?? [] };
    },
    async createRow(args) {
      created.push(args);
      return { $id: args.rowId, ...args.data };
    },
    async createTransaction() { return { $id: "tx-1" }; },
    async createOperations(args) { created.push(...args.operations); },
    async updateTransaction() { return {}; },
  };
  return tables;
}

test("import preview validates per line and writes nothing", async () => {
  const tables = importTables({
    clientes: [{ $id: "client-1", oficina_id: "office-1", nome: "Maria", telefone: "79999998888" }],
    motos: [{ $id: "moto-1", oficina_id: "office-1", cliente_id: "client-1", placa: "ABC1D23" }],
  });
  const { state, json } = makeResponse();
  await handleBusinessRoute({
    req: {
      method: "POST", path: "/workshop/import", headers: {},
      bodyJson: {
        tipo: "clientes_veiculos", confirmar: false,
        linhas: [
          { nome_cliente: "João", telefone: "79988887777", placa: "XYZ9A88", tipo_veiculo: "carro" },
          { nome_cliente: "Maria", telefone: "79999998888", placa: "ABC1D23", tipo_veiculo: "moto" },
          { nome_cliente: "", placa: "AAA1A11" },
          { nome_cliente: "Ana", telefone: "123", placa: "BBB2B22" },
        ],
      },
    },
    res: {}, tables, profile: ownerProfile, json,
  });
  assert.equal(tables.created.length, 0);
  assert.equal(state.result.body.resumo.validas, 1);
  assert.equal(state.result.body.resumo.duplicadas, 1);
  assert.equal(state.result.body.resumo.erros, 2);
  assert.deepEqual(state.result.body.detalhes.map((d) => d.linha), [2, 3, 4, 5]);
});

test("import confirm creates client+vehicle in own workshop and reuses existing client", async () => {
  const tables = importTables({
    clientes: [{ $id: "client-1", oficina_id: "office-1", nome: "Maria", telefone: "79999998888" }],
    motos: [],
  });
  const { state, json } = makeResponse();
  await handleBusinessRoute({
    req: {
      method: "POST", path: "/workshop/import", headers: {},
      bodyJson: {
        tipo: "clientes_veiculos", confirmar: true,
        linhas: [
          { nome_cliente: "Maria", telefone: "(79) 99999-8888", placa: "abc-1d23", tipo_veiculo: "moto", marca: "Honda" },
          { nome_cliente: "João", telefone: "79988887777", placa: "XYZ9A88", tipo_veiculo: "carro" },
          { nome_cliente: "João", telefone: "79988887777", placa: "XYZ9A88", tipo_veiculo: "carro" },
        ],
      },
    },
    res: {}, tables, profile: ownerProfile, json,
  });
  assert.equal(state.result.body.resumo.importadas, 2);
  assert.equal(state.result.body.resumo.duplicadas, 1);
  assert.equal(state.result.body.resumo.clientes_criados, 1);
  assert.equal(state.result.body.resumo.veiculos_criados, 2);
  assert.equal(tables.created.every((c) => c.data.oficina_id === "office-1"), true);
  const mariaVehicle = tables.created.find((c) => c.data.placa === "ABC1D23");
  assert.equal(mariaVehicle.data.cliente_id, "client-1");
});

test("parts import requires complete plan, dedupes by code and parses BR money", async () => {
  const tables = importTables({
    pecas: [{ $id: "part-1", oficina_id: "office-1", nome: "Filtro", codigo: "flt-1", tipo_veiculo: "moto" }],
  });
  const { state, json } = makeResponse();
  await assert.rejects(
    handleBusinessRoute({
      req: {
        method: "POST", path: "/workshop/import", headers: {},
        bodyJson: { tipo: "pecas", confirmar: true, linhas: [{ nome: "Kit", preco_venda: "10,00" }] },
      },
      res: {}, tables, profile: basicOwnerProfile, json,
    }),
    (error) => error.status === 403 && error.code === "complete_plan_required",
  );
  await handleBusinessRoute({
    req: {
      method: "POST", path: "/workshop/import", headers: {},
      bodyJson: {
        tipo: "pecas", confirmar: true,
        linhas: [
          { nome: "Filtro de óleo", codigo: "FLT-1", tipo_veiculo: "moto", preco_venda: "29,90" },
          { nome: "Kit relação", codigo: "KIT-1", tipo_veiculo: "moto", preco_venda: "1.250,75", quantidade_estoque: "5", estoque_minimo: "2" },
        ],
      },
    },
    res: {}, tables, profile: ownerProfile, json,
  });
  assert.equal(state.result.body.resumo.duplicadas, 1);
  assert.equal(state.result.body.resumo.pecas_criadas, 1);
  const kit = tables.created.find((c) => c.data.nome === "Kit relação");
  assert.equal(kit.data.preco_venda_centavos, 125075);
  assert.equal(kit.data.oficina_id, "office-1");
  const movement = tables.created.find((c) => c.data.origem === "cadastro_inicial");
  assert.equal(movement.data.quantidade_delta, 5);
});

test("mechanic cannot import and oversized import is rejected", async () => {
  const tables = importTables();
  const { json } = makeResponse();
  await assert.rejects(
    handleBusinessRoute({
      req: {
        method: "POST", path: "/workshop/import", headers: {},
        bodyJson: { tipo: "clientes_veiculos", confirmar: true, linhas: [{ nome_cliente: "X" }] },
      },
      res: {}, tables, profile: mechanicProfile, json,
    }),
    (error) => error.status === 403 && error.code === "owner_required",
  );
  await assert.rejects(
    handleBusinessRoute({
      req: {
        method: "POST", path: "/workshop/import", headers: {},
        bodyJson: {
          tipo: "clientes_veiculos", confirmar: false,
          linhas: Array.from({ length: 501 }, () => ({ nome_cliente: "X" })),
        },
      },
      res: {}, tables, profile: ownerProfile, json,
    }),
    (error) => error.status === 422 && error.code === "import_too_many_rows",
  );
});
