import { ID, Query } from "node-appwrite";
import { ensureBillingPlans } from "./billing.js";
import { computeAdminMetrics } from "./admin-metrics.js";
import {
  billingReminderDispatchGuard,
  billingRemindersSendEnabled,
  buildBillingReminderPreview,
  todayInSaoPaulo,
} from "./billing-reminders.js";
import {
  addIsoDays,
  brazilToday,
  canonicalEmail,
  normalizePhone,
  sha256,
  isValidBrazilPhone,
} from "./domain.js";

const DATABASE_ID = "6b15f77b001bcdeef805";
const TABLES = Object.freeze({
  oficinas: "6b15f7d10010177bc5f2",
  usuarios: "6b15fa920020e0a77f84",
  testes_usados: "6b15ff720020cfff2008",
  auditoria: "om_admin_auditoria",
  alertas: "om_alertas_seguranca",
  pagamentos: "om_pagamentos",
  planos: "om_planos_cobranca",
  solicitacoes: "om_solicitacoes",
  funcionalidades: "om_funcionalidades",
});

function fail(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}

function readBody(req) {
  if (req.bodyJson && typeof req.bodyJson === "object" && !Array.isArray(req.bodyJson)) return req.bodyJson;
  if (!req.bodyText) return {};
  try {
    const value = JSON.parse(req.bodyText);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    fail(400, "invalid_json", "JSON inválido.");
  }
}

function required(value, label, min, max) {
  const text = String(value ?? "").trim();
  if (text.length < min || text.length > max) {
    fail(422, "validation_error", label + " deve ter entre " + min + " e " + max + " caracteres.");
  }
  return text;
}

const ADMIN_LIST_LIMIT = 5000;

async function listAll(tables, tableId, queries = []) {
  const rows = [];
  for (let offset = 0; offset < ADMIN_LIST_LIMIT; offset += 100) {
    const page = await tables.listRows({
      databaseId: DATABASE_ID,
      tableId,
      queries: [...queries, Query.limit(100), Query.offset(offset)],
      total: false,
    });
    rows.push(...page.rows);
    if (page.rows.length < 100) return rows;
  }
  // Nunca truncar silenciosamente: acima do teto, a tela administrativa
  // precisa de paginação/busca no servidor antes de exibir uma lista parcial.
  const probe = await tables.listRows({
    databaseId: DATABASE_ID,
    tableId,
    queries: [...queries, Query.limit(1), Query.offset(ADMIN_LIST_LIMIT)],
    total: false,
  });
  if (probe.rows.length) {
    fail(
      413,
      "admin_list_limit_exceeded",
      "A lista administrativa excedeu o limite de " + ADMIN_LIST_LIMIT +
        " registros. Refine a consulta ou implemente paginação no servidor antes de continuar.",
    );
  }
  return rows;
}

function listMeta(data) {
  return { limite: ADMIN_LIST_LIMIT, retornados: data.length };
}

// Paginação/busca no servidor (opt-in por query string). Sem os parâmetros
// pagina/por_pagina/busca, as listas mantêm o comportamento legado: lista
// completa até o teto explícito de ADMIN_LIST_LIMIT com erro 413 acima dele.
// Com os parâmetros, a consulta é paginada no banco e não esbarra no teto.
const ADMIN_PAGE_DEFAULT = 50;
const ADMIN_PAGE_MAX = 200;

