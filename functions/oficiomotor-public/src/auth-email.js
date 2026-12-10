import { createHash, randomBytes } from "node:crypto";
import { Account, Client, ID, Query } from "node-appwrite";
import nodemailer from "nodemailer";

const DATABASE_ID = "6b15f77b001bcdeef805";
const TOKEN_TABLE_ID = "om_auth_mail_tokens";
const SITE_URL = "https://oficiodomotor.pages.dev/";
const GMAIL_ADDRESS = "oficiodomotor@gmail.com";
const TOKEN_TTL = Object.freeze({
  verification: 24 * 60 * 60 * 1000,
  recovery: 60 * 60 * 1000,
});
const RESEND_COOLDOWN_MS = 5 * 60 * 1000;
const ALLOWED_REDIRECT_ORIGINS = new Set([
  "https://oficiodomotor.pages.dev",
  "https://oficiodomotor.github.io",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

function fail(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}

function sha256(value) {
  return createHash("sha256").update(String(value)).digest("hex");
}

function normalizeEmail(value) {
  return String(value ?? "").trim().toLowerCase();
}

function isValidEmail(value) {
  return value.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function parseBody(req) {
  if (
    req.bodyJson &&
    typeof req.bodyJson === "object" &&
    !Array.isArray(req.bodyJson)
  ) return req.bodyJson;

  const raw = String(req.bodyText ?? "");
  if (!raw) return {};
  if (Buffer.byteLength(raw, "utf8") > 8192) {
    fail(413, "body_too_large", "Solicitação muito grande.");
  }
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid");
    return value;
  } catch {
    fail(400, "invalid_json", "Solicitação inválida.");
  }
}

function buildAuthLink(redirectTo, parameter, token) {
  let target;
  try {
    target = new URL(String(redirectTo || SITE_URL));
  } catch {
    target = new URL(SITE_URL);
  }
  if (!ALLOWED_REDIRECT_ORIGINS.has(target.origin)) {
    target = new URL(SITE_URL);
  }
  target.searchParams.delete("emailVerificationToken");
  target.searchParams.delete("passwordRecoveryToken");
  target.searchParams.set(parameter, token);
  return target.toString();
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function emailContent(type, link) {
  const verification = type === "verification";
  const title = verification ? "Confirme seu e-mail" : "Redefina sua senha";
  const action = verification ? "Confirmar e-mail" : "Criar nova senha";
  const expiry = verification ? "24 horas" : "1 hora";
  const description = verification
    ? "Recebemos um pedido para confirmar o endereço de e-mail usado no cadastro do Ofício do Motor."
    : "Recebemos um pedido para redefinir a senha da sua conta do Ofício do Motor.";
  const plainText = [
    "OFÍCIO DO MOTOR",
    title,
    "",
    description,
    "",
    action + ": " + link,
    "",
    "Este link expira em " + expiry + " e pode ser usado uma única vez.",
    "Se você não fez esta solicitação, ignore esta mensagem.",
  ].join("\n");
  const html = `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;background:#f4f4f5;padding:32px 12px;font-family:Arial,Helvetica,sans-serif;color:#27272a">
    <table role="presentation" style="width:100%;max-width:560px;margin:0 auto;background:#fff;border-radius:14px;padding:32px;border:1px solid #e4e4e7">
      <tr><td>
        <p style="margin:0 0 8px;color:#ea580c;font-size:13px;font-weight:700;letter-spacing:1.5px">OFÍCIO DO MOTOR</p>
        <h1 style="margin:0 0 18px;font-size:25px;line-height:1.25">${title}</h1>
        <p style="margin:0 0 24px;font-size:15px;line-height:1.6">${description}</p>
        <p style="margin:0 0 26px">
          <a href="${escapeHtml(link)}" style="display:inline-block;background:#f97316;color:#fff;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:9px">${action}</a>
        </p>
        <p style="margin:0 0 12px;color:#52525b;font-size:13px;line-height:1.6">O link expira em ${expiry} e pode ser usado uma única vez.</p>
        <p style="margin:0;color:#71717a;font-size:12px;line-height:1.6">Se você não fez esta solicitação, ignore esta mensagem. Sua conta permanecerá protegida.</p>
      </td></tr>
    </table>
  </body>
</html>`;
  return { subject: title + " | Ofício do Motor", text: plainText, html };
}

async function deliverEmail({ to, subject, text, html }, env, sendEmailImpl) {
  if (sendEmailImpl) {
    await sendEmailImpl({ to, subject, text, html });
    return;
  }

  const sender = normalizeEmail(env.GMAIL_USER);
  const appPassword = String(env.GMAIL_APP_PASSWORD ?? "").replace(/\s/g, "");
  if (sender !== GMAIL_ADDRESS || !appPassword) {
    fail(503, "email_not_configured", "O envio de e-mails ainda não está configurado no servidor.");
  }

  const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: sender, pass: appPassword },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    tls: { minVersion: "TLSv1.2" },
  });

  try {
    await transporter.sendMail({
      from: `"Ofício do Motor" <${GMAIL_ADDRESS}>`,
      to,
      replyTo: GMAIL_ADDRESS,
      subject,
      text,
      html,
    });
  } catch {
    fail(503, "email_delivery_failed", "O Gmail não conseguiu enviar a mensagem. Tente novamente mais tarde.");
  } finally {
    transporter.close();
  }
}

