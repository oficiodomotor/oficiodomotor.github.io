import test from "node:test";
import assert from "node:assert/strict";

process.env.APPWRITE_FUNCTION_API_ENDPOINT = "https://nyc.cloud.appwrite.io/v1";
process.env.APPWRITE_FUNCTION_PROJECT_ID = "6b15f1490026afaa0c2c";

const { default: handler } = await import("../index.js");

function makeContext({ method = "GET", path = "/", headers = {}, bodyJson } = {}) {
  const context = { result: null, logs: [], errors: [] };
  const req = { method, path, headers, bodyJson };
  const res = {
    json(body, status = 200, responseHeaders = {}) {
      context.result = { body, status, headers: responseHeaders };
      return context.result;
    },
    text(body, status = 200, responseHeaders = {}) {
      context.result = { body, status, headers: responseHeaders };
      return context.result;
    },
  };
  context.execute = () =>
    handler({
      req,
      res,
      log: (message) => context.logs.push(String(message)),
      error: (message) => context.errors.push(String(message)),
    });
  return context;
}

test("health route is minimal and returns no identity or office data", async () => {
  const context = makeContext({
    method: "GET",
    path: "/health",
    headers: { origin: "http://localhost:5173" },
  });

  await context.execute();

  assert.equal(context.result.status, 200);
  assert.deepEqual(context.result.body, {
    ok: true,
    service: "oficiomotor-api",
    status: "ready",
  });
  assert.equal(
    context.result.headers["access-control-allow-origin"],
    "http://localhost:5173",
  );
});

test("Cloudflare Pages production origin receives CORS permission", async () => {
  const context = makeContext({
    method: "GET",
    path: "/health",
    headers: { origin: "https://oficiodomotor.pages.dev" },
  });

  await context.execute();

  assert.equal(context.result.status, 200);
  assert.equal(
    context.result.headers["access-control-allow-origin"],
    "https://oficiodomotor.pages.dev",
  );
});
test("unknown origins do not receive CORS permission", async () => {
  const context = makeContext({
    method: "GET",
    path: "/health",
    headers: { origin: "https://attacker.example" },
  });

  await context.execute();

  assert.equal(context.result.status, 200);
  assert.equal(
    context.result.headers["access-control-allow-origin"],
    undefined,
  );
});

test("protected session route rejects missing user JWT", async () => {
  const context = makeContext({
    method: "GET",
    path: "/session",
    headers: { "x-appwrite-key": "test-function-key" },
  });

  await context.execute();

  assert.equal(context.result.status, 401);
  assert.equal(context.result.body.error, "authentication_required");
});

test("protected onboarding route rejects missing user JWT", async () => {
  const context = makeContext({
    method: "POST",
    path: "/onboarding/workshop",
    headers: { "x-appwrite-key": "test-function-key" },
    bodyJson: {
      nome: "Teste",
      oficinaNome: "Oficina de Teste",
      telefone: "11987654321",
    },
  });

  await context.execute();

  assert.equal(context.result.status, 401);
  assert.equal(context.result.body.error, "authentication_required");
});

test("unsupported route returns 404", async () => {
  const context = makeContext({
    method: "GET",
    path: "/admin",
    headers: {},
  });

  await context.execute();

  assert.equal(context.result.status, 404);
  assert.equal(context.result.body.error, "not_found");
});

test("preflight request returns 204 and advertises only the required headers", async () => {
  const context = makeContext({
    method: "OPTIONS",
    path: "/session",
    headers: { origin: "http://localhost:5173" },
  });

  await context.execute();

  assert.equal(context.result.status, 204);
  assert.equal(
    context.result.headers["access-control-allow-headers"],
    "Content-Type, X-Appwrite-User-JWT",
  );
});


test("protected mechanic join route rejects missing user JWT", async () => {
  const context = makeContext({
    method: "POST",
    path: "/workshop/join",
    headers: { "x-appwrite-key": "test-function-key" },
    bodyJson: { nome: "Mecânico", inviteCode: "ab23456789" },
  });

  await context.execute();

  assert.equal(context.result.status, 401);
  assert.equal(context.result.body.error, "authentication_required");
});

test("protected invitation rotation route rejects missing user JWT", async () => {
  const context = makeContext({
    method: "POST",
    path: "/workshop/invite/rotate",
    headers: { "x-appwrite-key": "test-function-key" },
  });

  await context.execute();

  assert.equal(context.result.status, 401);
  assert.equal(context.result.body.error, "authentication_required");
});


test("public quote endpoint is reachable without a user JWT but rejects malformed tokens", async () => {
  const context = makeContext({
    method: "GET",
    path: "/quote/not-a-token",
    headers: { "x-appwrite-key": "test-function-key" },
  });

  await context.execute();

  assert.equal(context.result.status, 404);
  assert.equal(context.result.body.error, "quote_not_found");
});

test("private client data route still rejects requests without a user JWT", async () => {
  const context = makeContext({
    method: "GET",
    path: "/clients",
    headers: { "x-appwrite-key": "test-function-key" },
  });

  await context.execute();

  assert.equal(context.result.status, 401);
  assert.equal(context.result.body.error, "authentication_required");
});

test("private finance route still rejects requests without a user JWT", async () => {
  const context = makeContext({
    method: "GET",
    path: "/finance",
    headers: { "x-appwrite-key": "test-function-key" },
  });

  await context.execute();

  assert.equal(context.result.status, 401);
  assert.equal(context.result.body.error, "authentication_required");
});
