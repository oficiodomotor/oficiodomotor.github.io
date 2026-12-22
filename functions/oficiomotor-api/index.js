import {
  Account,
  Client,
  ID,
  Query,
  TablesDB,
  Teams,
  Users,
} from "node-appwrite";

import {
  addIsoDays,
  brazilToday,
  generateInviteCode,
  isDisposableEmail,
  isSubscriptionWritable,
  isValidBrazilPhone,
  safePersonName,
  safeWorkshopName,
  trialIdentityHashes,
} from "./src/domain.js";
import {
  handleBusinessRoute,
  isKnownBusinessPath,
} from "./src/business.js";
import { handleOperationRoute, isKnownOperationPath } from "./src/operations.js";
import { handleSupportRoute, isKnownSupportPath } from "./src/support.js";
import { handleBillingRoute, isKnownBillingPath } from "./src/billing.js";
import { handleEmployeeRoute, isKnownEmployeePath } from "./src/employees.js";
import { handleAdminRoute, isKnownAdminPath } from "./src/admin.js";
import { handleFiscalRoute, isKnownFiscalPath } from "./src/fiscal.js";
import { handleNfeRoute, isKnownNfePath } from "./src/nfe.js";
import { handlePublicQuote } from "./src/public-quote.js";
import {
  TEMP_PASSWORD_EXPIRED_MESSAGE,
  tempPasswordState,
} from "./src/temp-password.js";

const TABLES = Object.freeze({
  oficinas: "6b15f7d10010177bc5f2",
  usuarios: "6b15fa920020e0a77f84",
  clientes: "6b15fb2d0000897b8d30",
  motos: "6b15fbac0027176b74be",
  ordens_servico: "6b15fc450003d4ba9d5c",
  os_itens: "6b15fd1f0031a6cb60b8",
  os_fotos: "6b15fd8a00294c5f3c58",
  servicos_catalogo: "6b15fdfe003607758217",
  pecas: "6b15fe470024021d7470",
  lembretes: "6b15fea9000ae9d49427",
  financeiro: "6b15ff060016d67aefed",
  testes_usados: "6b15ff720020cfff2008",
  alertas: "om_alertas_seguranca",
});

const DATABASE_ID = "6b15f77b001bcdeef805";
const MAX_BODY_BYTES = 2 * 1024 * 1024;

const allowedOrigins = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "https://oficiodomotor.pages.dev",
  "https://oficiodomotor.github.io",
]);

function responseHeaders(req) {
  const origin = req.headers?.origin;
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store, max-age=0",
    vary: "Origin",
    "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
    "access-control-allow-headers": "Content-Type, X-Appwrite-User-JWT",
    "access-control-max-age": "600",
  };

  if (origin && allowedOrigins.has(origin)) {
    headers["access-control-allow-origin"] = origin;
  }
  return headers;
}

function json(res, req, body, status = 200) {
  return res.json(body, status, responseHeaders(req));
}

function getPath(req) {
  const raw = String(req.path ?? "/").split("?")[0];
  const path = raw.replace(/\/+$/, "");
  return path || "/";
}

function getBody(req) {
  if (
    typeof req.bodyText === "string" &&
    Buffer.byteLength(req.bodyText, "utf8") > MAX_BODY_BYTES
  ) {
    throw Object.assign(new Error("Corpo da solicitação muito grande."), {
      status: 413,
      code: "body_too_large",
    });
  }
  if (
    req.bodyJson &&
    typeof req.bodyJson === "object" &&
    !Array.isArray(req.bodyJson)
  ) return req.bodyJson;
  if (typeof req.bodyText !== "string" || req.bodyText.length === 0) return {};
  try {
    return JSON.parse(req.bodyText);
  } catch {
    throw Object.assign(new Error("JSON inválido."), { status: 400 });
  }
}

function getFunctionTables(req) {
  const endpoint = process.env.APPWRITE_FUNCTION_API_ENDPOINT;
  const projectId = process.env.APPWRITE_FUNCTION_PROJECT_ID;
  const ephemeralKey = req.headers?.["x-appwrite-key"];
  if (!endpoint || !projectId || !ephemeralKey) {
    throw Object.assign(new Error("Serviço não configurado."), {
      status: 503,
      code: "backend_not_configured",
    });
  }
  const client = new Client()
    .setEndpoint(endpoint)
    .setProject(projectId)
    .setKey(ephemeralKey);
  return new TablesDB(client);
}