function tokenTableQuery(queries) {
  return {
    databaseId: DATABASE_ID,
    tableId: TOKEN_TABLE_ID,
    queries,
    total: false,
  };
}

async function listRecentToken(tables, emailHash, type) {
  const result = await tables.listRows(tokenTableQuery([
    Query.equal("email_hash", emailHash),
    Query.equal("tipo", type),
    Query.orderDesc("criado_em"),
    Query.limit(1),
  ]));
  return result.rows?.[0] ?? null;
}

export function shouldThrottleTokenResend(last, now) {
  return Boolean(
    last &&
    !last.usado_em &&
    Number.isFinite(Date.parse(last.criado_em)) &&
    now.getTime() - Date.parse(last.criado_em) < RESEND_COOLDOWN_MS
  );
}

async function invalidatePreviousTokens(tables, userId, type, now) {
  const result = await tables.listRows(tokenTableQuery([
    Query.equal("auth_user_id", userId),
    Query.equal("tipo", type),
    Query.limit(100),
  ]));
  for (const row of result.rows ?? []) {
    if (!row.usado_em) {
      await tables.updateRow({
        databaseId: DATABASE_ID,
        tableId: TOKEN_TABLE_ID,
        rowId: row.$id,
        data: { usado_em: now.toISOString() },
      });
    }
  }
}

async function issueToken({
  tables,
  user,
  type,
  redirectTo,
  env,
  sendEmailImpl,
  now,
}) {
  const email = normalizeEmail(user.email);
  if (!user.$id || !isValidEmail(email) || user.status === false) return;

  const emailHash = sha256(email);
  const last = await listRecentToken(tables, emailHash, type);
  if (shouldThrottleTokenResend(last, now)) return;

  await invalidatePreviousTokens(tables, user.$id, type, now);

  const token = randomBytes(32).toString("hex");
  const tokenHash = sha256(token);
  const expiresAt = new Date(now.getTime() + TOKEN_TTL[type]);
  const row = await tables.createRow({
    databaseId: DATABASE_ID,
    tableId: TOKEN_TABLE_ID,
    rowId: ID.unique(),
    data: {
      auth_user_id: user.$id,
      email_hash: emailHash,
      tipo: type,
      token_hash: tokenHash,
      criado_em: now.toISOString(),
      expira_em: expiresAt.toISOString(),
      usado_em: null,
    },
  });

  const parameter = type === "verification"
    ? "emailVerificationToken"
    : "passwordRecoveryToken";
  const link = buildAuthLink(redirectTo, parameter, token);
  const content = emailContent(type, link);

  try {
    await deliverEmail({
      to: email,
      ...content,
    }, env, sendEmailImpl);
  } catch (cause) {
    await tables.deleteRow({
      databaseId: DATABASE_ID,
      tableId: TOKEN_TABLE_ID,
      rowId: row.$id,
    }).catch(() => null);
    throw cause;
  }
}

