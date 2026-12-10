import test from "node:test";
import assert from "node:assert/strict";
import {
  handleAdminRoute,
  isKnownAdminPath,
} from "../src/admin.js";
import { todayInSaoPaulo } from "../src/billing-reminders.js";

const account = { $id: "admin-user-1", email: "admin@example.com" };
const env = { APPWRITE_ADMIN_TEAM_ID: "admin-team" };

function response() {
  const state = { result: null };
  const json = (_res, _req, body, status = 200) => {
    state.result = { body, status };
    return state.result;
  };
  return { state, json };
}

function transactionTables(overrides = {}) {
  const staged = [];
  return {
    staged,
    async createTransaction() { return { $id: "tx-admin" }; },
    async createOperations({ operations }) { staged.push(...operations); },
    async updateTransaction() { return { status: "committed" }; },
    async getTransaction() { return { status: "committed" }; },
    ...overrides,
  };
}

function auditOperationFrom(tables) {
  return tables.staged.find((operation) => operation.tableId === "om_admin_auditoria");
}

function adminTeams() {
  return {
    async listMemberships() {
      return {
        memberships: [{
          $id: "admin-membership",
          userId: account.$id,
          teamId: env.APPWRITE_ADMIN_TEAM_ID,
          confirm: true,
          roles: ["admin"],
        }],
      };
    },
  };
}

test("recognizes supported administrative routes", () => {
  assert.equal(isKnownAdminPath("GET", "/admin/access"), true);
  assert.equal(isKnownAdminPath("GET", "/admin/offices"), true);
  assert.equal(isKnownAdminPath("GET", "/admin/alerts"), true);
  assert.equal(isKnownAdminPath("GET", "/admin/users"), true);
  assert.equal(isKnownAdminPath("GET", "/admin/audit"), true);
  assert.equal(isKnownAdminPath("GET", "/admin/metrics"), true);
  assert.equal(isKnownAdminPath("POST", "/admin/diagnostics"), true);
  assert.equal(isKnownAdminPath("POST", "/admin/reassign-owner"), true);
  assert.equal(isKnownAdminPath("POST", "/admin/release-trial"), true);
  assert.equal(isKnownAdminPath("PATCH", "/admin/offices/office-1"), true);
  assert.equal(isKnownAdminPath("PATCH", "/admin/alerts/alert-1/review"), true);
  assert.equal(isKnownAdminPath("GET", "/admin/billing-reminders/preview"), true);
  assert.equal(isKnownAdminPath("POST", "/admin/billing-reminders/dispatch"), true);
  assert.equal(isKnownAdminPath("POST", "/admin/anything"), false);
});

test("admin access is based on a confirmed membership in the configured admin Team", async () => {
  const { state, json } = response();
  await handleAdminRoute({
    req: { method: "GET", path: "/admin/access" },
    res: {},
    tables: {},
    account,
    userTeams: {},
    adminTeams: adminTeams(),
    users: {},
    json,
    env,
  });
  assert.deepEqual(state.result.body, { ok: true, isAdmin: true });
});

test("ordinary workshop members cannot query administrative data", async () => {
  let rowsRead = false;
  const { json } = response();
  await assert.rejects(
    handleAdminRoute({
      req: { method: "GET", path: "/admin/offices" },
      res: {},
      tables: { async listRows() { rowsRead = true; return { rows: [] }; } },
      account,
      userTeams: {},
      adminTeams: { async listMemberships() { return { memberships: [] }; } },
      users: {},
      json,
      env,
    }),
    (error) => error.status === 403 && error.code === "admin_required",
  );
  assert.equal(rowsRead, false);
});

test("admin can list offices while exposing no account credential fields", async () => {
  const tables = {
    async listRows(args) {
      if (args.tableId === "6b15f7d10010177bc5f2") {
        return {
          rows: [{
            $id: "office-1",
            owner_user_id: "owner-1",
            nome: "Oficina Teste",
            telefone: "11987654321",
            plano: "basico",
            status_assinatura: "ativo",
            criado_em: "2026-12-01T10:00:00.000Z",
          }],
        };
      }
      return {
        rows: [{
          $id: "owner-1",
          oficina_id: "office-1",
          papel: "dono",
          nome: "Responsável",
        }],
      };
    },
  };
  const users = {
    async get() {
      return { email: "owner@example.com", password: "should-not-be-returned" };
    },
  };
  const { state, json } = response();
  await handleAdminRoute({
    req: { method: "GET", path: "/admin/offices" },
    res: {},
    tables,
    account,
    userTeams: {},
    adminTeams: adminTeams(),
    users,
    json,
    env,
  });
  assert.equal(state.result.body.data[0].email, "owner@example.com");
  assert.equal("password" in state.result.body.data[0], false);
  assert.equal(state.result.body.data[0].id, "office-1");
});

