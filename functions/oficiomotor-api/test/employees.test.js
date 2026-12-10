import test from "node:test";
import assert from "node:assert/strict";
import {
  handleEmployeeRoute,
  isKnownEmployeePath,
} from "../src/employees.js";

const owner = {
  user: { id: "owner-1", nome: "Dono", papel: "dono" },
  oficina: { id: "office-1" },
  teamId: "team-1",
  podeGravar: true,
};
const mechanic = {
  user: {
    id: "mechanic-1",
    nome: "Mecânico",
    papel: "mecanico",
    precisa_trocar_senha: true,
  },
  oficina: { id: "office-1", team_id: "team-1" },
  podeGravar: true,
};

function response() {
  const state = { result: null };
  const json = (_res, _req, body, status = 200) => {
    state.result = { body, status };
    return state.result;
  };
  return { state, json };
}

test("recognizes employee management routes only", () => {
  assert.equal(isKnownEmployeePath("GET", "/workshop/employees"), true);
  assert.equal(isKnownEmployeePath("POST", "/workshop/employees"), true);
  assert.equal(isKnownEmployeePath("POST", "/workshop/employees/member-1/credentials"), true);
  assert.equal(isKnownEmployeePath("POST", "/workshop/employee/password"), true);
  assert.equal(isKnownEmployeePath("GET", "/admin/users"), false);
});

test("only owner can list employees and results contain no authentication secrets", async () => {
  let query = null;
  const tables = {
    async listRows(args) {
      query = args;
      return {
        rows: [{
          $id: "member-1",
          oficina_id: "office-1",
          nome: "Mecânico",
          papel: "mecanico",
          usuario_login: "mecanico1",
          precisa_trocar_senha: true,
          criado_em: "2026-12-07T10:00:00.000Z",
          password: "should-not-exist",
        }],
      };
    },
  };
  const { state, json } = response();
  await handleEmployeeRoute({
    req: { method: "GET", path: "/workshop/employees" },
    res: {},
    tables,
    profile: owner,
    users: {},
    adminTeams: {},
    json,
  });
  assert.equal(state.result.body.data[0].papel, "funcionario");
  assert.equal(state.result.body.data[0].usuario_login, "mecanico1");
  assert.equal("password" in state.result.body.data[0], false);
  assert.ok(query.queries.some((item) => JSON.stringify(item).includes("office-1")));
});

test("mechanic cannot list employees", async () => {
  let queried = false;
  const tables = { async listRows() { queried = true; return { rows: [] }; } };
  const { json } = response();
  await assert.rejects(
    handleEmployeeRoute({
      req: { method: "GET", path: "/workshop/employees" },
      res: {},
      tables,
      profile: mechanic,
      users: {},
      adminTeams: {},
      json,
    }),
    (error) => error.status === 403 && error.code === "owner_required",
  );
  assert.equal(queried, false);
});

test("creation uses server-generated credentials, Appwrite membership and office-bound profile row", async () => {
  let userArgs = null;
  let membershipArgs = null;
  let rowArgs = null;
  const users = {
    async create(args) { userArgs = args; },
    async updateEmailVerification(args) { assert.equal(args.emailVerification, true); },
  };
  const adminTeams = {
    async createMembership(args) {
      membershipArgs = args;
      return {
        $id: "membership-1",
        userId: args.userId,
        teamId: args.teamId,
        confirm: true,
        roles: ["mecanico"],
      };
    },
  };
  const tables = {
    async listRows() { return { rows: [] }; },
    async createRow(args) { rowArgs = args; },
  };
  const { state, json } = response();
  await handleEmployeeRoute({
    req: {
      method: "POST",
      path: "/workshop/employees",
      bodyJson: { nome: "João Mecânico", usuario_login: "Joao.Mecanico" },
    },
    res: {},
    tables,
    profile: owner,
    users,
    adminTeams,
    json,
  });
  assert.equal(state.result.status, 201);
  assert.equal(state.result.body.usuario_login, "joao.mecanico");
  assert.match(state.result.body.codigo_temporario, /^[A-Za-z0-9]{12}$/);
  assert.equal(userArgs.email, "joao.mecanico@login-funcionario.oficiodomotor.invalid");
  assert.equal(userArgs.password, state.result.body.codigo_temporario);
  assert.equal(membershipArgs.teamId, "team-1");
  assert.deepEqual(membershipArgs.roles, ["mecanico"]);
  assert.equal(rowArgs.rowId, state.result.body.funcionario_id);
  assert.equal(rowArgs.data.oficina_id, "office-1");
  assert.equal(rowArgs.data.papel, "mecanico");
  assert.equal(rowArgs.data.precisa_trocar_senha, true);
  assert.equal(rowArgs.data.usuario_login, "joao.mecanico");
});

