import test from "node:test";
import assert from "node:assert/strict";
import { handleAuthEmailRoute } from "../src/auth-email.js";

function makeResponse() {
  const state = { result: null };
  const res = {
    json(body, status = 200) {
      state.result = { body, status };
      return state.result;
    },
  };
  return { state, res };
}

test("verification email request requires an authenticated Appwrite user", async () => {
  const { state, res } = makeResponse();
  await handleAuthEmailRoute({
    req: { method: "POST", path: "/auth/email/verification/request", headers: {}, bodyJson: {} },
    res,
    tables: {},
    users: {},
    json: (_res, _req, body, status = 200) => res.json(body, status),
    env: { APPWRITE_FUNCTION_API_ENDPOINT: "https://nyc.cloud.appwrite.io/v1", APPWRITE_FUNCTION_PROJECT_ID: "test" },
  });
  assert.equal(state.result.status, 401);
  assert.equal(state.result.body.error, "authentication_required");
});

test("recovery request returns the same response for an unknown email", async () => {
  const { state, res } = makeResponse();
  let sent = false;
  await handleAuthEmailRoute({
    req: {
      method: "POST",
      path: "/auth/email/recovery/request",
      headers: {},
      bodyJson: { email: "unknown@example.com" },
    },
    res,
    tables: {},
    users: { async list() { return { users: [] }; } },
    json: (_res, _req, body, status = 200) => res.json(body, status),
    sendEmailImpl: async () => { sent = true; },
    env: {},
    clock: () => new Date("2026-12-07T12:00:00.000Z"),
  });
  assert.equal(state.result.status, 200);
  assert.match(state.result.body.message, /Se houver uma conta/);
  assert.equal(sent, false);
});

test("malformed recovery tokens cannot change a password", async () => {
  const { state, res } = makeResponse();
  await handleAuthEmailRoute({
    req: {
      method: "POST",
      path: "/auth/email/recovery/complete",
      headers: {},
      bodyJson: { token: "invalid", password: "NovaSenhaSegura123" },
    },
    res,
    tables: {},
    users: {},
    json: (_res, _req, body, status = 200) => res.json(body, status),
    env: {},
    clock: () => new Date("2026-12-07T12:00:00.000Z"),
  });
  assert.equal(state.result.status, 400);
  assert.equal(state.result.body.error, "invalid_or_expired_token");
});

test("unknown authentication email routes return 404", async () => {
  const { state, res } = makeResponse();
  await handleAuthEmailRoute({
    req: { method: "POST", path: "/auth/email/other", headers: {}, bodyJson: {} },
    res,
    tables: {},
    users: {},
    json: (_res, _req, body, status = 200) => res.json(body, status),
    env: {},
  });
  assert.equal(state.result.status, 404);
});