test("admin subscription update validates plan and status before writing", async () => {
  const tables = transactionTables({
    async getRow() {
      return {
        $id: "office-1",
        plano: "basico",
        status_assinatura: "teste",
        teste_ate: "2026-12-14",
      };
    },
  });
  const { state, json } = response();
  await handleAdminRoute({
    req: {
      method: "PATCH",
      path: "/admin/offices/office-1",
      bodyJson: { plano: "completo", status: "ativo" },
    },
    res: {},
    tables,
    account,
    userTeams: {},
    adminTeams: adminTeams(),
    users: {},
    json,
    env,
  });
  assert.equal(state.result.body.ok, true);
  const updated = tables.staged.find((operation) => operation.action === "update");
  assert.equal(updated.data.plano, "completo");
  assert.equal(updated.data.status_assinatura, "ativo");
  const audit = auditOperationFrom(tables);
  assert.equal(audit.data.admin_id, account.$id);
  assert.equal(audit.data.email, account.email);
  assert.equal(audit.data.oficina_id, "office-1");
  assert.equal(audit.data.acao, "atualizar_assinatura_oficina");
  assert.deepEqual(JSON.parse(audit.data.detalhes), {
    antes: { plano: "basico", status_assinatura: "teste" },
    depois: { plano: "completo", status_assinatura: "ativo" },
  });
});

test("diagnostic lookup reports no existing profile for an unknown email", async () => {
  const tables = {
    async listRows(args) {
      if (args.tableId === "6b15ff720020cfff2008") return { rows: [] };
      return { rows: [] };
    },
  };
  const users = { async list() { return { users: [] }; } };
  const { state, json } = response();
  await handleAdminRoute({
    req: {
      method: "POST",
      path: "/admin/diagnostics",
      bodyJson: { email: "person@example.com" },
    },
    res: {},
    tables,
    account,
    userTeams: {},
    adminTeams: adminTeams(),
    users,
    json,
    env,
  });
  assert.equal(state.result.body.data.auth_existe, false);
  assert.equal(state.result.body.data.perfil, null);
  assert.equal(state.result.body.data.reserva_email_usada, false);
});

test("alert review is scoped to an existing alert and idempotent", async () => {
  let update = null;
  const tables = {
    async getRow() {
      return { $id: "alert-1", revisado_em: "2026-12-07T10:00:00.000Z" };
    },
    async updateRow(args) { update = args; },
  };
  const { state, json } = response();
  await handleAdminRoute({
    req: { method: "PATCH", path: "/admin/alerts/alert-1/review" },
    res: {},
    tables,
    account,
    userTeams: {},
    adminTeams: adminTeams(),
    users: {},
    json,
    env,
  });
  assert.equal(state.result.body.ok, true);
  assert.equal(update, null);
});


test("admin payments, requests and features expose only explicit fields", async () => {
  const rowsByTable = {
    om_pagamentos: [{
      $id: "payment-1", oficina_id: "office-1", plano: "completo",
      valor_centavos: 7990, status: "confirmado", criado_em: "2026-12-09T10:00:00.000Z",
      confirmado_em: null, novo_vencimento: null, motivo_rejeicao: null,
      provedor: "asaas", pix_payload: "nao-expor", asaas_payment_id: "nao-expor",
    }],
    om_solicitacoes: [{
      $id: "request-1", oficina_id: "office-1", categoria: "melhoria",
      escopo: "exclusivo", titulo: "Pedido", descricao: "Detalhes", status: "pendente",
      valor_estimado_centavos: 15000, resposta_admin: null,
      criado_em: "2026-12-09T10:00:00.000Z", atualizado_em: null, campo_interno: "nao-expor",
    }],
    om_funcionalidades: [{
      $id: "feature-1", oficina_id: "office-1", chave: "recurso_x", nome: "Recurso X",
      descricao: null, habilitado: true, criado_em: null, atualizado_em: null,
      campo_interno: "nao-expor",
    }],
    "6b15f7d10010177bc5f2": [{ $id: "office-1", nome: "Oficina Central" }],
  };
  const tables = {
    async listRows({ tableId }) { return { rows: rowsByTable[tableId] ?? [] }; },
  };
  const cases = [
    ["/admin/payments", ["pix_payload", "asaas_payment_id", "valor_centavos"]],
    ["/admin/support/requests", ["campo_interno", "valor_estimado_centavos"]],
    ["/admin/features", ["campo_interno"]],
  ];
  for (const [path, forbidden] of cases) {
    const { state, json } = response();
    await handleAdminRoute({
      req: { method: "GET", path }, res: {}, tables, account,
      userTeams: {}, adminTeams: adminTeams(), users: {}, json, env,
    });
    assert.equal(state.result.body.data[0].oficinas.nome, "Oficina Central", path);
    assert.deepEqual(state.result.body.meta, { limite: 5000, retornados: 1 }, path);
    for (const field of forbidden) {
      assert.equal(field in state.result.body.data[0], false, path + " " + field);
    }
  }
});