function getSignedInAccount(req, env) {
  const jwt = req.headers?.["x-appwrite-user-jwt"];
  const endpoint = env.APPWRITE_FUNCTION_API_ENDPOINT;
  const projectId = env.APPWRITE_FUNCTION_PROJECT_ID;
  if (!jwt || typeof jwt !== "string" || jwt.length > 4096) {
    fail(401, "authentication_required", "Entre na conta para solicitar a confirmação do e-mail.");
  }
  if (!endpoint || !projectId) {
    fail(503, "auth_service_not_configured", "Serviço de autenticação indisponível.");
  }
  const client = new Client()
    .setEndpoint(endpoint)
    .setProject(projectId)
    .setJWT(jwt);
  return new Account(client).get();
}

async function requestVerification({
  req, res, tables, users, json, env, sendEmailImpl, now,
}) {
  const account = await getSignedInAccount(req, env);
  if (account.emailVerification === true) {
    return json(res, req, { ok: true, alreadyVerified: true });
  }
  const user = await users.get({ userId: account.$id });
  await issueToken({
    tables,
    user,
    type: "verification",
    redirectTo: parseBody(req).redirectTo,
    env,
    sendEmailImpl,
    now,
  });
  return json(res, req, {
    ok: true,
    message: "Se o endereço puder receber mensagens, enviaremos o link de confirmação.",
  });
}

async function requestRecovery({
  req, res, tables, users, json, env, sendEmailImpl, now, log,
}) {
  const body = parseBody(req);
  const email = normalizeEmail(body.email);
  if (isValidEmail(email)) {
    try {
      const result = await users.list({
        queries: [Query.equal("email", email), Query.limit(1)],
      });
      const user = result.users?.[0];
      if (user) {
        await issueToken({
          tables,
          user,
          type: "recovery",
          redirectTo: body.redirectTo,
          env,
          sendEmailImpl,
          now,
        });
      }
    } catch (cause) {
      // Keep the public response identical for existing and unknown accounts.
      if (typeof log === "function") {
        log("Password recovery email request could not be completed: " +
          String(cause?.code || "internal_error"));
      }
    }
  }
  return json(res, req, {
    ok: true,
    message: "Se houver uma conta vinculada a esse e-mail, enviaremos um link para redefinir a senha.",
  });
}

async function completeVerification({
  req, res, tables, users, json, now,
}) {
  const body = parseBody(req);
  if (typeof body.token !== "string") {
    fail(400, "invalid_or_expired_token", "Este link é inválido ou expirou. Solicite outro.");
  }
  const tokenHash = sha256(body.token);
  const result = await tables.listRows(tokenTableQuery([
    Query.equal("token_hash", tokenHash),
    Query.equal("tipo", "verification"),
    Query.limit(1),
  ]));
  const row = result.rows?.[0];
  if (
    !row ||
    row.usado_em ||
    !Number.isFinite(Date.parse(row.expira_em)) ||
    Date.parse(row.expira_em) <= now.getTime()
  ) {
    fail(400, "invalid_or_expired_token", "Este link é inválido ou expirou. Solicite outro.");
  }
  const user = await users.get({ userId: row.auth_user_id });
  if (sha256(normalizeEmail(user.email)) !== row.email_hash) {
    fail(400, "invalid_or_expired_token", "Este link não corresponde mais ao e-mail da conta.");
  }
  // Persist and verify the Appwrite account flag before consuming the token.
  // This prevents a transient Users API failure from burning a valid link.
  const updatedUser = await users.updateEmailVerification({
    userId: user.$id,
    emailVerification: true,
  });
  const verifiedUser = updatedUser?.emailVerification === true
    ? updatedUser
    : await users.get({ userId: user.$id });
  if (verifiedUser?.emailVerification !== true) {
    fail(
      502,
      "verification_not_persisted",
      "O Appwrite não confirmou a atualização do e-mail. Tente novamente.",
    );
  }

  const claimed = await tables.updateRows({
    databaseId: DATABASE_ID,
    tableId: TOKEN_TABLE_ID,
    data: { usado_em: now.toISOString() },
    queries: [
      Query.equal("token_hash", tokenHash),
      Query.equal("tipo", "verification"),
      Query.isNull("usado_em"),
    ],
  });
  const changed = Number(claimed.total ?? claimed.rows?.length ?? 0);
  if (changed !== 1) {
    // Another request may have consumed the same token after the account was
    // verified. Never report success unless Appwrite's account state is true.
    const currentUser = await users.get({ userId: user.$id });
    if (currentUser?.emailVerification !== true) {
      fail(400, "invalid_or_expired_token", "Este link já foi utilizado. Solicite outro.");
    }
    return json(res, req, { ok: true, emailVerification: true, alreadyVerified: true });
  }

  return json(res, req, { ok: true, emailVerification: true });
}

