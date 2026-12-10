import { Client, TablesDB, Users } from "node-appwrite";
import { handleAuthEmailRoute } from "./src/auth-email.js";
import { handlePublicQuote } from "./src/public-quote.js";
import { handleAsaasWebhook } from "./src/asaas-webhook.js";

const ALLOWED_ORIGINS = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "https://oficiodomotor.pages.dev",
  "https://oficiodomotor.github.io",
]);

function headers(req) {
  const origin = req.headers?.origin;
  const result = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store, max-age=0",
    vary: "Origin",
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "Content-Type, X-Appwrite-User-JWT",
    "access-control-max-age": "600",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    result["access-control-allow-origin"] = origin;
  }
  return result;
}

function json(res, req, body, status = 200) {
  return res.json(body, status, headers(req));
}

function getAdminClient(req) {
  const endpoint = process.env.APPWRITE_FUNCTION_API_ENDPOINT;
  const project = process.env.APPWRITE_FUNCTION_PROJECT_ID;
  const key = req.headers?.["x-appwrite-key"];
  if (!endpoint || !project || !key) {
    throw Object.assign(new Error("Serviço não configurado."), {
      status: 503,
      code: "backend_not_configured",
    });
  }
  return new Client().setEndpoint(endpoint).setProject(project).setKey(key);
}

function getTables(req) {
  return new TablesDB(getAdminClient(req));
}

function getUsers(req) {
  return new Users(getAdminClient(req));
}

export default async function ({ req, res, log, error }) {
  const path = String(req.path ?? "/").split("?")[0].replace(/\/+$/, "") || "/";
  const method = String(req.method ?? "GET").toUpperCase();

  if (method === "OPTIONS") return res.text("", 204, headers(req));

  if (method === "GET" && path === "/health") {
    return json(res, req, {
      ok: true,
      service: "oficiomotor-public",
      status: "ready",
    });
  }

  if (method === "POST" && path === "/asaas/webhook") {
    try {
      return await handleAsaasWebhook({ req, res, tables: getTables(req), json });
    } catch (cause) {
      const status = Number.isInteger(cause?.status) ? cause.status : 500;
      if (status >= 500) error("Asaas webhook failed: " + (cause?.code || "internal_error"));
      else log("Asaas webhook rejected: " + (cause?.code || "invalid_request"));
      return json(res, req, {
        error: status >= 500 ? "internal_error" : (cause?.code || "request_rejected"),
        message: status >= 500 ? "Não foi possível processar a confirmação." : cause.message,
      }, status);
    }
  }

  const isAuthEmailRoute = path.startsWith("/auth/email/");
  if (!path.startsWith("/quote/") && !isAuthEmailRoute) {
    return json(res, req, { error: "not_found" }, 404);
  }

  try {
    const tables = getTables(req);
    if (isAuthEmailRoute) {
      return await handleAuthEmailRoute({
        req,
        res,
        tables,
        users: getUsers(req),
        json,
        log,
      });
    }
    return await handlePublicQuote({
      req,
      res,
      tables,
      json,
    });
  } catch (cause) {
    const status = Number.isInteger(cause?.status) ? cause.status : 500;
    if (status >= 500) {
      error("Public quote request failed: " +
        (typeof cause?.type === "string" ? cause.type : "internal_error"));
    } else {
      log("Public quote request rejected: " + (cause?.code || "invalid_request"));
    }
    return json(res, req, {
      error: status >= 500 ? "internal_error" : (cause?.code || "request_rejected"),
      message: status >= 500
        ? "Não foi possível concluir a solicitação."
        : cause.message,
    }, status);
  }
}