test("admin price, request and feature changes are audited with before and after", async () => {
  const priceTables = transactionTables({
    async listRows() {
      return { rows: [{ $id: "plan-1", plano: "basico", preco_centavos: 4990 }] };
    },
  });
  await handleAdminRoute({
    req: { method: "PATCH", path: "/admin/plans/basico", bodyJson: { preco: 54.9 } },
    res: {}, tables: priceTables, account, userTeams: {},
    adminTeams: adminTeams(), users: {}, json: response().json, env,
  });
  assert.deepEqual(JSON.parse(auditOperationFrom(priceTables).data.detalhes), {
    plano: "basico",
    antes: { preco_centavos: 4990 },
    depois: { preco_centavos: 5490 },
  });

  const requestTables = transactionTables({
    async getRow() {
      return {
        $id: "request-1", oficina_id: "office-1", status: "pendente",
        valor_estimado_centavos: null, resposta_admin: null,
      };
    },
  });
  await handleAdminRoute({
    req: {
      method: "PATCH", path: "/admin/support/requests/request-1",
      bodyJson: { status: "aprovada", valor_estimado: 200, resposta_admin: "Aprovado" },
    },
    res: {}, tables: requestTables, account, userTeams: {},
    adminTeams: adminTeams(), users: {}, json: response().json, env,
  });
  const requestAudit = JSON.parse(auditOperationFrom(requestTables).data.detalhes);
  assert.equal(requestAudit.antes.status, "pendente");
  assert.equal(requestAudit.depois.status, "aprovada");
  assert.equal(requestAudit.depois.valor_estimado_centavos, 20000);

  const featureTables = transactionTables({
    async getRow() {
      return { $id: "feature-1", oficina_id: "office-1", chave: "recurso_x", habilitado: false };
    },
  });
  await handleAdminRoute({
    req: { method: "PATCH", path: "/admin/features/feature-1", bodyJson: { habilitado: true } },
    res: {}, tables: featureTables, account, userTeams: {},
    adminTeams: adminTeams(), users: {}, json: response().json, env,
  });
  assert.deepEqual(JSON.parse(auditOperationFrom(featureTables).data.detalhes).depois, {
    habilitado: true,
  });
});

test("admin list limit is explicit instead of silently truncating", async () => {
  let calls = 0;
  const tables = {
    async listRows() {
      calls += 1;
      return { rows: Array.from({ length: 100 }, (_, index) => ({ $id: "row-" + index })) };
    },
  };
  await assert.rejects(
    handleAdminRoute({
      req: { method: "GET", path: "/admin/features" }, res: {}, tables, account,
      userTeams: {}, adminTeams: adminTeams(), users: {}, json: response().json, env,
    }),
    (error) => error.status === 413 && error.code === "admin_list_limit_exceeded",
  );
  assert.equal(calls, 51);
});

test("admin user directory exposes safe profile and authentication metadata", async () => {
  const tables = {
    async listRows(args) {
      if (args.tableId === "6b15fa920020e0a77f84") return { rows: [{ $id: "owner-1", nome: "Oficina Owner", papel: "dono", oficina_id: "office-1", criado_em: "2026-12-01T10:00:00.000Z", campo_interno: "nao-expor" }] };
      if (args.tableId === "6b15f7d10010177bc5f2") return { rows: [{ $id: "office-1", nome: "Oficina Central" }] };
      return { rows: [] };
    },
  };
  const users = { async get() { return { $id: "owner-1", email: "owner@example.com", emailVerification: true, accessedAt: "2026-12-08T10:00:00.000Z", password: "never-expose" }; } };
  const { state, json } = response();
  await handleAdminRoute({ req: { method: "GET", path: "/admin/users" }, res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(), users, json, env });
  const user = state.result.body.data[0];
  assert.equal(user.email, "owner@example.com");
  assert.equal(user.oficina_nome, "Oficina Central");
  assert.equal(user.email_confirmado, true);
  assert.equal("password" in user, false);
  assert.equal("campo_interno" in user, false);
});

test("admin audit listing parses details and limits returned event fields", async () => {
  const tables = { async listRows() { return { rows: [{ $id: "event-1", admin_id: "admin-user-1", email: "admin@example.com", oficina_id: "office-1", acao: "alterar_plano", motivo: "Solicitação aprovada", criado_em: "2026-12-08T10:00:00.000Z", detalhes: '{"plano":"completo"}', secret: "never-expose" }] }; } };
  const { state, json } = response();
  await handleAdminRoute({ req: { method: "GET", path: "/admin/audit" }, res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(), users: {}, json, env });
  assert.deepEqual(state.result.body.data[0].detalhes, { plano: "completo" });
  assert.equal("secret" in state.result.body.data[0], false);
});

