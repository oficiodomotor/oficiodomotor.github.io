import { randomBytes } from "node:crypto";
import { ID, Query } from "node-appwrite";
import {
  TEMP_PASSWORD_EXPIRED_MESSAGE,
  isMissingIssuedAtAttribute,
  tempPasswordExpiresAt,
  tempPasswordState,
} from "./temp-password.js";

const DATABASE_ID = "6b15f77b001bcdeef805";
const TABLES = Object.freeze({
  usuarios: "6b15fa920020e0a77f84",
});

function fail(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}

function readBody(req) {
  if (req.bodyJson && typeof req.bodyJson === "object" && !Array.isArray(req.bodyJson)) {
    return req.bodyJson;
  }
  if (!req.bodyText) return {};
  try {
    const body = JSON.parse(req.bodyText);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    fail(400, "invalid_json", "JSON inválido.");
  }
}

function normalizeUsername(value) {
  return String(value ?? "").trim().toLowerCase();
}

function validateUsername(value) {
  return /^[a-z0-9][a-z0-9._-]{1,22}[a-z0-9]$/.test(value);
}

function loginEmail(username) {
  return username + "@login-funcionario.oficiodomotor.invalid";
}

function temporaryPassword() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const limit = 256 - (256 % alphabet.length);
  let result = "";
  while (result.length < 12) {
    for (const byte of randomBytes(24)) {
      if (byte >= limit) continue;
      result += alphabet[byte % alphabet.length];
      if (result.length === 12) break;
    }
  }
  return result;
}

function ownerCheck(profile) {
  if (profile.user.papel !== "dono") {
    fail(403, "owner_required", "Somente o dono da oficina pode gerenciar funcionários.");
  }
}

function writableCheck(profile) {
  if (!profile.podeGravar) {
    fail(423, "subscription_read_only", "A assinatura está bloqueada. Não é possível alterar acessos.");
  }
}

async function listEmployees(tables, username) {
  const result = await tables.listRows({
    databaseId: DATABASE_ID,
    tableId: TABLES.usuarios,
    queries: [
      Query.equal("usuario_login", username),
      Query.limit(2),
    ],
    total: false,
  });
  return result.rows;
}

async function getEmployee(tables, officeId, employeeId) {
  let employee;
  try {
    employee = await tables.getRow({
      databaseId: DATABASE_ID,
      tableId: TABLES.usuarios,
      rowId: employeeId,
    });
  } catch (error) {
    if (Number(error?.code) === 404 || error?.type === "row_not_found") {
      fail(404, "employee_not_found", "Funcionário não encontrado nesta oficina.");
    }
    throw error;
  }
  if (
    employee.oficina_id !== officeId ||
    !["funcionario", "mecanico"].includes(employee.papel)
  ) {
    fail(404, "employee_not_found", "Funcionário não encontrado nesta oficina.");
  }
  return employee;
}

async function deleteMembershipQuietly(adminTeams, teamId, membershipId) {
  if (!membershipId) return;
  try {
    await adminTeams.deleteMembership({ teamId, membershipId });
  } catch {
    // Preserve the original failure.
  }
}

// Grava a linha incluindo `senha_temporaria_emitida_em`. Se a coluna ainda
// não existir no Appwrite, repete a escrita sem o campo e retorna false:
// a operação continua funcionando e só a expiração fica sem registro até a
// coluna ser criada. Retorna true quando a emissão foi registrada.
async function writeRowWithIssuedAt(write, data) {
  try {
    await write(data);
    return true;
  } catch (error) {
    if (!isMissingIssuedAtAttribute(error)) throw error;
    const { senha_temporaria_emitida_em, ...rest } = data;
    await write(rest);
    return false;
  }
}