function getClients(req) {
  const endpoint = process.env.APPWRITE_FUNCTION_API_ENDPOINT;
  const projectId = process.env.APPWRITE_FUNCTION_PROJECT_ID;
  const jwt = req.headers?.["x-appwrite-user-jwt"];
  const ephemeralKey = req.headers?.["x-appwrite-key"];

  if (!endpoint || !projectId || !ephemeralKey) {
    throw Object.assign(new Error("Serviço não configurado."), {
      status: 503,
      code: "backend_not_configured",
    });
  }

  if (!jwt || typeof jwt !== "string" || jwt.length > 4096) {
    throw Object.assign(new Error("Autenticação obrigatória."), {
      status: 401,
      code: "authentication_required",
    });
  }

  const userClient = new Client()
    .setEndpoint(endpoint)
    .setProject(projectId)
    .setJWT(jwt);

  const adminClient = new Client()
    .setEndpoint(endpoint)
    .setProject(projectId)
    .setKey(ephemeralKey);

  return {
    account: new Account(userClient),
    userTeams: new Teams(userClient),
    adminTeams: new Teams(adminClient),
    users: new Users(adminClient),
    tables: new TablesDB(adminClient),
  };
}

function isNotFound(error) {
  return Number(error?.code) === 404 || error?.type === "row_not_found";
}