test("admin metrics are aggregated and expose no office or payment identifiers", async () => {
  const rowsByTable = {
    "6b15f7d10010177bc5f2": [{
      $id: "office-1", nome: "Oficina Central", telefone: "11999999999",
      plano: "basico", status_assinatura: "ativo", vencimento_assinatura: "2999-01-01",
    }],
    om_pagamentos: [{
      $id: "payment-1", oficina_id: "office-1", status: "confirmado",
      valor_centavos: 4990, confirmado_em: new Date().toISOString(),
      pix_payload: "nao-expor",
    }],
    om_planos_cobranca: [{ plano: "basico", preco_centavos: 4990 }],
  };
  const tables = { async listRows({ tableId }) { return { rows: rowsByTable[tableId] ?? [] }; } };
  const { state, json } = response();
  await handleAdminRoute({
    req: { method: "GET", path: "/admin/metrics" }, res: {}, tables, account,
    userTeams: {}, adminTeams: adminTeams(), users: {}, json, env,
  });
  assert.equal(state.result.body.data.mrr_estimado.valor, 49.9);
  assert.equal(state.result.body.data.pagamentos_confirmados.oficinas_com_pagamento, 1);
  const serialized = JSON.stringify(state.result.body.data);
  assert.equal(serialized.includes("office-1"), false);
  assert.equal(serialized.includes("11999999999"), false);
  assert.equal(serialized.includes("nao-expor"), false);
});

test("admin offices support server pagination and search without the legacy cap", async () => {
  const calls = [];
  const tables = {
    async listRows(args) {
      calls.push(args);
      if (args.tableId === "6b15f7d10010177bc5f2") {
        return {
          rows: [
            { $id: "office-3", owner_user_id: "owner-3", nome: "Moto Central", telefone: "11911111111", plano: "basico", status_assinatura: "ativo", criado_em: "2026-12-03T10:00:00.000Z" },
            { $id: "office-4", owner_user_id: null, nome: "Moto Sul", telefone: "11922222222", plano: "completo", status_assinatura: "teste", criado_em: "2026-12-02T10:00:00.000Z" },
            { $id: "office-5", owner_user_id: null, nome: "Moto Norte", telefone: "11933333333", plano: "basico", status_assinatura: "ativo", criado_em: "2026-12-01T10:00:00.000Z" },
          ],
        };
      }
      return { rows: [{ $id: "owner-3", oficina_id: "office-3", papel: "dono", nome: "Responsável" }] };
    },
  };
  const users = { async get() { return { email: "owner3@example.com" }; } };
  const { state, json } = response();
  await handleAdminRoute({
    req: { method: "GET", path: "/admin/offices", query: { pagina: "2", por_pagina: "2", busca: "Moto" } },
    res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(), users, json, env,
  });
  assert.equal(state.result.body.data.length, 2);
  assert.equal(state.result.body.data[0].id, "office-3");
  assert.deepEqual(state.result.body.meta, {
    pagina: 2, por_pagina: 2, retornados: 2, tem_mais: true, busca: "Moto",
  });
  const officeQueries = calls[0].queries.map((query) => JSON.parse(query));
  assert.ok(officeQueries.some((query) => query.method === "limit" && query.values[0] === 3));
  assert.ok(officeQueries.some((query) => query.method === "offset" && query.values[0] === 2));
  const search = officeQueries.find((query) => query.method === "or");
  assert.ok(search, "busca deve virar cláusula or/contains no servidor");
  assert.ok(search.values.every((clause) => clause.method === "contains" && clause.values[0] === "Moto"));
});

test("admin pagination parameters are validated", async () => {
  const tables = { async listRows() { return { rows: [] }; } };
  for (const query of [{ pagina: "0" }, { por_pagina: "201" }, { pagina: "abc" }, { busca: "x".repeat(121) }]) {
    await assert.rejects(
      handleAdminRoute({
        req: { method: "GET", path: "/admin/offices", query },
        res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(),
        users: {}, json: response().json, env,
      }),
      (error) => error.status === 422 && error.code === "invalid_pagination",
    );
  }
});

test("admin audit pagination returns page metadata and keeps field projection", async () => {
  const tables = {
    async listRows() {
      return {
        rows: [
          { $id: "event-2", admin_id: "admin-user-1", email: "admin@example.com", oficina_id: null, acao: "alterar_preco_plano", motivo: "Ajuste", criado_em: "2026-12-08T10:00:00.000Z", detalhes: "{}", secret: "never-expose" },
          { $id: "event-3", admin_id: "admin-user-1", email: "admin@example.com", oficina_id: null, acao: "revisar_alerta_seguranca", motivo: "Revisão", criado_em: "2026-12-07T10:00:00.000Z", detalhes: "{}" },
        ],
      };
    },
  };
  const { state, json } = response();
  await handleAdminRoute({
    req: { method: "GET", path: "/admin/audit", query: { pagina: "1", por_pagina: "1" } },
    res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(), users: {}, json, env,
  });
  assert.equal(state.result.body.data.length, 1);
  assert.equal(state.result.body.meta.tem_mais, true);
  assert.equal("secret" in state.result.body.data[0], false);
});

