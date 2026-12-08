import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { handleAuthEmailRoute, shouldThrottleTokenResend } from "../src/auth-email.js";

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
  await assert.rejects(
    handleAuthEmailRoute({
      req: { method: "POST", path: "/auth/email/verification/request", headers: {}, bodyJson: {} },
      res,
      tables: {},
      users: {},
      json: (_res, _req, body, status = 200) => res.json(body, status),
      env: { APPWRITE_FUNCTION_API_ENDPOINT: "https://nyc.cloud.appwrite.io/v1", APPWRITE_FUNCTION_PROJECT_ID: "test" },
    }),
    (error) => error?.status === 401 && error?.code === "authentication_required",
  );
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
  await assert.rejects(
    handleAuthEmailRoute({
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
    }),
    (error) => error?.status === 400 && error?.code === "invalid_or_expired_token",
  );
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


test("valid verification token persists Appwrite emailVerification before consuming the token", async () => {
  const { state, res } = makeResponse();
  const token = "a".repeat(64);
  const email = "owner@example.com";
  const digest = (value) => createHash("sha256").update(value).digest("hex");
  const row = {
    $id: "verification-row",
    auth_user_id: "user-123",
    email_hash: digest(email),
    tipo: "verification",
    token_hash: digest(token),
    expira_em: "2026-12-08T13:00:00.000Z",
    usado_em: null,
  };
  const user = { $id: "user-123", email, emailVerification: false };
  let updateCalls = 0;
  const tables = {
    async listRows() { return { rows: [row], total: 1 }; },
    async updateRows({ data }) {
      if (row.usado_em) return { rows: [], total: 0 };
      Object.assign(row, data);
      return { rows: [row], total: 1 };
    },
  };
  const users = {
    async get() { return { ...user }; },
    async updateEmailVerification({ emailVerification }) {
      updateCalls += 1;
      user.emailVerification = emailVerification;
      return { ...user };
    },
  };
  await handleAuthEmailRoute({
    req: {
      method: "POST",
      path: "/auth/email/verification/confirm",
      headers: {},
      bodyJson: { token },
    },
    res,
    tables,
    users,
    json: (_res, _req, body, status = 200) => res.json(body, status),
    clock: () => new Date("2026-12-08T12:00:00.000Z"),
  });
  assert.equal(state.result.status, 200);
  assert.equal(state.result.body.emailVerification, true);
  assert.equal(user.emailVerification, true);
  assert.equal(row.usado_em, "2026-12-08T12:00:00.000Z");
  assert.equal(updateCalls, 1);
});

test("verification token remains available when Appwrite does not persist emailVerification", async () => {
  const { state, res } = makeResponse();
  const token = "b".repeat(64);
  const email = "owner@example.com";
  const digest = (value) => createHash("sha256").update(value).digest("hex");
  const row = {
    $id: "verification-row",
    auth_user_id: "user-123",
    email_hash: digest(email),
    tipo: "verification",
    token_hash: digest(token),
    expira_em: "2026-12-08T13:00:00.000Z",
    usado_em: null,
  };
  const user = { $id: "user-123", email, emailVerification: false };
  const tables = {
    async listRows() { return { rows: [row], total: 1 }; },
    async updateRows({ data }) {
      Object.assign(row, data);
      return { rows: [row], total: 1 };
    },
  };
  const users = {
    async get() { return { ...user }; },
    async updateEmailVerification() { return { ...user, emailVerification: false }; },
  };
  await assert.rejects(
    handleAuthEmailRoute({
      req: {
        method: "POST",
        path: "/auth/email/verification/confirm",
        headers: {},
        bodyJson: { token },
      },
      res,
      tables,
      users,
      json: (_res, _req, body, status = 200) => res.json(body, status),
      clock: () => new Date("2026-12-08T12:00:00.000Z"),
    }),
    (error) => error?.code === "verification_not_persisted" && error?.status === 502,
  );
  assert.equal(row.usado_em, null);
});


test("a consumed verification token does not block an immediate resend", () => {
  const now = new Date("2026-12-08T12:00:00.000Z");
  assert.equal(shouldThrottleTokenResend({
    criado_em: "2026-12-08T11:59:00.000Z",
    usado_em: "2026-12-08T11:59:30.000Z",
  }, now), false);
  assert.equal(shouldThrottleTokenResend({
    criado_em: "2026-12-08T11:59:00.000Z",
    usado_em: null,
  }, now), true);
});