function getQueryParam(req, key) {
  const value = req.query?.[key];
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function parseListParams(req) {
  const rawPage = getQueryParam(req, "pagina");
  const rawSize = getQueryParam(req, "por_pagina");
  const rawSearch = getQueryParam(req, "busca");
  if (rawPage === null && rawSize === null && rawSearch === null) return null;
  const pagina = rawPage === null ? 1 : Number(rawPage);
  const porPagina = rawSize === null ? ADMIN_PAGE_DEFAULT : Number(rawSize);
  const busca = String(rawSearch ?? "").trim();
  if (
    !Number.isInteger(pagina) || pagina < 1 ||
    !Number.isInteger(porPagina) || porPagina < 1 || porPagina > ADMIN_PAGE_MAX ||
    busca.length > 120
  ) {
    fail(
      422,
      "invalid_pagination",
      "Informe pagina >= 1, por_pagina entre 1 e " + ADMIN_PAGE_MAX +
        " e busca com no máximo 120 caracteres.",
    );
  }
  return { pagina, porPagina, busca };
}

function searchQueries(fields, term, extraClauses = []) {
  if (!term) return [];
  const clauses = [
    ...fields.map((field) => Query.contains(field, term)),
    ...extraClauses,
  ];
  return clauses.length === 1 ? clauses : [Query.or(clauses)];
}

// Buscas que atravessam tabelas/Auth (e-mail do dono, nome da oficina de um
// pagamento/usuário) são resolvidas antes da paginação: os IDs que casam
// viram cláusulas `equal` dentro do mesmo OR da busca, então a página
// retornada já vem filtrada e ordenada pelo banco. A resolução é limitada e
// explícita: acima do teto, a busca falha pedindo um termo mais específico,
// em vez de paginar sobre um conjunto parcial de IDs.
const ADMIN_SEARCH_RESOLUTION_LIMIT = 500;
const ADMIN_SEARCH_ID_CHUNK = 100;

function failSearchTooBroad() {
  fail(
    422,
    "admin_search_too_broad",
    "A busca encontrou registros demais para relacionar com segurança. " +
      "Refine o termo (por exemplo, um trecho maior do e-mail ou do nome da oficina).",
  );
}

function idSearchClauses(field, ids) {
  const clauses = [];
  // Cada query do Appwrite tem limite de tamanho; IDs vão em lotes.
  for (let offset = 0; offset < ids.length; offset += ADMIN_SEARCH_ID_CHUNK) {
    clauses.push(Query.equal(field, ids.slice(offset, offset + ADMIN_SEARCH_ID_CHUNK)));
  }
  return clauses;
}

async function officeIdsMatchingName(tables, term) {
  if (!term) return [];
  const page = await tables.listRows({
    databaseId: DATABASE_ID,
    tableId: TABLES.oficinas,
    queries: [
      Query.contains("nome", term),
      Query.limit(ADMIN_SEARCH_RESOLUTION_LIMIT + 1),
    ],
    total: false,
  });
  const rows = page.rows || [];
  if (rows.length > ADMIN_SEARCH_RESOLUTION_LIMIT) failSearchTooBroad();
  return rows.map((office) => office.$id).filter(Boolean);
}

// O e-mail exibido no admin vive no Auth, não nas tabelas. A busca do Auth
// traz candidatos e o filtro local garante que só casam e-mails (e, quando
// pedido, nomes de conta) que realmente contêm o termo, sem expor nenhum
// campo além dos que o admin já vê nas projeções.
async function authUserIdsMatching(users, term, { includeName = false } = {}) {
  if (!term || typeof users?.list !== "function") return [];
  const normalized = term.toLowerCase();
  const ids = [];
  const scanLimit = ADMIN_SEARCH_RESOLUTION_LIMIT * 2;
  for (let offset = 0; offset < scanLimit; offset += 100) {
    const list = await users.list({
      search: term,
      queries: [Query.limit(100), Query.offset(offset)],
      total: false,
    });
    const batch = list.users || [];
    for (const user of batch) {
      const email = String(user.email ?? "").toLowerCase();
      const name = includeName ? String(user.name ?? "").toLowerCase() : "";
      if (email.includes(normalized) || (name && name.includes(normalized))) {
        ids.push(user.$id);
      }
    }
    if (ids.length > ADMIN_SEARCH_RESOLUTION_LIMIT) failSearchTooBroad();
    if (batch.length < 100) return ids;
  }
  // Ainda havia candidatos além do teto de varredura: não paginar parcial.
  failSearchTooBroad();
}

function normalizeSearchTerm(term) {
  return String(term ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

async function listPage(tables, tableId, queries, params) {
  const offset = (params.pagina - 1) * params.porPagina;
  const page = await tables.listRows({
    databaseId: DATABASE_ID,
    tableId,
    // Um registro a mais revela se existe próxima página sem contar o total.
    queries: [...queries, Query.limit(params.porPagina + 1), Query.offset(offset)],
    total: false,
  });
  const rows = page.rows || [];
  return { rows: rows.slice(0, params.porPagina), temMais: rows.length > params.porPagina };
}

function pageMeta(params, retornados, temMais, extra = {}) {
  return {
    pagina: params.pagina,
    por_pagina: params.porPagina,
    retornados,
    tem_mais: temMais,
    busca: params.busca || null,
    ...extra,
  };
}

// Filtro opcional por oficina da lista de recursos exclusivos. Sem o
// parâmetro, a rota mantém o comportamento anterior; com ele, o filtro é
// aplicado no banco junto da paginação/busca (ou da lista legada filtrada).
function parseOfficeFilter(req) {
  const raw = getQueryParam(req, "oficina_id");
  if (raw === null) return null;
  const officeId = String(raw).trim();
  if (!/^[A-Za-z0-9_-]{1,36}$/.test(officeId)) {
    fail(
      422,
      "invalid_office_filter",
      "Informe oficina_id com 1 a 36 caracteres alfanuméricos, hífen ou sublinhado.",
    );
  }
  return officeId;
}

// Filtros validados de status/plano das listas de oficinas e solicitações.
// Sem os parâmetros, as rotas mantêm o comportamento legado; com eles, o
// filtro é aplicado no banco junto da paginação/busca (ou da lista legada
// filtrada), antes de paginar.
function parseEnumFilter(req, key, allowed, code, label) {
  const raw = getQueryParam(req, key);
  if (raw === null) return null;
  const value = String(raw).trim();
  if (!allowed.includes(value)) {
    fail(422, code, label + " inválido. Valores aceitos: " + allowed.join(", ") + ".");
  }
  return value;
}

const OFFICE_STATUS_FILTERS = ["ativas", "testes", "bloqueadas"];
const PLAN_FILTERS = ["basico", "completo"];
const REQUEST_STATUS_FILTERS = [
  "pendente", "em_analise", "aprovada",
  "em_desenvolvimento", "concluida", "recusada",
];

function parseOfficeFilters(req) {
  return {
    status: parseEnumFilter(
      req, "status", OFFICE_STATUS_FILTERS,
      "invalid_office_status_filter", "Filtro de status de oficinas",
    ),
    plano: parseEnumFilter(
      req, "plano", PLAN_FILTERS,
      "invalid_plan_filter", "Filtro de plano",
    ),
  };
}

function parseRequestFilters(req) {
  return {
    status: parseEnumFilter(
      req, "status", REQUEST_STATUS_FILTERS,
      "invalid_request_status_filter", "Filtro de status de solicitações",
    ),
  };
}

// Mesma semântica derivada da interface (calcularAssinatura): "ativas" é
// status ativo dentro do vencimento/tolerância de 5 dias (sem tolerância
// quando o cancelamento está agendado, e legado sem vencimento conta como
// ativa); "testes" é teste ainda vigente; "bloqueadas" é o complemento.
function officeStatusQueries(status) {
  if (!status) return [];
  const hoje = brazilToday();
  const limiteTolerancia = addIsoDays(hoje, -5);
  const semCancelamento = Query.or([
    Query.equal("cancelamento_agendado", false),
    Query.isNull("cancelamento_agendado"),
  ]);
  if (status === "ativas") {
    return [Query.and([
      Query.equal("status_assinatura", "ativo"),
      Query.or([
        Query.isNull("vencimento_assinatura"),
        Query.and([
          semCancelamento,
          Query.greaterThanEqual("vencimento_assinatura", limiteTolerancia),
        ]),
        Query.and([
          Query.equal("cancelamento_agendado", true),
          Query.greaterThanEqual("vencimento_assinatura", hoje),
        ]),
      ]),
    ])];
  }
  if (status === "testes") {
    return [Query.and([
      Query.equal("status_assinatura", "teste"),
      Query.greaterThanEqual("teste_ate", hoje),
    ])];
  }
  return [Query.or([
    Query.and([
      Query.equal("status_assinatura", "teste"),
      Query.or([
        Query.isNull("teste_ate"),
        Query.lessThan("teste_ate", hoje),
      ]),
    ]),
    Query.and([
      Query.equal("status_assinatura", "ativo"),
      Query.isNotNull("vencimento_assinatura"),
      Query.or([
        Query.and([
          semCancelamento,
          Query.lessThan("vencimento_assinatura", limiteTolerancia),
        ]),
        Query.and([
          Query.equal("cancelamento_agendado", true),
          Query.lessThan("vencimento_assinatura", hoje),
        ]),
      ]),
    ]),
    Query.or([
      Query.isNull("status_assinatura"),
      Query.and([
        Query.notEqual("status_assinatura", "teste"),
        Query.notEqual("status_assinatura", "ativo"),
      ]),
    ]),
  ])];
}

function officeFilterQueries(filters) {
  return [
    ...officeStatusQueries(filters?.status),
    ...(filters?.plano ? [Query.equal("plano", filters.plano)] : []),
  ];
}

function filterMeta(filters) {
  return {
    ...(filters?.status ? { status: filters.status } : {}),
    ...(filters?.plano ? { plano: filters.plano } : {}),
  };
}

async function officeNamesFor(tables, rows) {
  const ids = [...new Set(rows.map((row) => row.oficina_id).filter(Boolean))];
  if (!ids.length) return new Map();
  const page = await tables.listRows({
    databaseId: DATABASE_ID,
    tableId: TABLES.oficinas,
    queries: [Query.equal("$id", ids), Query.limit(ids.length)],
    total: false,
  });
  return new Map((page.rows || []).map((office) => [office.$id, office.nome]));
}

async function getRow(tables, tableId, rowId) {
  try {
    return await tables.getRow({ databaseId: DATABASE_ID, tableId, rowId });
  } catch (error) {
    if (Number(error?.code) === 404 || error?.type === "row_not_found") return null;
    throw error;
  }
}

async function findAuthUser(users, email) {
  const normalized = String(email ?? "").trim().toLowerCase();
  if (!normalized || !normalized.includes("@")) return null;
  const list = await users.list({ search: normalized, total: false });
  return (list.users || []).find((user) =>
    String(user.email ?? "").trim().toLowerCase() === normalized
  ) ?? null;
}

async function isAdminMember(adminTeams, userId, env) {
  const teamId = String(env.APPWRITE_ADMIN_TEAM_ID ?? "").trim();
  if (!teamId) return false;
  const result = await adminTeams.listMemberships({
    teamId,
    queries: [Query.equal("userId", userId), Query.limit(2)],
    total: false,
  });
  const membership = (result.memberships || []).find((item) =>
    item.userId === userId && item.teamId === teamId && item.confirm === true
  );
  return Boolean(
    membership &&
    Array.isArray(membership.roles) &&
    membership.roles.some((role) => role === "admin" || role === "owner"),
  );
}

async function requireAdmin(adminTeams, account, env) {
  const allowed = await isAdminMember(adminTeams, account.$id, env);
  if (!allowed) fail(403, "admin_required", "Acesso administrativo não autorizado.");
}

function auditReason(body, fallback) {
  const reason = String(body?.motivo ?? "").trim();
  if (reason.length > 500) {
    fail(422, "invalid_audit_reason", "O motivo deve ter no máximo 500 caracteres.");
  }
  return reason || fallback;
}

function auditOperation(account, officeId, action, reason, details) {
  return {
    action: "create",
    databaseId: DATABASE_ID,
    tableId: TABLES.auditoria,
    rowId: ID.unique(),
    data: {
      admin_id: account.$id,
      email: String(account.email ?? "").trim().toLowerCase(),
      oficina_id: officeId ?? null,
      acao: action,
      motivo: reason,
      detalhes: JSON.stringify(details ?? {}),
      criado_em: new Date().toISOString(),
    },
  };
}

async function runAdminTransaction(tables, operations) {
  const tx = await tables.createTransaction({ ttl: 60 });
  try {
    await tables.createOperations({ transactionId: tx.$id, operations });
    await tables.updateTransaction({ transactionId: tx.$id, commit: true });
  } catch (error) {
    try {
      const current = await tables.getTransaction({ transactionId: tx.$id });
      if (current?.status === "pending") {
        await tables.updateTransaction({ transactionId: tx.$id, rollback: true });
      }
    } catch {
      // Preserve the original failure.
    }
    throw error;
  }
}

async function updateWithAudit(tables, { tableId, rowId, data, account, officeId, action, reason, details }) {
  await runAdminTransaction(tables, [
    { action: "update", databaseId: DATABASE_ID, tableId, rowId, data },
    auditOperation(account, officeId, action, reason, details),
  ]);
}

function paymentProjection(payment, officeName) {
  return {
    id: payment.$id,
    oficina_id: payment.oficina_id,
    plano: payment.plano,
    valor: Number(payment.valor_centavos || 0) / 100,
    status: payment.status,
    criado_em: payment.criado_em ?? null,
    confirmado_em: payment.confirmado_em ?? null,
    novo_vencimento: payment.novo_vencimento ?? null,
    motivo_rejeicao: payment.motivo_rejeicao ?? null,
    provedor: payment.provedor ?? null,
    oficinas: { nome: officeName ?? null },
  };
}

function planProjection(plan) {
  return {
    id: plan.$id,
    plano: plan.plano,
    preco: Number(plan.preco_centavos || 0) / 100,
  };
}

function requestProjection(request, officeName) {
  return {
    id: request.$id,
    oficina_id: request.oficina_id,
    categoria: request.categoria,
    escopo: request.escopo,
    titulo: request.titulo,
    descricao: request.descricao,
    status: request.status,
    valor_estimado: request.valor_estimado_centavos == null
      ? null
      : Number(request.valor_estimado_centavos) / 100,
    resposta_admin: request.resposta_admin ?? null,
    criado_em: request.criado_em ?? null,
    atualizado_em: request.atualizado_em ?? null,
    oficinas: { nome: officeName ?? null },
  };
}

function featureProjection(flag, officeName) {
  return {
    id: flag.$id,
    oficina_id: flag.oficina_id,
    chave: flag.chave,
    nome: flag.nome,
    descricao: flag.descricao ?? null,
    habilitado: flag.habilitado === true,
    criado_em: flag.criado_em ?? null,
    atualizado_em: flag.atualizado_em ?? null,
    oficinas: { nome: officeName ?? null },
  };
}

async function getOfficeOwnerProfile(tables, office) {
  if (!office.owner_user_id) return null;
  return getRow(tables, TABLES.usuarios, office.owner_user_id);
}

async function listOffices(tables, users, params = null, filters = {}) {
  let offices;
  let profiles;
  let temMais = false;
  if (params) {
    const emailOwnerIds = await authUserIdsMatching(users, params.busca);
    const page = await listPage(tables, TABLES.oficinas, [
      Query.orderDesc("criado_em"),
      ...officeFilterQueries(filters),
      ...searchQueries(
        ["nome", "telefone"],
        params.busca,
        idSearchClauses("owner_user_id", emailOwnerIds),
      ),
    ], params);
    offices = page.rows;
    temMais = page.temMais;
    const ownerIds = [...new Set(offices.map((office) => office.owner_user_id).filter(Boolean))];
    profiles = ownerIds.length
      ? (await tables.listRows({
          databaseId: DATABASE_ID,
          tableId: TABLES.usuarios,
          queries: [Query.equal("$id", ownerIds), Query.limit(ownerIds.length)],
          total: false,
        })).rows || []
      : [];
  } else {
    [offices, profiles] = await Promise.all([
      listAll(tables, TABLES.oficinas, [
        Query.orderDesc("criado_em"),
        ...officeFilterQueries(filters),
      ]),
      listAll(tables, TABLES.usuarios),
    ]);
  }
  const owners = new Map(
    profiles.filter((profile) => profile.papel === "dono")
      .map((profile) => [profile.$id, profile]),
  );
  const result = [];
  for (const office of offices) {
    const ownerId = office.owner_user_id ?? "";
    const profile = owners.get(ownerId);
    let email = null;
    if (ownerId) {
      try {
        const user = await users.get({ userId: ownerId });
        email = user.email ?? null;
      } catch {
        email = null;
      }
    }
    result.push({
      id: office.$id,
      nome: office.nome,
      telefone: office.telefone ?? null,
      email,
      plano: office.plano ?? null,
      status_assinatura: office.status_assinatura,
      teste_ate: office.teste_ate ?? null,
      vencimento_assinatura: office.vencimento_assinatura ?? null,
      dia_ciclo: office.dia_ciclo ?? null,
      cancelamento_agendado: office.cancelamento_agendado === true,
      criado_em: office.criado_em,
      responsavel_id: profile?.$id ?? null,
    });
  }
  return {
    data: result,
    meta: params
      ? pageMeta(params, result.length, temMais, filterMeta(filters))
      : { ...listMeta(result), ...filterMeta(filters) },
  };
}

// Prévia somente leitura da régua de cobrança: oficinas elegíveis hoje, com
// texto sugerido e chave de antiduplicação. Não envia nada, não grava nada e
// não chama ensureBillingPlans (que poderia escrever); preço ausente vira null.
async function listBillingReminderPreviews(tables, users, env) {
  const [offices, plans] = await Promise.all([
    listAll(tables, TABLES.oficinas),
    listAll(tables, TABLES.planos),
  ]);
  const priceByPlan = new Map(plans.map((plan) => [plan.plano, plan.preco_centavos]));
  const today = todayInSaoPaulo();
  const previews = [];
  for (const office of offices) {
    const preview = buildBillingReminderPreview(office, {
      today,
      preco_centavos: priceByPlan.get(office.plano) ?? null,
    });
    if (!preview) continue;
    let email = null;
    if (office.owner_user_id) {
      try {
        const user = await users.get({ userId: office.owner_user_id });
        email = user.email ?? null;
      } catch {
        email = null;
      }
    }
    previews.push({ ...preview, email, telefone: office.telefone ?? null });
  }
  previews.sort((a, b) =>
    a.dias_para_referencia - b.dias_para_referencia ||
    a.oficina_nome.localeCompare(b.oficina_nome, "pt-BR"));
  return {
    data: previews,
    meta: {
      hoje: today,
      envio_habilitado: billingRemindersSendEnabled(env),
      disparo_permitido: false,
      oficinas_avaliadas: offices.length,
      elegiveis: previews.length,
      limite: ADMIN_LIST_LIMIT,
    },
  };
}

async function listAdminUsers(tables, users, params = null) {
  let profiles;
  let officeNames;
  let temMais = false;
  if (params) {
    const [authIds, officeIds] = params.busca
      ? await Promise.all([
          authUserIdsMatching(users, params.busca, { includeName: true }),
          officeIdsMatchingName(tables, params.busca),
        ])
      : [[], []];
    // A tela mostra "funcionario" para o papel gravado "mecanico".
    const roleClauses = params.busca &&
        "funcionario".includes(normalizeSearchTerm(params.busca))
      ? [Query.equal("papel", "mecanico")]
      : [];
    const page = await listPage(tables, TABLES.usuarios, [
      Query.orderDesc("criado_em"),
      ...searchQueries(
        ["nome", "usuario_login", "papel"],
        params.busca,
        [
          ...idSearchClauses("$id", authIds),
          ...idSearchClauses("oficina_id", officeIds),
          ...roleClauses,
        ],
      ),
    ], params);
    profiles = page.rows;
    temMais = page.temMais;
    officeNames = await officeNamesFor(tables, profiles);
  } else {
    const [allProfiles, offices] = await Promise.all([
      listAll(tables, TABLES.usuarios, [Query.orderDesc("criado_em")]),
      listAll(tables, TABLES.oficinas),
    ]);
    profiles = allProfiles;
    officeNames = new Map(offices.map((office) => [office.$id, office.nome]));
  }
  const result = [];
  for (let offset = 0; offset < profiles.length; offset += 20) {
    const batch = await Promise.all(profiles.slice(offset, offset + 20).map(async (profile) => {
      let auth = null;
      try { auth = await users.get({ userId: profile.$id }); } catch { /* perfil legado sem conta Auth */ }
      return {
        id: profile.$id,
        nome: profile.nome ?? auth?.name ?? "Usuário sem nome",
        email: auth?.email ?? null,
        papel: profile.papel === "mecanico" ? "funcionario" : profile.papel ?? "indefinido",
        oficina_id: profile.oficina_id ?? null,
        oficina_nome: officeNames.get(profile.oficina_id) ?? null,
        email_confirmado: auth?.emailVerification === true,
        criado_em: profile.criado_em ?? auth?.$createdAt ?? null,
        ultimo_acesso: auth?.accessedAt ?? null,
        conta_auth_encontrada: Boolean(auth),
      };
    }));
    result.push(...batch);
  }
  return {
    data: result,
    meta: params ? pageMeta(params, result.length, temMais) : listMeta(result),
  };
}

async function listAudit(tables, params = null) {
  let rows;
  let temMais = false;
  if (params) {
    const page = await listPage(tables, TABLES.auditoria, [
      Query.orderDesc("criado_em"),
      ...searchQueries(["acao", "email", "motivo"], params.busca),
    ], params);
    rows = page.rows;
    temMais = page.temMais;
  } else {
    const page = await tables.listRows({
      databaseId: DATABASE_ID,
      tableId: TABLES.auditoria,
      queries: [Query.orderDesc("criado_em"), Query.limit(200)],
      total: false,
    });
    rows = page.rows || [];
  }
  const data = rows.map((row) => ({
    id: row.$id,
    admin_id: row.admin_id ?? null,
    email: row.email ?? null,
    oficina_id: row.oficina_id ?? null,
    acao: row.acao ?? "ação administrativa",
    motivo: row.motivo ?? null,
    criado_em: row.criado_em ?? null,
    detalhes: (() => { try { return JSON.parse(row.detalhes || "{}"); } catch { return {}; } })(),
  }));
  return {
    data,
    meta: params
      ? pageMeta(params, data.length, temMais)
      : { limite: 200, retornados: data.length },
  };
}

async function listAlerts(tables, params = null) {
  let rows;
  let temMais = false;
  if (params) {
    // Contadores de 24h abaixo consideram apenas a página retornada.
    const page = await listPage(tables, TABLES.alertas, [
      Query.orderDesc("criado_em"),
      ...searchQueries(["email", "telefone", "motivo"], params.busca),
    ], params);
    rows = page.rows;
    temMais = page.temMais;
  } else {
    rows = await listAll(tables, TABLES.alertas, [Query.orderDesc("criado_em")]);
  }
  const since = Date.now() - 24 * 60 * 60 * 1000;
  const emailCounts = new Map();
  const phoneCounts = new Map();
  for (const row of rows) {
    if (Date.parse(row.criado_em || "") < since) continue;
    emailCounts.set(row.email, (emailCounts.get(row.email) || 0) + 1);
    phoneCounts.set(row.telefone, (phoneCounts.get(row.telefone) || 0) + 1);
  }
  const data = rows.map((row) => ({
    id: row.$id,
    email: row.email,
    telefone: row.telefone,
    motivo: row.motivo,
    criado_em: row.criado_em,
    revisado_em: row.revisado_em ?? null,
    tentativas_email_24h: emailCounts.get(row.email) || 0,
    tentativas_telefone_24h: phoneCounts.get(row.telefone) || 0,
  }));
  return {
    data,
    meta: params ? pageMeta(params, data.length, temMais) : listMeta(data),
  };
}

async function diagnose(tables, users, email) {
  const user = await findAuthUser(users, email);
  const profile = user ? await getRow(tables, TABLES.usuarios, user.$id) : null;
  const office = profile ? await getRow(tables, TABLES.oficinas, profile.oficina_id) : null;
  const phone = normalizePhone(user?.prefs?.telefone ?? office?.telefone ?? "");
  const canonical = canonicalEmail(email);
  const [usedEmail, usedPhone, offices, profiles, alerts, auditRows] = await Promise.all([
    tables.listRows({
      databaseId: DATABASE_ID,
      tableId: TABLES.testes_usados,
      queries: [Query.equal("identificador_hash", sha256("email:" + canonical)), Query.limit(1)],
      total: false,
    }),
    phone
      ? tables.listRows({
          databaseId: DATABASE_ID,
          tableId: TABLES.testes_usados,
          queries: [Query.equal("identificador_hash", sha256("tel:" + phone)), Query.limit(1)],
          total: false,
        })
      : Promise.resolve({ rows: [] }),
    listAll(tables, TABLES.oficinas),
    listAll(tables, TABLES.usuarios),
    listAll(tables, TABLES.alertas, [Query.equal("email", String(email).trim().toLowerCase())]),
    listAll(tables, TABLES.auditoria, [Query.equal("email", String(email).trim().toLowerCase())]),
  ]);
  const ownerIds = new Set(profiles.filter((item) => item.papel === "dono").map((item) => item.oficina_id));
  const orphanOffices = offices
    .filter((item) => !ownerIds.has(item.$id))
    .sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)))
    .map((item) => ({
      id: item.$id,
      nome: item.nome,
      telefone: item.telefone ?? null,
      plano: item.plano,
      status_assinatura: item.status_assinatura,
      criado_em: item.criado_em,
      telefone_compativel: Boolean(phone) && normalizePhone(item.telefone) === phone,
    }));
  return {
    email: String(email).trim().toLowerCase(),
    auth_existe: Boolean(user),
    auth_user_id: user?.$id ?? null,
    email_confirmado: user?.emailVerification === true,
    auth_criado_em: user?.$createdAt ?? null,
    ultimo_login: user?.accessedAt ?? null,
    telefone: phone || null,
    nome_metadata: user?.name ?? user?.prefs?.nome ?? null,
    perfil: profile && office ? {
      id: profile.$id,
      papel: profile.papel === "mecanico" ? "funcionario" : profile.papel,
      oficina_id: office.$id,
      oficina_nome: office.nome,
      oficina_telefone: office.telefone ?? null,
      oficina_status: office.status_assinatura,
    } : null,
    reserva_email_usada: (usedEmail.rows || []).length > 0,
    reserva_telefone_usada: (usedPhone.rows || []).length > 0,
    oficinas_sem_dono: orphanOffices,
    alertas: alerts.map((row) => ({
      motivo: row.motivo,
      criado_em: row.criado_em,
      revisado_em: row.revisado_em ?? null,
    })),
    auditoria: auditRows.map((row) => ({
      acao: row.acao,
      motivo: row.motivo,
      criado_em: row.criado_em,
      oficina_id: row.oficina_id ?? null,
      detalhes: (() => {
        try { return JSON.parse(row.detalhes || "{}"); } catch { return {}; }
      })(),
    })),
  };
}