test("admin features filter by office combined with pagination and search", async () => {
  const calls = [];
  const tables = {
    async listRows(args) {
      calls.push(args);
      if (args.tableId === "om_funcionalidades") {
        return {
          rows: [
            { $id: "feature-2", oficina_id: "office-1", chave: "estoque_avancado", nome: "Estoque avançado", descricao: null, habilitado: true, campo_interno: "nao-expor" },
            { $id: "feature-3", oficina_id: "office-1", chave: "estoque_relatorios", nome: "Estoque relatórios", descricao: null, habilitado: false },
            { $id: "feature-4", oficina_id: "office-1", chave: "estoque_alertas", nome: "Estoque alertas", descricao: null, habilitado: false },
          ],
        };
      }
      return { rows: [{ $id: "office-1", nome: "Oficina Um" }] };
    },
  };
  const { state, json } = response();
  await handleAdminRoute({
    req: {
      method: "GET",
      path: "/admin/features",
      query: { oficina_id: "office-1", pagina: "2", por_pagina: "2", busca: "estoque" },
    },
    res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(), users: {}, json, env,
  });
  assert.equal(state.result.body.data.length, 2);
  assert.equal(state.result.body.data[0].oficinas.nome, "Oficina Um");
  assert.equal("campo_interno" in state.result.body.data[0], false);
  assert.deepEqual(state.result.body.meta, {
    pagina: 2, por_pagina: 2, retornados: 2, tem_mais: true,
    busca: "estoque", oficina_id: "office-1",
  });
  const featureQueries = calls[0].queries.map((query) => JSON.parse(query));
  assert.ok(featureQueries.some((query) =>
    query.method === "equal" && query.attribute === "oficina_id" &&
    query.values[0] === "office-1"));
  assert.ok(featureQueries.some((query) => query.method === "limit" && query.values[0] === 3));
  assert.ok(featureQueries.some((query) => query.method === "offset" && query.values[0] === 2));
  const search = featureQueries.find((query) => query.method === "or");
  assert.ok(search, "busca deve virar cláusula or/contains no servidor");
  assert.ok(search.values.every((clause) => clause.method === "contains" && clause.values[0] === "estoque"));
});

test("admin features office filter also applies to the legacy list and is validated", async () => {
  const calls = [];
  const tables = {
    async listRows(args) {
      calls.push(args);
      if (args.tableId === "om_funcionalidades") {
        return { rows: [{ $id: "feature-1", oficina_id: "office-1", chave: "recurso_x", nome: "Recurso X", habilitado: false }] };
      }
      return { rows: [{ $id: "office-1", nome: "Oficina Um" }] };
    },
  };
  const { state, json } = response();
  await handleAdminRoute({
    req: { method: "GET", path: "/admin/features", query: { oficina_id: "office-1" } },
    res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(), users: {}, json, env,
  });
  assert.equal(state.result.body.data.length, 1);
  assert.equal(state.result.body.meta.oficina_id, "office-1");
  const featureQueries = calls[0].queries.map((query) => JSON.parse(query));
  assert.ok(featureQueries.some((query) =>
    query.method === "equal" && query.attribute === "oficina_id" &&
    query.values[0] === "office-1"));

  for (const oficina_id of ["", "office 1", "office/1", "x".repeat(37)]) {
    await assert.rejects(
      handleAdminRoute({
        req: { method: "GET", path: "/admin/features", query: { oficina_id } },
        res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(),
        users: {}, json: response().json, env,
      }),
      (error) => error.status === 422 && error.code === "invalid_office_filter",
    );
  }
});

function flattenQueries(queries) {
  const flat = [];
  for (const query of queries) {
    const parsed = typeof query === "string" ? JSON.parse(query) : query;
    flat.push(parsed);
    if (Array.isArray(parsed.values)) {
      for (const value of parsed.values) {
        if (value && typeof value === "object" && value.method) {
          flat.push(...flattenQueries([value]));
        }
      }
    }
  }
  return flat;
}

test("admin offices filter by derived status and plan combined with pagination and search", async () => {
  const calls = [];
  const tables = {
    async listRows(args) {
      calls.push(args);
      if (args.tableId === "6b15f7d10010177bc5f2") {
        return {
          rows: [
            { $id: "office-1", owner_user_id: null, nome: "Moto Central", telefone: "11911111111", plano: "completo", status_assinatura: "ativo", criado_em: "2026-12-03T10:00:00.000Z" },
            { $id: "office-2", owner_user_id: null, nome: "Moto Sul", telefone: "11922222222", plano: "completo", status_assinatura: "ativo", criado_em: "2026-12-02T10:00:00.000Z" },
          ],
        };
      }
      return { rows: [] };
    },
  };
  const { state, json } = response();
  await handleAdminRoute({
    req: {
      method: "GET", path: "/admin/offices",
      query: { pagina: "1", por_pagina: "1", busca: "Moto", status: "ativas", plano: "completo" },
    },
    res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(),
    users: {}, json, env,
  });
  assert.equal(state.result.body.data.length, 1);
  assert.equal(state.result.body.meta.status, "ativas");
  assert.equal(state.result.body.meta.plano, "completo");
  assert.equal(state.result.body.meta.tem_mais, true);
  const flat = flattenQueries(calls[0].queries);
  assert.ok(flat.some((q) => q.method === "equal" && q.attribute === "status_assinatura" && q.values[0] === "ativo"));
  assert.ok(flat.some((q) => q.method === "equal" && q.attribute === "plano" && q.values[0] === "completo"));
  assert.ok(flat.some((q) => q.method === "greaterThanEqual" && q.attribute === "vencimento_assinatura"));
  assert.ok(flat.some((q) => q.method === "contains" && q.values[0] === "Moto"));
  assert.ok(flat.some((q) => q.method === "limit" && q.values[0] === 2));
});