test("creation cleans up user when membership creation fails", async () => {
  let deletedUser = null;
  let rowCreated = false;
  const users = {
    async create() {},
    async updateEmailVerification() {},
    async delete(args) { deletedUser = args.userId; },
  };
  const adminTeams = {
    async createMembership() { throw new Error("membership unavailable"); },
  };
  const tables = {
    async listRows() { return { rows: [] }; },
    async createRow() { rowCreated = true; },
  };
  const { json } = response();
  await assert.rejects(
    handleEmployeeRoute({
      req: {
        method: "POST",
        path: "/workshop/employees",
        bodyJson: { nome: "João Mecânico", usuario_login: "joaomecanico" },
      },
      res: {},
      tables,
      profile: owner,
      users,
      adminTeams,
      json,
    }),
    /membership unavailable/,
  );
  assert.ok(deletedUser);
  assert.equal(rowCreated, false);
});

test("username must be valid and unique within the system", async () => {
  let usersCalled = false;
  const users = { async create() { usersCalled = true; } };
  const adminTeams = {};
  const tables = {
    async listRows() {
      return { rows: [{ $id: "another", usuario_login: "joaomecanico" }] };
    },
  };
  const { json } = response();
  await assert.rejects(
    handleEmployeeRoute({
      req: {
        method: "POST",
        path: "/workshop/employees",
        bodyJson: { nome: "João Mecânico", usuario_login: "joaomecanico" },
      },
      res: {},
      tables,
      profile: owner,
      users,
      adminTeams,
      json,
    }),
    (error) => error.status === 409 && error.code === "duplicate_username",
  );
  assert.equal(usersCalled, false);
});

test("owner cannot reset credentials for an employee from another workshop", async () => {
  let userUpdate = false;
  const users = { async updatePassword() { userUpdate = true; } };
  const tables = {
    async getRow() {
      return {
        $id: "employee-foreign",
        oficina_id: "office-2",
        papel: "mecanico",
        usuario_login: "foreign",
      };
    },
  };
  const { json } = response();
  await assert.rejects(
    handleEmployeeRoute({
      req: {
        method: "POST",
        path: "/workshop/employees/employee-foreign/credentials",
        bodyJson: { usuario_login: "newlogin" },
      },
      res: {},
      tables,
      profile: owner,
      users,
      adminTeams: {},
      json,
    }),
    (error) => error.status === 404 && error.code === "employee_not_found",
  );
  assert.equal(userUpdate, false);
});

test("credential reset rotates username and temporary password", async () => {
  const calls = [];
  const tables = {
    async getRow() {
      return {
        $id: "employee-1",
        oficina_id: "office-1",
        papel: "mecanico",
        usuario_login: "oldlogin",
        nome: "Mecânico",
      };
    },
    async listRows() { return { rows: [] }; },
    async updateRow(args) { calls.push({ kind: "row", args }); },
  };
  const users = {
    async updateEmail(args) { calls.push({ kind: "email", args }); },
    async updatePassword(args) { calls.push({ kind: "password", args }); },
  };
  const { state, json } = response();
  await handleEmployeeRoute({
    req: {
      method: "POST",
      path: "/workshop/employees/employee-1/credentials",
      bodyJson: { usuario_login: "newlogin" },
    },
    res: {},
    tables,
    profile: owner,
    users,
    adminTeams: {},
    json,
  });
  assert.equal(state.result.body.usuario_login, "newlogin");
  assert.equal(state.result.body.codigo_temporario.length, 12);
  assert.equal(calls[0].args.email, "newlogin@login-funcionario.oficiodomotor.invalid");
  assert.equal(calls[0].args.emailVerification, true);
  assert.equal(calls[1].args.userId, "employee-1");
  assert.equal(calls[1].args.password, state.result.body.codigo_temporario);
  assert.equal(calls[2].args.data.usuario_login, "newlogin");
  assert.equal(calls[2].args.data.precisa_trocar_senha, true);
});