async function reassignOwner(tables, adminTeams, users, adminId, body) {
  const email = required(body.email, "E-mail", 5, 320).toLowerCase();
  const officeId = required(body.oficina_id, "Oficina", 1, 36);
  const name = String(body.nome ?? "").trim();
  const reason = required(body.motivo, "Justificativa", 15, 500);
  const user = await findAuthUser(users, email);
  if (!user || user.emailVerification !== true) {
    fail(409, "verified_account_required", "Não existe conta Appwrite confirmada com esse e-mail.");
  }
  if (await getRow(tables, TABLES.usuarios, user.$id)) {
    fail(409, "account_already_linked", "Esta conta já possui vínculo com uma oficina.");
  }
  const office = await getRow(tables, TABLES.oficinas, officeId);
  if (!office) fail(404, "workshop_not_found", "Oficina não encontrada.");
  const profiles = await listAll(tables, TABLES.usuarios, [Query.equal("oficina_id", officeId)]);
  if (profiles.some((item) => item.papel === "dono")) {
    fail(409, "workshop_already_has_owner", "A oficina já possui responsável.");
  }
  const accountPhone = normalizePhone(user.prefs?.telefone ?? "");
  const officePhone = normalizePhone(office.telefone ?? "");
  if (!isValidBrazilPhone(accountPhone) || accountPhone !== officePhone) {
    fail(409, "phone_mismatch", "O telefone da conta não corresponde ao telefone da oficina. Não foi feito nenhum vínculo.");
  }
  const ownerName = name || String(user.name || user.prefs?.nome || email.split("@")[0]).slice(0, 160);
  const membership = await adminTeams.createMembership({
    teamId: office.team_id,
    roles: ["owner"],
    userId: user.$id,
    name: ownerName,
  });
  if (
    membership.userId !== user.$id ||
    membership.teamId !== office.team_id ||
    membership.confirm !== true ||
    !Array.isArray(membership.roles) ||
    !membership.roles.includes("owner")
  ) {
    await adminTeams.deleteMembership({ teamId: office.team_id, membershipId: membership.$id }).catch(() => null);
    fail(409, "membership_not_confirmed", "A associação de proprietário não foi confirmada.");
  }
  try {
    const now = new Date().toISOString();
    const operations = [
      {
        action: "create",
        databaseId: DATABASE_ID,
        tableId: TABLES.usuarios,
        rowId: user.$id,
        data: {
          oficina_id: officeId,
          nome: ownerName,
          papel: "dono",
          membership_id: membership.$id,
          usuario_login: null,
          precisa_trocar_senha: false,
          criado_em: now,
        },
      },
      {
        action: "update",
        databaseId: DATABASE_ID,
        tableId: TABLES.oficinas,
        rowId: officeId,
        data: { owner_user_id: user.$id },
      },
      {
        action: "create",
        databaseId: DATABASE_ID,
        tableId: TABLES.auditoria,
        rowId: ID.unique(),
        data: {
          admin_id: adminId,
          email,
          oficina_id: officeId,
          acao: "reassociar_dono",
          motivo: reason,
          detalhes: JSON.stringify({
            auth_user_id: user.$id,
            oficina_nome: office.nome,
            telefone: accountPhone,
          }),
          criado_em: now,
        },
      },
    ];
    const tx = await tables.createTransaction({ ttl: 60 });
    try {
      await tables.createOperations({ transactionId: tx.$id, operations });
      await tables.updateTransaction({ transactionId: tx.$id, commit: true });
    } catch (error) {
      const current = await tables.getTransaction({ transactionId: tx.$id }).catch(() => null);
      if (current?.status === "pending") {
        await tables.updateTransaction({ transactionId: tx.$id, rollback: true }).catch(() => null);
      }
      throw error;
    }
  } catch (error) {
    await adminTeams.deleteMembership({
      teamId: office.team_id,
      membershipId: membership.$id,
    }).catch(() => null);
    throw error;
  }
  return officeId;
}