test("admin offices status filters cover testes and bloqueadas and apply to the legacy list", async () => {
  for (const [status, attribute, method] of [
    ["testes", "teste_ate", "greaterThanEqual"],
    ["bloqueadas", "teste_ate", "lessThan"],
  ]) {
    const calls = [];
    const tables = {
      async listRows(args) {
        calls.push(args);
        if (args.tableId === "6b15f7d10010177bc5f2") {
          return { rows: [{ $id: "office-1", owner_user_id: null, nome: "Moto", plano: "basico", status_assinatura: "teste", criado_em: "2026-12-01T10:00:00.000Z" }] };
        }
        return { rows: [] };
      },
    };
    const { state, json } = response();
    await handleAdminRoute({
      req: { method: "GET", path: "/admin/offices", query: { status } },
      res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(),
      users: {}, json, env,
    });
    assert.equal(state.result.body.meta.status, status);
    assert.equal(state.result.body.meta.limite, 5000);
    const flat = flattenQueries(calls[0].queries);
    assert.ok(flat.some((q) => q.method === method && q.attribute === attribute), status);
  }
});

test("admin offices status and plan filters are validated", async () => {
  const tables = { async listRows() { return { rows: [] }; } };
  for (const [query, code] of [
    [{ status: "ativo" }, "invalid_office_status_filter"],
    [{ status: "" }, "invalid_office_status_filter"],
    [{ plano: "premium" }, "invalid_plan_filter"],
    [{ plano: "" }, "invalid_plan_filter"],
  ]) {
    await assert.rejects(
      handleAdminRoute({
        req: { method: "GET", path: "/admin/offices", query },
        res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(),
        users: {}, json: response().json, env,
      }),
      (error) => error.status === 422 && error.code === code,
    );
  }
});

test("admin requests filter by status combined with pagination and search, legacy and validation", async () => {
  const calls = [];
  const tables = {
    async listRows(args) {
      calls.push(args);
      if (args.tableId === "om_solicitacoes") {
        return {
          rows: [
            { $id: "request-1", oficina_id: "office-1", categoria: "melhoria", escopo: "geral", titulo: "Estoque", descricao: "Melhorar estoque", status: "pendente", criado_em: "2026-12-03T10:00:00.000Z", campo_interno: "nao-expor" },
            { $id: "request-2", oficina_id: "office-1", categoria: "melhoria", escopo: "geral", titulo: "Estoque 2", descricao: "Outra", status: "pendente", criado_em: "2026-12-02T10:00:00.000Z" },
          ],
        };
      }
      return { rows: [{ $id: "office-1", nome: "Oficina Um" }] };
    },
  };
  const { state, json } = response();
  await handleAdminRoute({
    req: {
      method: "GET", path: "/admin/support/requests",
      query: { pagina: "1", por_pagina: "1", busca: "estoque", status: "pendente" },
    },
    res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(),
    users: {}, json, env,
  });
  assert.equal(state.result.body.data.length, 1);
  assert.equal(state.result.body.meta.status, "pendente");
  assert.equal(state.result.body.meta.tem_mais, true);
  assert.equal("campo_interno" in state.result.body.data[0], false);
  const flat = flattenQueries(calls.find((call) => call.tableId === "om_solicitacoes").queries);
  assert.ok(flat.some((q) => q.method === "equal" && q.attribute === "status" && q.values[0] === "pendente"));
  assert.ok(flat.some((q) => q.method === "contains" && q.values[0] === "estoque"));

  // Legado filtrado (sem paginação) mantém meta com limite e status.
  const legacy = response();
  await handleAdminRoute({
    req: { method: "GET", path: "/admin/support/requests", query: { status: "concluida" } },
    res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(),
    users: {}, json: legacy.json, env,
  });
  assert.equal(legacy.state.result.body.meta.status, "concluida");
  assert.equal(legacy.state.result.body.meta.limite, 5000);

  for (const status of ["", "aberta", "PENDENTE"]) {
    await assert.rejects(
      handleAdminRoute({
        req: { method: "GET", path: "/admin/support/requests", query: { status } },
        res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(),
        users: {}, json: response().json, env,
      }),
      (error) => error.status === 422 && error.code === "invalid_request_status_filter",
    );
  }
});