async function completeRecovery({
  req, res, tables, users, json, now,
}) {
  const body = parseBody(req);
  const password = String(body.password ?? "");
  if (password.length < 8 || password.length > 128) {
    fail(422, "invalid_password", "A senha deve ter entre 8 e 128 caracteres.");
  }
  if (typeof body.token !== "string" || !/^[a-f0-9]{64}$/i.test(body.token)) {
    fail(400, "invalid_or_expired_token", "Este link é inválido ou expirou. Solicite outro.");
  }

  const tokenHash = sha256(body.token);
  const result = await tables.listRows(tokenTableQuery([
    Query.equal("token_hash", tokenHash),
    Query.equal("tipo", "recovery"),
    Query.limit(1),
  ]));
  const row = result.rows?.[0];
  if (
    !row ||
    row.usado_em ||
    !Number.isFinite(Date.parse(row.expira_em)) ||
    Date.parse(row.expira_em) <= now.getTime()
  ) {
    fail(400, "invalid_or_expired_token", "Este link é inválido ou expirou. Solicite outro.");
  }
  const user = await users.get({ userId: row.auth_user_id });
  if (sha256(normalizeEmail(user.email)) !== row.email_hash) {
    fail(400, "invalid_or_expired_token", "Este link não corresponde mais ao e-mail da conta.");
  }

  const claimed = await tables.updateRows({
    databaseId: DATABASE_ID,
    tableId: TOKEN_TABLE_ID,
    data: { usado_em: now.toISOString() },
    queries: [
      Query.equal("token_hash", tokenHash),
      Query.equal("tipo", "recovery"),
      Query.isNull("usado_em"),
    ],
  });
  const changed = Number(claimed.total ?? claimed.rows?.length ?? 0);
  if (changed !== 1) {
    fail(400, "invalid_or_expired_token", "Este link já foi utilizado. Solicite outro.");
  }

  await users.updatePassword({ userId: user.$id, password });
  await users.deleteSessions({ userId: user.$id }).catch(() => null);
  return json(res, req, { ok: true });
}

export async function handleAuthEmailRoute({
  req,
  res,
  tables,
  users,
  json,
  env = process.env,
  sendEmailImpl = null,
  clock = () => new Date(),
  log = undefined,
}) {
  const method = String(req.method ?? "GET").toUpperCase();
  const path = String(req.path ?? "/").split("?")[0].replace(/\/+$/, "") || "/";
  if (method !== "POST") {
    return json(res, req, { ok: false, error: "method_not_allowed" }, 405);
  }

  const now = clock();
  const common = { req, res, tables, users, json, env, sendEmailImpl, now, log };
  if (path === "/auth/email/verification/request") {
    return requestVerification(common);
  }
  if (path === "/auth/email/recovery/request") {
    return requestRecovery(common);
  }
  if (path === "/auth/email/verification/confirm") {
    return completeVerification({ req, res, tables, users, json, now });
  }
  if (path === "/auth/email/recovery/complete") {
    return completeRecovery({ req, res, tables, users, json, now });
  }
  return json(res, req, { ok: false, error: "not_found" }, 404);
}