test("employee can change their own temporary password and clear the flag", async () => {
  let passwordUpdate = null;
  let rowUpdate = null;
  const users = { async updatePassword(args) { passwordUpdate = args; } };
  const tables = { async updateRow(args) { rowUpdate = args; } };
  const { state, json } = response();
  await handleEmployeeRoute({
    req: {
      method: "POST",
      path: "/workshop/employee/password",
      bodyJson: { senha_nova: "minha-senha-segura-123" },
    },
    res: {},
    tables,
    profile: mechanic,
    users,
    adminTeams: {},
    json,
  });
  assert.equal(state.result.body.ok, true);
  assert.equal(passwordUpdate.userId, "mechanic-1");
  assert.equal(passwordUpdate.password, "minha-senha-segura-123");
  assert.equal(rowUpdate.rowId, "mechanic-1");
  assert.equal(rowUpdate.data.precisa_trocar_senha, false);
});

test("creation records temporary password issuance and returns 7-day expiry", async () => {
  let rowArgs = null;
  const users = {
    async create() {},
    async updateEmailVerification() {},
  };
  const adminTeams = {
    async createMembership(args) {
      return {
        $id: "membership-1",
        userId: args.userId,
        teamId: args.teamId,
        confirm: true,
        roles: ["mecanico"],
      };
    },
  };
  const tables = {
    async listRows() { return { rows: [] }; },
    async createRow(args) { rowArgs = args; },
  };
  const { state, json } = response();
  const before = Date.now();
  await handleEmployeeRoute({
    req: {
      method: "POST",
      path: "/workshop/employees",
      bodyJson: { nome: "João Mecânico", usuario_login: "joao.mecanico" },
    },
    res: {},
    tables,
    profile: owner,
    users,
    adminTeams,
    json,
  });
  const issued = Date.parse(rowArgs.data.senha_temporaria_emitida_em);
  assert.ok(issued >= before && issued <= Date.now());
  assert.equal(
    Date.parse(state.result.body.senha_temporaria_expira_em) - issued,
    7 * 24 * 60 * 60 * 1000,
  );
});

test("creation still works before the issuance column exists", async () => {
  const attempts = [];
  const users = {
    async create() {},
    async updateEmailVerification() {},
  };
  const adminTeams = {
    async createMembership(args) {
      return {
        $id: "membership-1",
        userId: args.userId,
        teamId: args.teamId,
        confirm: true,
        roles: ["mecanico"],
      };
    },
  };
  const tables = {
    async listRows() { return { rows: [] }; },
    async createRow(args) {
      attempts.push(args);
      if ("senha_temporaria_emitida_em" in args.data) {
        throw new Error('Invalid document structure: Unknown attribute: "senha_temporaria_emitida_em"');
      }
    },
  };
  const { state, json } = response();
  await handleEmployeeRoute({
    req: {
      method: "POST",
      path: "/workshop/employees",
      bodyJson: { nome: "João Mecânico", usuario_login: "joao.mecanico" },
    },
    res: {},
    tables,
    profile: owner,
    users,
    adminTeams,
    json,
  });
  assert.equal(state.result.status, 201);
  assert.equal(attempts.length, 2);
  assert.equal("senha_temporaria_emitida_em" in attempts[1].data, false);
  assert.equal(attempts[1].data.precisa_trocar_senha, true);
  assert.equal(state.result.body.senha_temporaria_expira_em, null);
});