test("admin offices search also matches the owner email resolved from Auth", async () => {
  const calls = [];
  const tables = {
    async listRows(args) {
      calls.push(args);
      if (args.tableId === "6b15f7d10010177bc5f2") {
        return { rows: [{ $id: "office-9", owner_user_id: "owner-9", nome: "Oficina Nove", telefone: "11999999999", plano: "basico", status_assinatura: "ativo", criado_em: "2026-12-03T10:00:00.000Z" }] };
      }
      return { rows: [{ $id: "owner-9", oficina_id: "office-9", papel: "dono", nome: "Responsável" }] };
    },
  };
  const listArgs = [];
  const users = {
    async list(args) {
      listArgs.push(args);
      return { users: [
        { $id: "owner-9", email: "dono@exemplo.com", name: "Outra Pessoa" },
        { $id: "owner-x", email: "sem-match@outro.com", name: "exemplo.com no nome" },
      ] };
    },
    async get() { return { email: "dono@exemplo.com" }; },
  };
  const { state, json } = response();
  await handleAdminRoute({
    req: { method: "GET", path: "/admin/offices", query: { pagina: "1", por_pagina: "10", busca: "exemplo.com" } },
    res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(), users, json, env,
  });
  assert.equal(state.result.body.data[0].email, "dono@exemplo.com");
  assert.equal(listArgs[0].search, "exemplo.com");
  const flat = flattenQueries(calls[0].queries);
  assert.ok(flat.some((q) => q.method === "contains" && q.attribute === "nome"));
  assert.ok(flat.some((q) => q.method === "contains" && q.attribute === "telefone"));
  const ownerClause = flat.find((q) => q.method === "equal" && q.attribute === "owner_user_id");
  assert.deepEqual(ownerClause.values, ["owner-9"], "só e-mail que contém o termo entra; nome da conta não");
});

test("admin users search covers email, office name and role including funcionario alias", async () => {
  const calls = [];
  const tables = {
    async listRows(args) {
      calls.push(args);
      if (args.tableId === "6b15fa920020e0a77f84") {
        return { rows: [{ $id: "user-1", nome: "Maria", papel: "mecanico", oficina_id: "office-1", criado_em: "2026-12-01T10:00:00.000Z" }] };
      }
      return { rows: [{ $id: "office-1", nome: "Oficina Central" }] };
    },
  };
  const users = {
    async list({ search }) {
      return { users: search.includes("@") ? [{ $id: "user-1", email: "maria@exemplo.com", name: "Maria" }] : [] };
    },
    async get() { return { email: "maria@exemplo.com", emailVerification: true }; },
  };
  const userQueriesFor = async (busca) => {
    calls.length = 0;
    const { state, json } = response();
    await handleAdminRoute({
      req: { method: "GET", path: "/admin/users", query: { pagina: "1", por_pagina: "10", busca } },
      res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(), users, json, env,
    });
    assert.equal(state.result.body.data[0].oficina_nome, "Oficina Central");
    return flattenQueries(calls.find((call) => call.tableId === "6b15fa920020e0a77f84").queries);
  };

  const byEmail = await userQueriesFor("maria@exemplo.com");
  assert.deepEqual(byEmail.find((q) => q.method === "equal" && q.attribute === "$id").values, ["user-1"]);

  const byOffice = await userQueriesFor("Central");
  assert.deepEqual(byOffice.find((q) => q.method === "equal" && q.attribute === "oficina_id").values, ["office-1"]);
  assert.ok(byOffice.some((q) => q.method === "contains" && q.attribute === "papel"));

  const byRole = await userQueriesFor("funcionário");
  assert.ok(byRole.some((q) => q.method === "equal" && q.attribute === "papel" && q.values[0] === "mecanico"));
});

test("admin payments search covers office name and provider", async () => {
  const calls = [];
  const tables = {
    async listRows(args) {
      calls.push(args);
      if (args.tableId === "om_pagamentos") {
        return { rows: [{ $id: "payment-1", oficina_id: "office-1", plano: "completo", valor_centavos: 7990, status: "confirmado", provedor: "asaas", criado_em: "2026-12-09T10:00:00.000Z" }] };
      }
      return { rows: [{ $id: "office-1", nome: "Oficina Central" }] };
    },
  };
  const { state, json } = response();
  await handleAdminRoute({
    req: { method: "GET", path: "/admin/payments", query: { pagina: "1", por_pagina: "10", busca: "Central" } },
    res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(), users: {}, json, env,
  });
  assert.equal(state.result.body.data[0].oficinas.nome, "Oficina Central");
  const flat = flattenQueries(calls.find((call) => call.tableId === "om_pagamentos").queries);
  for (const attribute of ["plano", "status", "provedor"]) {
    assert.ok(flat.some((q) => q.method === "contains" && q.attribute === attribute), attribute);
  }
  assert.deepEqual(flat.find((q) => q.method === "equal" && q.attribute === "oficina_id").values, ["office-1"]);
});