async function getRowOrNull(tables, tableId, rowId) {
  try {
    return await tables.getRow({
      databaseId: DATABASE_ID,
      tableId,
      rowId,
    });
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

async function findUsedHash(tables, hash) {
  const result = await tables.listRows({
    databaseId: DATABASE_ID,
    tableId: TABLES.testes_usados,
    queries: [Query.equal("identificador_hash", hash), Query.limit(1)],
    total: false,
  });
  return result.rows.length > 0;
}

async function loadVerifiedProfile(account, userTeams, tables) {
  if (account.emailVerification !== true) {
    throw Object.assign(new Error("Confirme seu e-mail antes de acessar a oficina."), {
      status: 403,
      code: "email_not_confirmed",
    });
  }
  const userRow = await getRowOrNull(tables, TABLES.usuarios, account.$id);
  if (!userRow) return null;

  const officeId = userRow.oficina_id;
  if (typeof officeId !== "string" || !officeId) {
    throw Object.assign(new Error("Vínculo da oficina inválido."), {
      status: 403,
      code: "workshop_link_invalid",
    });
  }

  const office = await getRowOrNull(tables, TABLES.oficinas, officeId);
  if (!office || !office.team_id || !userRow.membership_id) {
    throw Object.assign(new Error("Associação à oficina incompleta."), {
      status: 403,
      code: "membership_invalid",
    });
  }

  const membership = await userTeams.getMembership({
    teamId: office.team_id,
    membershipId: userRow.membership_id,
  });

  if (
    membership.userId !== account.$id ||
    membership.teamId !== office.team_id ||
    membership.confirm !== true
  ) {
    throw Object.assign(new Error("A associação à oficina não foi confirmada."), {
      status: 403,
      code: "membership_not_confirmed",
    });
  }

  const role = userRow.papel;
  if (role !== "dono" && role !== "mecanico") {
    throw Object.assign(new Error("Papel de usuário inválido."), {
      status: 403,
      code: "role_invalid",
    });
  }

  const teamRoles = Array.isArray(membership.roles) ? membership.roles : [];
  if (
    (role === "dono" && !teamRoles.includes("owner")) ||
    (role === "mecanico" && !teamRoles.includes("mecanico"))
  ) {
    throw Object.assign(new Error("Papel da equipe não corresponde ao cadastro."), {
      status: 403,
      code: "team_role_mismatch",
    });
  }

  if (role === "dono" && office.owner_user_id !== account.$id) {
    throw Object.assign(new Error("O proprietário da oficina não confere."), {
      status: 403,
      code: "workshop_owner_mismatch",
    });
  }

  const temporaria = tempPasswordState(userRow);
  const today = brazilToday();
  const canWrite = isSubscriptionWritable(
    office.status_assinatura,
    office.teste_ate,
    today,
  );

  return {
    teamId: office.team_id,
    user: {
      id: account.$id,
      nome: userRow.nome,
      email: account.email,
      papel: role,
      usuario_login: userRow.usuario_login ?? null,
      precisa_trocar_senha: userRow.precisa_trocar_senha === true,
      senha_temporaria_expira_em: temporaria.expira_em,
      senha_temporaria_expirada: temporaria.expirada,
    },
    oficina: {
      id: office.$id,
      nome: office.nome,
      telefone: office.telefone ?? null,
      endereco: office.endereco ?? null,
      msg_orcamento: office.msg_orcamento ?? null,
      msg_pronta: office.msg_pronta ?? null,
      msg_lembrete: office.msg_lembrete ?? null,
      plano: office.plano,
      status_assinatura: office.status_assinatura,
      teste_ate: office.teste_ate ?? null,
      vencimento_assinatura: office.vencimento_assinatura ?? null,
      dia_ciclo: office.dia_ciclo ?? null,
      cancelamento_agendado: office.cancelamento_agendado === true,
      tipo_atendimento: office.tipo_atendimento ?? "moto",
    },
    podeGravar: canWrite,
  };
}

async function getSession(req, res) {
  const clients = getClients(req);
  const account = await clients.account.get();
  const profile = await loadVerifiedProfile(
    account,
    clients.userTeams,
    clients.tables,
  );

  if (!profile) {
    return json(res, req, {
      ok: true,
      authenticated: true,
      needsOnboarding: true,
      profile: null,
    });
  }

  return json(res, req, {
    ok: true,
    authenticated: true,
    needsOnboarding: false,
    profile: {
      user: profile.user,
      oficina: profile.oficina,
      podeGravar: profile.podeGravar,
    },
  });
}

async function rollbackTransaction(tables, transactionId) {
  if (!transactionId) return true;
  try {
    await tables.updateTransaction({
      transactionId,
      rollback: true,
    });
    return true;
  } catch {
    return false;
  }
}

async function deleteCreatedTeam(userTeams, teamId) {
  if (!teamId) return;
  try {
    await userTeams.delete({ teamId });
  } catch {
    // Do not hide the original error.
  }
}

async function cleanupFailedOnboarding(tables, userTeams, teamId, transactionId) {
  if (!teamId) return;

  if (transactionId) {
    try {
      const transaction = await tables.getTransaction({ transactionId });
      if (transaction.status === "committed") {
        // The rows may already reference the Team. Keep it intact.
        return;
      }
      const rolledBack = await rollbackTransaction(tables, transactionId);
      if (!rolledBack) return;
    } catch {
      // If transaction state is unknown, preserve the Team to avoid orphaning
      // committed workshop rows after a network interruption.
      return;
    }
  }

  await deleteCreatedTeam(userTeams, teamId);
}

async function registerRepeatedTrial(req, res) {
  const clients = getClients(req);
  const account = await clients.account.get();
  if (account.emailVerification !== true) {
    return json(res, req, { ok: true, registered: false });
  }
  const existingUser = await getRowOrNull(clients.tables, TABLES.usuarios, account.$id);
  if (existingUser) {
    return json(res, req, { ok: true, registered: false });
  }
  const email = String(account.email ?? "").trim().toLowerCase();
  const phone = String(account.prefs?.telefone ?? "").replace(/\D/g, "");
  const normalizedPhone = phone.startsWith("55") && [12, 13].includes(phone.length)
    ? phone.slice(2)
    : phone;
  if (!email || !isValidBrazilPhone(normalizedPhone)) {
    return json(res, req, { ok: true, registered: false });
  }
  const hashes = trialIdentityHashes(email, normalizedPhone);
  const [emailUsed, phoneUsed] = await Promise.all([
    findUsedHash(clients.tables, hashes.emailHash),
    findUsedHash(clients.tables, hashes.phoneHash),
  ]);
  if (!emailUsed && !phoneUsed) {
    return json(res, req, { ok: true, registered: false });
  }
  const recent = await clients.tables.listRows({
    databaseId: DATABASE_ID,
    tableId: TABLES.alertas,
    queries: [
      Query.equal("auth_user_id", account.$id),
      Query.orderDesc("criado_em"),
      Query.limit(10),
    ],
    total: false,
  });
  const cutoff = Date.now() - 15 * 60 * 1000;
  if (recent.rows.some((row) => Date.parse(row.criado_em || "") > cutoff)) {
    return json(res, req, { ok: true, registered: false, duplicate: true });
  }
  const motive = emailUsed && phoneUsed
    ? "email_e_telefone_reutilizados"
    : emailUsed
      ? "email_reutilizado"
      : "telefone_reutilizado";
  await clients.tables.createRow({
    databaseId: DATABASE_ID,
    tableId: TABLES.alertas,
    rowId: ID.unique(),
    data: {
      auth_user_id: account.$id,
      email,
      telefone: normalizedPhone,
      motivo: motive,
      criado_em: new Date().toISOString(),
      revisado_em: null,
      revisado_por: null,
    },
  });
  return json(res, req, { ok: true, registered: true });
}

async function createWorkshop(req, res) {
  const clients = getClients(req);
  const account = await clients.account.get();
  const body = getBody(req);

  const workshopName = safeWorkshopName(body.oficinaNome);
  const personName = safePersonName(body.nome);
  const phone = String(body.telefone ?? "").replace(/\D/g, "");

  if (!isValidBrazilPhone(phone)) {
    return json(res, req, {
      ok: false,
      error: "invalid_phone",
      message: "Informe um telefone celular com DDD.",
    }, 422);
  }

  const email = String(account.email ?? "").trim().toLowerCase();
  if (!email || isDisposableEmail(email)) {
    return json(res, req, {
      ok: false,
      error: "email_not_allowed",
      message: "Use um e-mail pessoal válido para criar a oficina.",
    }, 422);
  }
  if (account.emailVerification !== true) {
    return json(res, req, {
      ok: false,
      error: "email_not_confirmed",
      message: "Confirme seu e-mail antes de iniciar o teste grátis.",
    }, 403);
  }

  const existingUser = await getRowOrNull(
    clients.tables,
    TABLES.usuarios,
    account.$id,
  );

  if (existingUser) {
    const profile = await loadVerifiedProfile(
      account,
      clients.userTeams,
      clients.tables,
    );
    if (profile) {
      return json(res, req, {
        ok: true,
        created: false,
        needsOnboarding: false,
        profile,
      });
    }
    return json(res, req, {
      ok: false,
      error: "account_already_linked",
      message: "Esta conta já possui vínculo com uma oficina.",
    }, 409);
  }

  const hashes = trialIdentityHashes(email, phone);
  const [emailUsed, phoneUsed] = await Promise.all([
    findUsedHash(clients.tables, hashes.emailHash),
    findUsedHash(clients.tables, hashes.phoneHash),
  ]);
  const trialUsed = emailUsed || phoneUsed;
  if (trialUsed) {
    return json(res, req, {
      ok: false,
      error: "trial_already_used",
      message: "Este e-mail ou telefone já utilizou o teste grátis. Fale com a equipe para contratar um plano.",
    }, 409);
  }

  const plan = String(body.plano ?? "basico");
  const atendimento = String(body.tipoAtendimento ?? "moto");
  if (!["basico", "completo"].includes(plan)) {
    return json(res, req, { ok: false, error: "invalid_plan", message: "Selecione um plano válido." }, 422);
  }
  if (!["moto", "carro", "ambos"].includes(atendimento)) {
    return json(res, req, { ok: false, error: "invalid_service_type", message: "Escolha motos, carros ou ambos." }, 422);
  }

  let team;
  let transactionId;

  try {
    team = await clients.userTeams.create({
      teamId: ID.unique(),
      name: workshopName,
    });

    const membershipList = await clients.userTeams.listMemberships({
      teamId: team.$id,
      queries: [
        Query.equal("userId", account.$id),
        Query.limit(10),
      ],
      total: false,
    });

    const ownerMembership = membershipList.memberships.find(
      (membership) =>
        membership.userId === account.$id &&
        Array.isArray(membership.roles) &&
        membership.roles.includes("owner"),
    );

    if (!ownerMembership) {
      throw new Error("A associação de proprietário da equipe não foi criada.");
    }

    const today = brazilToday();
    const officeId = ID.unique();
    const officeData = {
      nome: workshopName,
      telefone: phone,
      plano: plan,
      status_assinatura: "teste",
      teste_ate: addIsoDays(today, 13),
      tipo_atendimento: atendimento,
      criado_em: new Date().toISOString(),
      codigo_convite: generateInviteCode(),
      team_id: team.$id,
      owner_user_id: account.$id,
      proximo_numero_os: 1,
    };

    const operations = [
      {
        action: "create",
        databaseId: DATABASE_ID,
        tableId: TABLES.oficinas,
        rowId: officeId,
        data: officeData,
      },
      {
        action: "create",
        databaseId: DATABASE_ID,
        tableId: TABLES.usuarios,
        rowId: account.$id,
        data: {
          oficina_id: officeId,
          nome: personName,
          papel: "dono",
          membership_id: ownerMembership.$id,
          usuario_login: null,
          precisa_trocar_senha: false,
          criado_em: new Date().toISOString(),
        },
      },
    ];

    if (!emailUsed) {
      operations.push({
        action: "create",
        databaseId: DATABASE_ID,
        tableId: TABLES.testes_usados,
        rowId: ID.unique(),
        data: {
          identificador_hash: hashes.emailHash,
          criado_em: new Date().toISOString(),
        },
      });
    }

    if (!phoneUsed) {
      operations.push({
        action: "create",
        databaseId: DATABASE_ID,
        tableId: TABLES.testes_usados,
        rowId: ID.unique(),
        data: {
          identificador_hash: hashes.phoneHash,
          criado_em: new Date().toISOString(),
        },
      });
    }

    const transaction = await clients.tables.createTransaction({ ttl: 60 });
    transactionId = transaction.$id;

    await clients.tables.createOperations({
      transactionId,
      operations,
    });

    await clients.tables.updateTransaction({
      transactionId,
      commit: true,
    });
    transactionId = null;

    const office = {
      id: officeId,
      nome: workshopName,
      telefone: phone,
      plano: plan,
      status_assinatura: "teste",
      teste_ate: officeData.teste_ate,
      codigo_convite: officeData.codigo_convite,
      tipo_atendimento: atendimento,
    };

    return json(res, req, {
      ok: true,
      created: true,
      trialUsed,
      profile: {
        user: {
          id: account.$id,
          nome: personName,
          email,
          papel: "dono",
          usuario_login: null,
          precisa_trocar_senha: false,
        },
        oficina: office,
        podeGravar: !trialUsed,
      },
    }, 201);
  } catch (cause) {
    await cleanupFailedOnboarding(
      clients.tables,
      clients.userTeams,
      team?.$id,
      transactionId,
    );

    if (cause?.code === 409 || cause?.type === "row_already_exists") {
      return json(res, req, {
        ok: false,
        error: "duplicate_trial_identity",
        message: "Este e-mail ou telefone já utilizou o período de teste.",
      }, 409);
    }

    throw cause;
  }
}



async function joinWorkshop(req, res) {
  const clients = getClients(req);
  const account = await clients.account.get();
  const body = getBody(req);
  const inviteCode = String(body.inviteCode ?? "")
    .trim()
    .toLowerCase();

  if (!/^[a-z0-9]{10}$/.test(inviteCode)) {
    return json(res, req, {
      ok: false,
      error: "invalid_invite",
      message: "Código de convite inválido.",
    }, 404);
  }

  const personName = safePersonName(body.nome);
  const existingUser = await getRowOrNull(
    clients.tables,
    TABLES.usuarios,
    account.$id,
  );

  if (existingUser) {
    return json(res, req, {
      ok: false,
      error: "account_already_linked",
      message: "Esta conta já está vinculada a uma oficina.",
    }, 409);
  }

  const matches = await clients.tables.listRows({
    databaseId: DATABASE_ID,
    tableId: TABLES.oficinas,
    queries: [
      Query.equal("codigo_convite", inviteCode),
      Query.limit(2),
    ],
    total: false,
  });

  if (matches.rows.length !== 1) {
    return json(res, req, {
      ok: false,
      error: "invalid_invite",
      message: "Código de convite inválido.",
    }, 404);
  }

  const office = matches.rows[0];
  if (
    !office.team_id ||
    !isSubscriptionWritable(
      office.status_assinatura,
      office.teste_ate,
      brazilToday(),
    )
  ) {
    return json(res, req, {
      ok: false,
      error: "workshop_not_accepting_members",
      message: "Esta oficina não está aceitando novos acessos no momento.",
    }, 423);
  }

  let membership;
  try {
    membership = await clients.adminTeams.createMembership({
      teamId: office.team_id,
      roles: ["mecanico"],
      userId: account.$id,
      name: personName,
    });

    if (
      membership.userId !== account.$id ||
      membership.teamId !== office.team_id ||
      membership.confirm !== true ||
      !Array.isArray(membership.roles) ||
      !membership.roles.includes("mecanico")
    ) {
      throw Object.assign(
        new Error("A associação do mecânico não foi confirmada."),
        { status: 409, code: "membership_not_confirmed" },
      );
    }

    await clients.tables.createRow({
      databaseId: DATABASE_ID,
      tableId: TABLES.usuarios,
      rowId: account.$id,
      data: {
        oficina_id: office.$id,
        nome: personName,
        papel: "mecanico",
        membership_id: membership.$id,
        criado_em: new Date().toISOString(),
      },
    });

    return json(res, req, {
      ok: true,
      joined: true,
      profile: {
        user: {
          id: account.$id,
          nome: personName,
          email: account.email,
          papel: "mecanico",
        },
        oficina: {
          id: office.$id,
          nome: office.nome,
          telefone: office.telefone ?? null,
          endereco: office.endereco ?? null,
              msg_orcamento: office.msg_orcamento ?? null,
          msg_pronta: office.msg_pronta ?? null,
          msg_lembrete: office.msg_lembrete ?? null,
          plano: office.plano,
          status_assinatura: office.status_assinatura,
          teste_ate: office.teste_ate ?? null,
        },
        podeGravar: true,
      },
    }, 201);
  } catch (cause) {
    if (membership?.$id) {
      try {
        await clients.adminTeams.deleteMembership({
          teamId: office.team_id,
          membershipId: membership.$id,
        });
      } catch {
        // Preserve the original failure; stale memberships are rejected by
        // the session check because no matching usuarios row exists.
      }
    }
    throw cause;
  }
}

async function rotateInvite(req, res) {
  const clients = getClients(req);
  const account = await clients.account.get();
  const profile = await loadVerifiedProfile(
    account,
    clients.userTeams,
    clients.tables,
  );

  if (!profile) {
    return json(res, req, {
      ok: false,
      error: "workshop_profile_missing",
      message: "Sua conta ainda não está vinculada a uma oficina.",
    }, 409);
  }

  if (profile.user.papel !== "dono") {
    return json(res, req, {
      ok: false,
      error: "owner_required",
      message: "Somente o dono pode renovar o código de convite.",
    }, 403);
  }

  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    const inviteCode = generateInviteCode();
    try {
      await clients.tables.updateRow({
        databaseId: DATABASE_ID,
        tableId: TABLES.oficinas,
        rowId: profile.oficina.id,
        data: { codigo_convite: inviteCode },
      });

      return json(res, req, {
        ok: true,
        codigo_convite: inviteCode,
      });
    } catch (cause) {
      lastError = cause;
      if (Number(cause?.code) !== 409) throw cause;
    }
  }

  throw lastError ?? new Error("Não foi possível gerar um novo convite.");
}

export default async function ({ req, res, log, error }) {
  const path = getPath(req);
  const method = String(req.method ?? "GET").toUpperCase();

  if (method === "OPTIONS") {
    return res.text("", 204, responseHeaders(req));
  }

  if (method === "GET" && path === "/health") {
    return json(res, req, {
      ok: true,
      service: "oficiomotor-api",
      status: "ready",
    });
  }

  try {
    if (path === "/quote" || path.startsWith("/quote/")) {
      return await handlePublicQuote({
        req,
        res,
        tables: getFunctionTables(req),
        json,
      });
    }

    if (method === "GET" && path === "/session") {
      return await getSession(req, res);
    }

    if (method === "POST" && path === "/onboarding/trial-repeated") {
      return await registerRepeatedTrial(req, res);
    }

    if (method === "POST" && path === "/onboarding/workshop") {
      return await createWorkshop(req, res);
    }

    if (method === "POST" && path === "/workshop/join") {
      return await joinWorkshop(req, res);
    }

    if (method === "POST" && path === "/workshop/invite/rotate") {
      return await rotateInvite(req, res);
    }

    if (!isKnownBusinessPath(method, path) && !isKnownOperationPath(method, path) && !isKnownSupportPath(method, path) && !isKnownBillingPath(method, path) && !isKnownEmployeePath(method, path) && !isKnownAdminPath(method, path) && !isKnownFiscalPath(method, path) && !isKnownNfePath(method, path)) {
      return json(res, req, {
        ok: false,
        error: "not_found",
        message: "Rota não encontrada.",
      }, 404);
    }

    const clients = getClients(req);
    const account = await clients.account.get();
    if (isKnownAdminPath(method, path)) {
      return await handleAdminRoute({
        req,
        res,
        tables: clients.tables,
        account,
        userTeams: clients.userTeams,
        adminTeams: clients.adminTeams,
        users: clients.users,
        json,
      });
    }
    const profile = await loadVerifiedProfile(
      account,
      clients.userTeams,
      clients.tables,
    );
    if (!profile) {
      return json(res, req, {
        ok: false,
        error: "onboarding_required",
        message: "Sua conta ainda não está vinculada a uma oficina.",
      }, 409);
    }
    if (
      profile.user.papel === "mecanico" &&
      profile.user.senha_temporaria_expirada === true
    ) {
      return json(res, req, {
        ok: false,
        error: "temporary_password_expired",
        message: TEMP_PASSWORD_EXPIRED_MESSAGE,
      }, 423);
    }
    if (
      profile.user.papel === "mecanico" &&
      profile.user.precisa_trocar_senha === true &&
      !(method === "POST" && path === "/workshop/employee/password")
    ) {
      return json(res, req, {
        ok: false,
        error: "password_change_required",
        message: "Antes de acessar a oficina, crie sua senha pessoal.",
      }, 423);
    }

    if (isKnownOperationPath(method, path)) {
      return await handleOperationRoute({ req, res, tables: clients.tables, profile, json });
    }
    if (isKnownSupportPath(method, path)) {
      return await handleSupportRoute({ req, res, tables: clients.tables, profile, json });
    }
    if (isKnownBillingPath(method, path)) {
      return await handleBillingRoute({ req, res, tables: clients.tables, profile, json });
    }
    if (isKnownEmployeePath(method, path)) {
      return await handleEmployeeRoute({ req, res, tables: clients.tables, profile, users: clients.users, adminTeams: clients.adminTeams, json });
    }

    if (isKnownFiscalPath(method, path)) {
      return await handleFiscalRoute({ req, res, tables: clients.tables, profile, json });
    }

    if (isKnownNfePath(method, path)) {
      return await handleNfeRoute({ req, res, tables: clients.tables, profile, json });
    }

    const businessResult = await handleBusinessRoute({
      req,
      res,
      tables: clients.tables,
      profile,
      json,
    });
    if (businessResult !== null) return businessResult;

    return json(res, req, {
      ok: false,
      error: "not_found",
      message: "Rota não encontrada.",
    }, 404);
  } catch (cause) {
    const status =
      Number.isInteger(cause?.status) ? cause.status :
      Number(cause?.code) === 401 ? 401 :
      Number(cause?.code) === 403 ? 403 :
      Number(cause?.code) === 404 ? 403 :
      cause instanceof TypeError ? 422 :
      500;

    if (status >= 500) {
      error(
        "Backend request failed: " +
        (typeof cause?.type === "string" ? cause.type : "internal_error"),
      );
    } else {
      log("Backend request rejected: " + (cause?.code || "invalid_request"));
    }

    return json(res, req, {
      ok: false,
      error: status >= 500 ? "internal_error" : (cause?.code || "request_rejected"),
      message: status >= 500
        ? "Não foi possível concluir a solicitação."
        : cause.message,
    }, status);
  }
}