test("credential reset records a fresh issuance and expiry", async () => {
  let rowUpdate = null;
  const tables = {
    async getRow() {
      return {
        $id: "employee-1",
        oficina_id: "office-1",
        papel: "mecanico",
        usuario_login: "oldlogin",
        nome: "Mecânico",
        precisa_trocar_senha: true,
        senha_temporaria_emitida_em: "2026-11-01T00:00:00.000Z",
      };
    },
    async listRows() { return { rows: [] }; },
    async updateRow(args) { rowUpdate = args; },
  };
  const users = {
    async updateEmail() {},
    async updatePassword() {},
  };
  const { state, json } = response();
  const before = Date.now();
  await handleEmployeeRoute({
    req: {
      method: "POST",
      path: "/workshop/employees/employee-1/credentials",
      bodyJson: { usuario_login: "newlogin" },
    },
    res: {},
    tables,
    profile: owner,
    users,
    adminTeams: {},
    json,
  });
  const issued = Date.parse(rowUpdate.data.senha_temporaria_emitida_em);
  assert.ok(issued >= before && issued <= Date.now());
  assert.equal(
    Date.parse(state.result.body.senha_temporaria_expira_em) - issued,
    7 * 24 * 60 * 60 * 1000,
  );
});

test("expired temporary password cannot be changed by the employee", async () => {
  let passwordUpdated = false;
  const users = { async updatePassword() { passwordUpdated = true; } };
  const tables = { async updateRow() {} };
  const { json } = response();
  await assert.rejects(
    handleEmployeeRoute({
      req: {
        method: "POST",
        path: "/workshop/employee/password",
        bodyJson: { senha_nova: "minha-senha-segura-123" },
      },
      res: {},
      tables,
      profile: {
        ...mechanic,
        user: { ...mechanic.user, senha_temporaria_expirada: true },
      },
      users,
      adminTeams: {},
      json,
    }),
    (error) =>
      error.status === 423 &&
      error.code === "temporary_password_expired" &&
      /dono da oficina/.test(error.message),
  );
  assert.equal(passwordUpdated, false);
});

test("password change clears the temporary issuance record", async () => {
  let rowUpdate = null;
  const users = { async updatePassword() {} };
  const tables = { async updateRow(args) { rowUpdate = args; } };
  const { json } = response();
  await handleEmployeeRoute({
    req: {
      method: "POST",
      path: "/workshop/employee/password",
      bodyJson: { senha_nova: "minha-senha-segura-123" },
    },
    res: {},
    tables,
    profile: mechanic,
    users,
    adminTeams: {},
    json,
  });
  assert.equal(rowUpdate.data.precisa_trocar_senha, false);
  assert.equal(rowUpdate.data.senha_temporaria_emitida_em, null);
});

test("employee list exposes expiry and keeps legacy accounts unblocked", async () => {
  const tables = {
    async listRows() {
      return {
        rows: [
          {
            $id: "member-expired",
            nome: "Expirado",
            papel: "mecanico",
            usuario_login: "expirado",
            precisa_trocar_senha: true,
            senha_temporaria_emitida_em: "2020-01-01T00:00:00.000Z",
            criado_em: "2020-01-01T00:00:00.000Z",
          },
          {
            $id: "member-legacy",
            nome: "Legado",
            papel: "mecanico",
            usuario_login: "legado",
            precisa_trocar_senha: true,
            criado_em: "2020-01-01T00:00:00.000Z",
          },
        ],
      };
    },
  };
  const { state, json } = response();
  await handleEmployeeRoute({
    req: { method: "GET", path: "/workshop/employees" },
    res: {},
    tables,
    profile: owner,
    users: {},
    adminTeams: {},
    json,
  });
  assert.equal(state.result.body.data[0].senha_temporaria_expirada, true);
  assert.equal(state.result.body.data[0].senha_temporaria_expira_em, "2020-01-08T00:00:00.000Z");
  assert.equal(state.result.body.data[1].senha_temporaria_expirada, false);
  assert.equal(state.result.body.data[1].senha_temporaria_expira_em, null);
});