test("admin search covers feature description, request fields and audit/alert reasons", async () => {
  const cases = [
    ["/admin/features", "om_funcionalidades", ["nome", "chave", "descricao"]],
    ["/admin/support/requests", "om_solicitacoes", ["titulo", "descricao", "categoria", "escopo", "status", "resposta_admin"]],
    ["/admin/audit", "om_admin_auditoria", ["acao", "email", "motivo"]],
    ["/admin/alerts", "om_alertas_seguranca", ["email", "telefone", "motivo"]],
  ];
  for (const [path, tableId, attributes] of cases) {
    const calls = [];
    const tables = {
      async listRows(args) {
        calls.push(args);
        return { rows: [] };
      },
    };
    await handleAdminRoute({
      req: { method: "GET", path, query: { pagina: "1", por_pagina: "10", busca: "termo" } },
      res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(),
      users: {}, json: response().json, env,
    });
    const flat = flattenQueries(calls.find((call) => call.tableId === tableId).queries);
    for (const attribute of attributes) {
      assert.ok(
        flat.some((q) => q.method === "contains" && q.attribute === attribute && q.values[0] === "termo"),
        path + " " + attribute,
      );
    }
  }
});

test("admin cross-entity search fails explicitly instead of paginating a partial match set", async () => {
  const tables = {
    async listRows(args) {
      if (args.tableId === "6b15f7d10010177bc5f2") {
        return { rows: Array.from({ length: 501 }, (_, index) => ({ $id: "office-" + index, nome: "Oficina " + index })) };
      }
      return { rows: [] };
    },
  };
  await assert.rejects(
    handleAdminRoute({
      req: { method: "GET", path: "/admin/payments", query: { pagina: "1", por_pagina: "10", busca: "Oficina" } },
      res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(),
      users: {}, json: response().json, env,
    }),
    (error) => error.status === 422 && error.code === "admin_search_too_broad",
  );

  const users = {
    async list() {
      return { users: Array.from({ length: 100 }, (_, index) => ({ $id: "user-" + index, email: "pessoa@exemplo.com" })) };
    },
  };
  await assert.rejects(
    handleAdminRoute({
      req: { method: "GET", path: "/admin/offices", query: { pagina: "1", por_pagina: "10", busca: "exemplo.com" } },
      res: {}, tables: { async listRows() { return { rows: [] }; } }, account,
      userTeams: {}, adminTeams: adminTeams(), users, json: response().json, env,
    }),
    (error) => error.status === 422 && error.code === "admin_search_too_broad",
  );
});

test("billing reminder preview lists only eligible offices and sends nothing", async () => {
  const addDays = (dateOnly, days) =>
    new Date(Date.parse(dateOnly + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
  const today = todayInSaoPaulo();
  const offices = [
    {
      $id: "office-eligible", owner_user_id: "owner-1", nome: "Oficina Elegível",
      telefone: "5511999999999", plano: "basico", status_assinatura: "ativo",
      vencimento_assinatura: addDays(today, 5), cancelamento_agendado: false,
    },
    {
      $id: "office-outside", owner_user_id: "owner-2", nome: "Oficina Fora",
      plano: "completo", status_assinatura: "ativo",
      vencimento_assinatura: addDays(today, 20), cancelamento_agendado: false,
    },
  ];
  const tables = {
    async listRows({ tableId }) {
      if (tableId === "6b15f7d10010177bc5f2") return { rows: offices };
      if (tableId === "om_planos_cobranca") {
        return { rows: [{ $id: "plan-1", plano: "basico", preco_centavos: 4990 }] };
      }
      return { rows: [] };
    },
  };
  const users = { async get() { return { email: "dono@example.com" }; } };
  const { state, json } = response();
  await handleAdminRoute({
    req: { method: "GET", path: "/admin/billing-reminders/preview" },
    res: {}, tables, account, userTeams: {}, adminTeams: adminTeams(), users, json, env,
  });
  assert.equal(state.result.body.data.length, 1);
  const [preview] = state.result.body.data;
  assert.equal(preview.oficina_id, "office-eligible");
  assert.equal(preview.email, "dono@example.com");
  assert.equal(preview.janela, "faltam_5_dias");
  assert.match(preview.texto, /Oficina Elegível/);
  assert.equal(state.result.body.meta.envio_habilitado, false);
  assert.equal(state.result.body.meta.disparo_permitido, false);
  assert.equal(state.result.body.meta.oficinas_avaliadas, 2);
});

test("billing reminder dispatch is refused while sending is not configured", async () => {
  const { json } = response();
  const base = {
    req: { method: "POST", path: "/admin/billing-reminders/dispatch" },
    res: {}, tables: {}, account, userTeams: {}, adminTeams: adminTeams(), users: {}, json,
  };
  await assert.rejects(
    handleAdminRoute({ ...base, env }),
    (error) => error.status === 409 && error.code === "envio_desabilitado_por_flag",
  );
  await assert.rejects(
    handleAdminRoute({ ...base, env: { ...env, BILLING_REMINDERS_SEND_ENABLED: "true" } }),
    (error) => error.status === 409 && error.code === "provedor_de_envio_nao_configurado",
  );
});