export function isKnownEmployeePath(method, path) {
  const normalized = String(path ?? "/").split("?")[0].replace(/\/+$/, "") || "/";
  if (method === "GET" && normalized === "/workshop/employees") return true;
  if (method === "POST" && normalized === "/workshop/employees") return true;
  if (method === "POST" && normalized === "/workshop/employee/password") return true;
  const match = normalized.match(/^\/workshop\/employees\/([^/]+)\/credentials$/);
  return Boolean(match && method === "POST");
}

export async function handleEmployeeRoute({
  req,
  res,
  tables,
  profile,
  users,
  adminTeams,
  json,
}) {
  const method = String(req.method ?? "GET").toUpperCase();
  const path = String(req.path ?? "/").split("?")[0].replace(/\/+$/, "") || "/";
  const body = readBody(req);
  const officeId = profile.oficina.id;

  if (method === "GET" && path === "/workshop/employees") {
    ownerCheck(profile);
    const result = await tables.listRows({
      databaseId: DATABASE_ID,
      tableId: TABLES.usuarios,
      queries: [
        Query.equal("oficina_id", officeId),
        Query.equal("papel", ["funcionario", "mecanico"]),
        Query.orderAsc("criado_em"),
        Query.limit(100),
      ],
      total: false,
    });
    return json(res, req, {
      ok: true,
      data: result.rows.map((member) => {
        const temporaria = tempPasswordState(member);
        return {
          id: member.$id,
          nome: member.nome,
          papel: "funcionario",
          usuario_login: member.usuario_login ?? null,
          precisa_trocar_senha: member.precisa_trocar_senha === true,
          senha_temporaria_expira_em: temporaria.expira_em,
          senha_temporaria_expirada: temporaria.expirada,
          criado_em: member.criado_em,
        };
      }),
    });
  }

  if (method === "POST" && path === "/workshop/employees") {
    ownerCheck(profile);
    writableCheck(profile);
    const nome = String(body.nome ?? "").trim();
    const username = normalizeUsername(body.usuario_login);
    if (nome.length < 2 || nome.length > 100) {
      fail(422, "invalid_employee_name", "Informe um nome de funcionário entre 2 e 100 caracteres.");
    }
    if (!validateUsername(username)) {
      fail(422, "invalid_username", "O usuário deve ter de 3 a 24 caracteres: letras sem acento, números, ponto, hífen ou sublinhado. Não pode começar ou terminar com pontuação.");
    }
    const duplicate = await listEmployees(tables, username);
    if (duplicate.length) {
      fail(409, "duplicate_username", "Este nome de usuário já está sendo usado. Escolha outro.");
    }

    const userId = ID.unique();
    const password = temporaryPassword();
    let createdUser = false;
    let membershipId = null;
    try {
      await users.create({
        userId,
        email: loginEmail(username),
        password,
        name: nome,
      });
      createdUser = true;
      await users.updateEmailVerification({
        userId,
        emailVerification: true,
      });
      const membership = await adminTeams.createMembership({
        teamId: profile.teamId,
        roles: ["mecanico"],
        userId,
        name: nome,
      });
      membershipId = membership.$id;
      if (
        membership.userId !== userId ||
        membership.teamId !== profile.teamId ||
        membership.confirm !== true ||
        !Array.isArray(membership.roles) ||
        !membership.roles.includes("mecanico")
      ) {
        fail(409, "membership_not_confirmed", "A associação do funcionário não foi confirmada.");
      }
      const issuedAt = new Date().toISOString();
      const recorded = await writeRowWithIssuedAt(
        (data) => tables.createRow({
          databaseId: DATABASE_ID,
          tableId: TABLES.usuarios,
          rowId: userId,
          data,
        }),
        {
          oficina_id: officeId,
          nome,
          papel: "mecanico",
          usuario_login: username,
          precisa_trocar_senha: true,
          senha_temporaria_emitida_em: issuedAt,
          membership_id: membershipId,
          criado_em: issuedAt,
        },
      );
      return json(res, req, {
        ok: true,
        funcionario_id: userId,
        nome,
        usuario_login: username,
        codigo_temporario: password,
        senha_temporaria_expira_em: recorded ? tempPasswordExpiresAt(issuedAt) : null,
      }, 201);
    } catch (error) {
      await deleteMembershipQuietly(adminTeams, profile.teamId, membershipId);
      if (createdUser) {
        try {
          await users.delete({ userId });
        } catch {
          // The profile/membership were not released; preserve failure details.
        }
      }
      throw error;
    }
  }

  if (method === "POST" && path === "/workshop/employee/password") {
    if (profile.user.papel !== "mecanico") {
      fail(403, "employee_password_change_only", "Esta operação é exclusiva da conta de funcionário.");
    }
    if (profile.user.precisa_trocar_senha !== true) {
      fail(409, "password_change_not_required", "Não há troca obrigatória de senha pendente.");
    }
    if (profile.user.senha_temporaria_expirada === true) {
      fail(423, "temporary_password_expired", TEMP_PASSWORD_EXPIRED_MESSAGE);
    }
    const password = String(body.senha_nova ?? "");
    if (password.length < 10 || password.length > 128) {
      fail(422, "invalid_new_password", "A nova senha deve ter entre 10 e 128 caracteres.");
    }
    await users.updatePassword({ userId: profile.user.id, password });
    await writeRowWithIssuedAt(
      (data) => tables.updateRow({
        databaseId: DATABASE_ID,
        tableId: TABLES.usuarios,
        rowId: profile.user.id,
        data,
      }),
      { precisa_trocar_senha: false, senha_temporaria_emitida_em: null },
    );
    return json(res, req, { ok: true });
  }

  const credentialMatch = path.match(/^\/workshop\/employees\/([^/]+)\/credentials$/);
  if (method === "POST" && credentialMatch) {
    ownerCheck(profile);
    writableCheck(profile);
    const employeeId = decodeURIComponent(credentialMatch[1]);
    const employee = await getEmployee(tables, officeId, employeeId);
    const username = normalizeUsername(body.usuario_login);
    if (!validateUsername(username)) {
      fail(422, "invalid_username", "O usuário deve ter de 3 a 24 caracteres: letras sem acento, números, ponto, hífen ou sublinhado. Não pode começar ou terminar com pontuação.");
    }
    const duplicate = await listEmployees(tables, username);
    if (duplicate.some((item) => item.$id !== employeeId)) {
      fail(409, "duplicate_username", "Este nome de usuário já está sendo usado. Escolha outro.");
    }
    const password = temporaryPassword();
    const oldEmail = loginEmail(String(employee.usuario_login ?? ""));
    const nextEmail = loginEmail(username);
    let emailChanged = false;
    let issuedAt = null;
    let recorded = false;
    try {
      await users.updateEmail({
        userId: employeeId,
        email: nextEmail,
        emailVerification: true,
      });
      emailChanged = true;
      await users.updatePassword({ userId: employeeId, password });
      issuedAt = new Date().toISOString();
      recorded = await writeRowWithIssuedAt(
        (data) => tables.updateRow({
          databaseId: DATABASE_ID,
          tableId: TABLES.usuarios,
          rowId: employeeId,
          data,
        }),
        {
          usuario_login: username,
          precisa_trocar_senha: true,
          senha_temporaria_emitida_em: issuedAt,
        },
      );
    } catch (error) {
      if (emailChanged && oldEmail !== nextEmail) {
        try {
          await users.updateEmail({
            userId: employeeId,
            email: oldEmail,
            emailVerification: true,
          });
        } catch {
          // Report original failure; follow-up can reconcile the profile.
        }
      }
      throw error;
    }
    return json(res, req, {
      ok: true,
      funcionario_id: employeeId,
      nome: employee.nome,
      usuario_login: username,
      codigo_temporario: password,
      senha_temporaria_expira_em: recorded ? tempPasswordExpiresAt(issuedAt) : null,
    });
  }

  return null;
}