async function releaseTrial(tables, users, adminId, body) {
  const email = required(body.email, "E-mail", 5, 320).toLowerCase();
  const releaseEmail = body.liberar_email === true;
  const releasePhone = body.liberar_telefone === true;
  const reason = required(body.motivo, "Justificativa", 15, 500);
  if (!releaseEmail && !releasePhone) {
    fail(422, "nothing_selected", "Selecione ao menos uma reserva para liberar.");
  }
  const user = await findAuthUser(users, email);
  const phone = normalizePhone(user?.prefs?.telefone ?? "");
  if (releasePhone && (!user || user.emailVerification !== true || !isValidBrazilPhone(phone))) {
    fail(409, "verified_phone_required", "Para liberar o telefone, localize primeiro a conta confirmada correspondente.");
  }
  if (user && await getRow(tables, TABLES.usuarios, user.$id)) {
    fail(409, "account_already_linked", "A conta já possui vínculo com uma oficina; não libere um novo teste.");
  }
  const offices = await listAll(tables, TABLES.oficinas);
  const profiles = await listAll(tables, TABLES.usuarios);
  const ownerIds = new Set(profiles.filter((profile) => profile.papel === "dono").map((profile) => profile.oficina_id));
  if (phone && offices.some((office) =>
    normalizePhone(office.telefone) === phone && !ownerIds.has(office.$id)
  )) {
    fail(409, "orphan_workshop_exists", "Existe uma oficina sem responsável com este telefone. Recupere o vínculo antes de liberar reservas.");
  }

  const operations = [];
  const now = new Date().toISOString();
  let emailRemoved = 0;
  let phoneRemoved = 0;
  if (releaseEmail) {
    const hash = sha256("email:" + canonicalEmail(email));
    const matches = await tables.listRows({
      databaseId: DATABASE_ID,
      tableId: TABLES.testes_usados,
      queries: [Query.equal("identificador_hash", hash), Query.limit(10)],
      total: false,
    });
    for (const row of matches.rows) operations.push({
      action: "delete",
      databaseId: DATABASE_ID,
      tableId: TABLES.testes_usados,
      rowId: row.$id,
    });
    emailRemoved = matches.rows.length;
  }
  if (releasePhone) {
    const hash = sha256("tel:" + phone);
    const matches = await tables.listRows({
      databaseId: DATABASE_ID,
      tableId: TABLES.testes_usados,
      queries: [Query.equal("identificador_hash", hash), Query.limit(10)],
      total: false,
    });
    for (const row of matches.rows) operations.push({
      action: "delete",
      databaseId: DATABASE_ID,
      tableId: TABLES.testes_usados,
      rowId: row.$id,
    });
    phoneRemoved = matches.rows.length;
  }
  if (emailRemoved + phoneRemoved === 0) {
    fail(404, "trial_reservation_not_found", "Nenhuma reserva encontrada para este e-mail ou telefone.");
  }
  operations.push({
    action: "create",
    databaseId: DATABASE_ID,
    tableId: TABLES.auditoria,
    rowId: ID.unique(),
    data: {
      admin_id: adminId,
      email,
      oficina_id: null,
      acao: "liberar_reserva_trial",
      motivo: reason,
      detalhes: JSON.stringify({
        email_liberado: emailRemoved > 0,
        telefone_liberado: phoneRemoved > 0,
        telefone: phone || null,
        auth_user_id: user?.$id ?? null,
      }),
      criado_em: now,
    },
  });
  const tx = await tables.createTransaction({ ttl: 60 });
  try {
    await tables.createOperations({ transactionId: tx.$id, operations });
    await tables.updateTransaction({ transactionId: tx.$id, commit: true });
  } catch (error) {
    const current = await tables.getTransaction({ transactionId: tx.$id }).catch(() => null);
    if (current?.status === "pending") {
      await tables.updateTransaction({ transactionId: tx.$id, rollback: true }).catch(() => null);
    }
    throw error;
  }
  return {
    email_liberado: emailRemoved > 0,
    telefone_liberado: phoneRemoved > 0,
  };
}

