import test from "node:test";
import assert from "node:assert/strict";

process.env.APPWRITE_FUNCTION_API_ENDPOINT = "https://nyc.cloud.appwrite.io/v1";
process.env.APPWRITE_FUNCTION_PROJECT_ID = "6b15f1490026afaa0c2c";

const { default: handler } = await import("../index.js");

function context({ method = "GET", path = "/", headers = {}, bodyJson } = {}) {
  const state = { result: null, logs: [], errors: [] };
  const req = { method, path, headers, bodyJson };
  const res = {
    json(body, status = 200, responseHeaders = {}) {
      state.result = { body, status, headers: responseHeaders };
      return state.result;
    },
    text(body, status = 200, responseHeaders = {}) {
      state.result = { body, status, headers: responseHeaders };
      return state.result;
    },
  };
  state.execute = () => handler({
    req,
    res,
    log: (message) => state.logs.push(String(message)),
    error: (message) => state.errors.push(String(message)),
  });
  return state;
}

test("public health route needs no user JWT and exposes only service status", async () => {
  const state = context({
    method: "GET",
    path: "/health",
    headers: { origin: "http://localhost:5173" },
  });
  await state.execute();
  assert.equal(state.result.status, 200);
  assert.deepEqual(state.result.body, {
    ok: true,
    service: "oficiomotor-public",
    status: "ready",
  });
  assert.equal(
    state.result.headers["access-control-allow-origin"],
    "http://localhost:5173",
  );
});

test("malformed quote token returns 404 without exposing any backend details", async () => {
  const state = context({
    method: "GET",
    path: "/quote/not-a-token",
    headers: { "x-appwrite-key": "test-function-key" },
  });
  await state.execute();
  assert.equal(state.result.status, 404);
  assert.equal(state.result.body.error, "quote_not_found");
  assert.equal(JSON.stringify(state.result.body).includes("drive"), false);
});

test("unknown paths are not publicly routed", async () => {
  const state = context({
    method: "GET",
    path: "/admin",
    headers: { "x-appwrite-key": "test-function-key" },
  });
  await state.execute();
  assert.equal(state.result.status, 404);
  assert.equal(state.result.body.error, "not_found");
});

test("public response route requires a boolean decision", async () => {
  const state = context({
    method: "POST",
    path: "/quote/" + "a".repeat(64) + "/respond",
    headers: { "x-appwrite-key": "test-function-key" },
    bodyJson: { approve: "yes" },
  });
  await state.execute();
  assert.equal(state.result.status, 422);
  assert.equal(state.result.body.error, "invalid_response");
});

test("preflight allows only the explicit local browser origin", async () => {
  const state = context({
    method: "OPTIONS",
    path: "/quote/" + "a".repeat(64),
    headers: { origin: "https://attacker.example" },
  });
  await state.execute();
  assert.equal(state.result.status, 204);
  assert.equal(
    state.result.headers["access-control-allow-origin"],
    undefined,
  );
});


test("registered Cloudflare Pages production origin receives the public quote CORS header", async () => {
  const state = context({
    method: "GET",
    path: "/health",
    headers: { origin: "https://oficiodomotor.pages.dev" },
  });
  await state.execute();
  assert.equal(state.result.status, 200);
  assert.equal(
    state.result.headers["access-control-allow-origin"],
    "https://oficiodomotor.pages.dev",
  );
});