export function isKnownAdminPath(method, path) {
  const normalized = String(path ?? "/").split("?")[0].replace(/\/+$/, "") || "/";
  if (method === "GET" && [
    "/admin/access", "/admin/offices", "/admin/alerts", "/admin/payments",
    "/admin/users", "/admin/audit", "/admin/metrics", "/admin/billing-reminders/preview",
    "/admin/plans", "/admin/support/requests", "/admin/features",
  ].includes(normalized)) return true;
  if (method === "POST" && [
    "/admin/diagnostics", "/admin/reassign-owner", "/admin/release-trial",
    "/admin/billing-reminders/dispatch",
    "/admin/features",
  ].includes(normalized)) return true;
  if (method === "PATCH" && [
    /^\/admin\/offices\/[^/]+$/,
    /^\/admin\/alerts\/[^/]+\/review$/,
    /^\/admin\/plans\/[^/]+$/,
    /^\/admin\/support\/requests\/[^/]+$/,
    /^\/admin\/features\/[^/]+$/,
  ].some((pattern) => pattern.test(normalized))) return true;
  return false;
}

export async function handleAdminRoute({
  req,
  res,
  tables,
  account,
  userTeams,
  adminTeams,
  users,
  json,
  env = process.env,
}) {
  const method = String(req.method ?? "GET").toUpperCase();
  const path = String(req.path ?? "/").split("?")[0].replace(/\/+$/, "") || "/";
  if (path === "/admin/access" && method === "GET") {
    const isAdmin = await isAdminMember(adminTeams, account.$id, env);
    return json(res, req, { ok: true, isAdmin });
  }
  await requireAdmin(adminTeams, account, env);
  const body = readBody(req);

  if (method === "GET" && path === "/admin/offices") {
    const { data, meta } = await listOffices(
      tables, users, parseListParams(req), parseOfficeFilters(req),
    );
    return json(res, req, { ok: true, data, meta });
  }
  if (method === "GET" && path === "/admin/users") {
    const { data, meta } = await listAdminUsers(tables, users, parseListParams(req));
    return json(res, req, { ok: true, data, meta });
  }
  if (method === "GET" && path === "/admin/metrics") {
    const [offices, payments, plans] = await Promise.all([
      listAll(tables, TABLES.oficinas),
      listAll(tables, TABLES.pagamentos),
      listAll(tables, TABLES.planos),
    ]);
    const data = computeAdminMetrics({ offices, payments, plans });
    return json(res, req, { ok: true, data });
  }
  if (method === "GET" && path === "/admin/billing-reminders/preview") {
    const { data, meta } = await listBillingReminderPreviews(tables, users, env);
    return json(res, req, { ok: true, data, meta });
  }
  if (method === "POST" && path === "/admin/billing-reminders/dispatch") {
    // Fail-closed: nesta versão nenhum disparo é permitido (flag desligada
    // por padrão e, mesmo ligada, sem provedor/antiduplicação configurados).
    const guard = billingReminderDispatchGuard(env);
    fail(
      409,
      guard.motivo,
      guard.envio_habilitado
        ? "Envio de lembretes ainda não configurado: falta provedor e antiduplicação aprovados."
        : "Envio de lembretes desabilitado. A prévia é somente leitura.",
    );
  }
  if (method === "GET" && path === "/admin/audit") {
    const { data, meta } = await listAudit(tables, parseListParams(req));
    return json(res, req, { ok: true, data, meta });
  }
  if (method === "GET" && path === "/admin/alerts") {
    const { data, meta } = await listAlerts(tables, parseListParams(req));
    return json(res, req, { ok: true, data, meta });
  }
  if (method === "POST" && path === "/admin/diagnostics") {
    const email = required(body.email, "E-mail", 5, 320).toLowerCase();
    return json(res, req, { ok: true, data: await diagnose(tables, users, email) });
  }
  if (method === "POST" && path === "/admin/reassign-owner") {
    const officeId = await reassignOwner(tables, adminTeams, users, account.$id, body);
    return json(res, req, { ok: true, oficina_id: officeId });
  }
  if (method === "POST" && path === "/admin/release-trial") {
    const result = await releaseTrial(tables, users, account.$id, body);
    return json(res, req, { ok: true, ...result });
  }

  if (method === "GET" && path === "/admin/payments") {
    const params = parseListParams(req);
    let payments;
    let names;
    let temMais = false;
    if (params) {
      const officeIds = await officeIdsMatchingName(tables, params.busca);
      const page = await listPage(tables, TABLES.pagamentos, [
        Query.orderDesc("criado_em"),
        ...searchQueries(
          ["plano", "status", "provedor"],
          params.busca,
          idSearchClauses("oficina_id", officeIds),
        ),
      ], params);
      payments = page.rows;
      temMais = page.temMais;
      names = await officeNamesFor(tables, payments);
    } else {
      const [allPayments, offices] = await Promise.all([
        listAll(tables, TABLES.pagamentos, [Query.orderDesc("criado_em")]),
        listAll(tables, TABLES.oficinas),
      ]);
      payments = allPayments;
      names = new Map(offices.map((office) => [office.$id, office.nome]));
    }
    const data = payments.map((payment) =>
      paymentProjection(payment, names.get(payment.oficina_id)),
    );
    return json(res, req, {
      ok: true,
      data,
      meta: params ? pageMeta(params, data.length, temMais) : listMeta(data),
    });
  }
  if (method === "GET" && path === "/admin/plans") {
    await ensureBillingPlans(tables);
    const plans = await listAll(tables, TABLES.planos);
    const data = plans.map(planProjection);
    return json(res, req, { ok: true, data, meta: listMeta(data) });
  }
  const planMatch = path.match(/^\/admin\/plans\/([^/]+)$/);
  if (method === "PATCH" && planMatch) {
    const plan = decodeURIComponent(planMatch[1]);
    if (!["basico", "completo"].includes(plan)) {
      fail(422, "invalid_plan", "Plano inválido.");
    }
    const price = Number(body.preco);
    if (!Number.isFinite(price) || price <= 0 || price > 99999.99) {
      fail(422, "invalid_price", "Informe um preço maior que zero.");
    }
    const existing = await tables.listRows({
      databaseId: DATABASE_ID,
      tableId: TABLES.planos,
      queries: [Query.equal("plano", plan), Query.limit(1)],
      total: false,
    });
    if (!existing.rows[0]) fail(404, "plan_not_found", "Plano não encontrado.");
    const priceCents = Math.round(price * 100);
    await updateWithAudit(tables, {
      tableId: TABLES.planos,
      rowId: existing.rows[0].$id,
      data: {
        preco_centavos: priceCents,
        atualizado_em: new Date().toISOString(),
        atualizado_por: account.$id,
      },
      account,
      officeId: null,
      action: "alterar_preco_plano",
      reason: auditReason(body, "Preço de plano alterado no painel administrativo"),
      details: {
        plano: plan,
        antes: { preco_centavos: existing.rows[0].preco_centavos ?? null },
        depois: { preco_centavos: priceCents },
      },
    });
    return json(res, req, { ok: true });
  }
  if (method === "GET" && path === "/admin/support/requests") {
    const params = parseListParams(req);
    const filters = parseRequestFilters(req);
    const statusQueries = filters.status
      ? [Query.equal("status", filters.status)]
      : [];
    let requests;
    let names;
    let temMais = false;
    if (params) {
      const officeIds = await officeIdsMatchingName(tables, params.busca);
      const page = await listPage(tables, TABLES.solicitacoes, [
        Query.orderDesc("criado_em"),
        ...statusQueries,
        ...searchQueries(
          ["titulo", "descricao", "categoria", "escopo", "status", "resposta_admin"],
          params.busca,
          idSearchClauses("oficina_id", officeIds),
        ),
      ], params);
      requests = page.rows;
      temMais = page.temMais;
      names = await officeNamesFor(tables, requests);
    } else {
      const [allRequests, offices] = await Promise.all([
        listAll(tables, TABLES.solicitacoes, [
          Query.orderDesc("criado_em"),
          ...statusQueries,
        ]),
        listAll(tables, TABLES.oficinas),
      ]);
      requests = allRequests;
      names = new Map(offices.map((office) => [office.$id, office.nome]));
    }
    const data = requests.map((request) =>
      requestProjection(request, names.get(request.oficina_id)),
    );
    return json(res, req, {
      ok: true,
      data,
      meta: params
        ? pageMeta(params, data.length, temMais, filterMeta(filters))
        : { ...listMeta(data), ...filterMeta(filters) },
    });
  }
  const supportMatch = path.match(/^\/admin\/support\/requests\/([^/]+)$/);
  if (method === "PATCH" && supportMatch) {
    const id = decodeURIComponent(supportMatch[1]);
    const request = await getRow(tables, TABLES.solicitacoes, id);
    if (!request) fail(404, "request_not_found", "Solicitação não encontrada.");
    const status = String(body.status ?? request.status);
    const allowedStatuses = [
      "pendente", "em_analise", "aprovada",
      "em_desenvolvimento", "concluida", "recusada",
    ];
    if (!allowedStatuses.includes(status)) {
      fail(422, "invalid_request_status", "Status da solicitação inválido.");
    }
    let valueCents = request.valor_estimado_centavos ?? null;
    if (body.valor_estimado !== undefined) {
      if (body.valor_estimado === null || body.valor_estimado === "") {
        valueCents = null;
      } else {
        const value = Number(body.valor_estimado);
        if (!Number.isFinite(value) || value < 0 || value > 99999999.99) {
          fail(422, "invalid_estimated_value", "Valor estimado inválido.");
        }
        valueCents = Math.round(value * 100);
      }
    }
    const response = body.resposta_admin === undefined
      ? request.resposta_admin ?? null
      : String(body.resposta_admin ?? "").trim().slice(0, 4000) || null;
    await updateWithAudit(tables, {
      tableId: TABLES.solicitacoes,
      rowId: id,
      data: {
        status,
        valor_estimado_centavos: valueCents,
        resposta_admin: response,
        atualizado_em: new Date().toISOString(),
      },
      account,
      officeId: request.oficina_id,
      action: "atualizar_solicitacao",
      reason: auditReason(body, "Solicitação atualizada no painel administrativo"),
      details: {
        solicitacao_id: id,
        antes: {
          status: request.status,
          valor_estimado_centavos: request.valor_estimado_centavos ?? null,
          resposta_admin: request.resposta_admin ?? null,
        },
        depois: {
          status,
          valor_estimado_centavos: valueCents,
          resposta_admin: response,
        },
      },
    });
    return json(res, req, { ok: true });
  }
  if (method === "GET" && path === "/admin/features") {
    const params = parseListParams(req);
    const officeId = parseOfficeFilter(req);
    const officeQueries = officeId ? [Query.equal("oficina_id", officeId)] : [];
    let flags;
    let temMais = false;
    if (params) {
      const page = await listPage(tables, TABLES.funcionalidades, [
        ...officeQueries,
        ...searchQueries(["nome", "chave", "descricao"], params.busca),
        Query.orderAsc("nome"),
      ], params);
      flags = page.rows;
      temMais = page.temMais;
    } else {
      // Sem paginação, preserva a lista legada (agora filtrada quando
      // oficina_id é informado), ainda sob o teto explícito de listAll.
      flags = await listAll(tables, TABLES.funcionalidades, [
        ...officeQueries,
        Query.orderAsc("nome"),
      ]);
    }
    const names = await officeNamesFor(tables, flags);
    const data = flags.map((flag) => featureProjection(flag, names.get(flag.oficina_id)));
    return json(res, req, {
      ok: true,
      data,
      meta: params
        ? pageMeta(params, data.length, temMais, officeId ? { oficina_id: officeId } : {})
        : { ...listMeta(data), ...(officeId ? { oficina_id: officeId } : {}) },
    });
  }
  if (method === "POST" && path === "/admin/features") {
    const officeId = required(body.oficina_id, "Oficina", 1, 36);
    const office = await getRow(tables, TABLES.oficinas, officeId);
    if (!office) fail(404, "workshop_not_found", "Oficina não encontrada.");
    const key = required(body.chave, "Chave", 2, 60).toLowerCase();
    if (!/^[a-z][a-z0-9_]{1,59}$/.test(key)) {
      fail(422, "invalid_feature_key", "A chave deve conter somente minúsculas, números e sublinhado.");
    }
    const name = required(body.nome, "Nome", 2, 100);
    const existing = await tables.listRows({
      databaseId: DATABASE_ID,
      tableId: TABLES.funcionalidades,
      queries: [
        Query.equal("oficina_id", officeId),
        Query.equal("chave", key),
        Query.limit(1),
      ],
      total: false,
    });
    if (existing.rows.length) fail(409, "feature_exists", "Este recurso já está cadastrado nesta oficina.");
    const now = new Date().toISOString();
    const rowId = ID.unique();
    const row = {
      $id: rowId,
      oficina_id: officeId,
      chave: key,
      nome: name,
      descricao: String(body.descricao ?? "").trim().slice(0, 4000) || null,
      habilitado: false,
      criado_em: now,
      atualizado_em: now,
    };
    const { $id: _rowId, ...data } = row;
    await runAdminTransaction(tables, [
      {
        action: "create",
        databaseId: DATABASE_ID,
        tableId: TABLES.funcionalidades,
        rowId,
        data,
      },
      auditOperation(
        account,
        officeId,
        "criar_recurso_oficina",
        auditReason(body, "Recurso exclusivo criado desativado no painel administrativo"),
        {
          recurso_id: rowId,
          antes: null,
          depois: { chave: key, nome: name, habilitado: false },
        },
      ),
    ]);
    return json(res, req, { ok: true, data: featureProjection(row, office.nome) }, 201);
  }
  const featureMatch = path.match(/^\/admin\/features\/([^/]+)$/);
  if (method === "PATCH" && featureMatch) {
    const id = decodeURIComponent(featureMatch[1]);
    const feature = await getRow(tables, TABLES.funcionalidades, id);
    if (!feature) fail(404, "feature_not_found", "Recurso não encontrado.");
    if (body.habilitado === undefined) {
      fail(422, "feature_state_required", "Informe o estado do recurso.");
    }
    const enabled = Boolean(body.habilitado);
    await updateWithAudit(tables, {
      tableId: TABLES.funcionalidades,
      rowId: id,
      data: {
        habilitado: enabled,
        atualizado_em: new Date().toISOString(),
      },
      account,
      officeId: feature.oficina_id,
      action: "alterar_recurso_oficina",
      reason: auditReason(body, "Permissão de recurso alterada no painel administrativo"),
      details: {
        recurso_id: id,
        chave: feature.chave,
        antes: { habilitado: feature.habilitado === true },
        depois: { habilitado: enabled },
      },
    });
    return json(res, req, { ok: true });
  }

  const officeMatch = path.match(/^\/admin\/offices\/([^/]+)$/);
  if (method === "PATCH" && officeMatch) {
    const officeId = decodeURIComponent(officeMatch[1]);
    const office = await getRow(tables, TABLES.oficinas, officeId);
    if (!office) fail(404, "workshop_not_found", "Oficina não encontrada.");
    const plan = String(body.plano ?? "");
    const status = String(body.status ?? "");
    if (!["basico", "completo"].includes(plan) || !["teste", "ativo", "bloqueado"].includes(status)) {
      fail(422, "invalid_subscription_update", "Plano ou status de assinatura inválido.");
    }
    const data = { plano: plan, status_assinatura: status };
    if (status === "teste" && !office.teste_ate) {
      fail(422, "trial_date_missing", "Informe a data de fim do teste antes de liberar esse status.");
    }
    await updateWithAudit(tables, {
      tableId: TABLES.oficinas,
      rowId: officeId,
      data,
      account,
      officeId,
      action: "atualizar_assinatura_oficina",
      reason: auditReason(body, "Plano ou status da oficina alterado no painel administrativo"),
      details: {
        antes: {
          plano: office.plano ?? null,
          status_assinatura: office.status_assinatura ?? null,
        },
        depois: { plano: plan, status_assinatura: status },
      },
    });
    return json(res, req, { ok: true });
  }

  const alertMatch = path.match(/^\/admin\/alerts\/([^/]+)\/review$/);
  if (method === "PATCH" && alertMatch) {
    const alertId = decodeURIComponent(alertMatch[1]);
    const alert = await getRow(tables, TABLES.alertas, alertId);
    if (!alert) fail(404, "alert_not_found", "Alerta não encontrado.");
    if (!alert.revisado_em) {
      const reviewedAt = new Date().toISOString();
      await updateWithAudit(tables, {
        tableId: TABLES.alertas,
        rowId: alertId,
        data: {
          revisado_em: reviewedAt,
          revisado_por: account.$id,
        },
        account,
        officeId: null,
        action: "revisar_alerta_seguranca",
        reason: auditReason(body, "Alerta de segurança marcado como revisado"),
        details: {
          alerta_id: alertId,
          antes: { revisado_em: null, revisado_por: alert.revisado_por ?? null },
          depois: { revisado_em: reviewedAt, revisado_por: account.$id },
        },
      });
    }
    return json(res, req, { ok: true });
  }

  return null;
}
