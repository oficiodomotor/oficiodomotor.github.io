import test from "node:test";
import assert from "node:assert/strict";
import {
  TEMP_PASSWORD_TTL_DAYS,
  isMissingIssuedAtAttribute,
  tempPasswordExpiresAt,
  tempPasswordState,
} from "../src/temp-password.js";

const DAY = 24 * 60 * 60 * 1000;

test("temporary password expires 7 days after issuance", () => {
  assert.equal(TEMP_PASSWORD_TTL_DAYS, 7);
  assert.equal(
    tempPasswordExpiresAt("2026-12-10T12:00:00.000Z"),
    "2026-12-17T12:00:00.000Z",
  );
});

test("pending temporary password is valid before and expired at the deadline", () => {
  const issued = new Date("2026-12-10T12:00:00.000Z");
  const row = {
    precisa_trocar_senha: true,
    senha_temporaria_emitida_em: issued.toISOString(),
  };
  const before = tempPasswordState(row, new Date(issued.getTime() + 7 * DAY - 1000));
  assert.equal(before.expirada, false);
  assert.equal(before.expira_em, "2026-12-17T12:00:00.000Z");
  const at = tempPasswordState(row, new Date(issued.getTime() + 7 * DAY));
  assert.equal(at.expirada, true);
  const after = tempPasswordState(row, new Date(issued.getTime() + 30 * DAY));
  assert.equal(after.expirada, true);
});

test("legacy account without issuance record is never blocked retroactively", () => {
  for (const row of [
    { precisa_trocar_senha: true },
    { precisa_trocar_senha: true, senha_temporaria_emitida_em: null },
    { precisa_trocar_senha: true, senha_temporaria_emitida_em: "invalido" },
  ]) {
    assert.deepEqual(tempPasswordState(row, new Date("2030-01-01T00:00:00.000Z")), {
      expira_em: null,
      expirada: false,
    });
  }
});

test("no pending change means no temporary password state", () => {
  assert.deepEqual(
    tempPasswordState({
      precisa_trocar_senha: false,
      senha_temporaria_emitida_em: "2020-01-01T00:00:00.000Z",
    }),
    { expira_em: null, expirada: false },
  );
  assert.deepEqual(tempPasswordState(null), { expira_em: null, expirada: false });
});

test("missing column error is recognized only for the issuance attribute", () => {
  assert.equal(
    isMissingIssuedAtAttribute(
      new Error('Invalid document structure: Unknown attribute: "senha_temporaria_emitida_em"'),
    ),
    true,
  );
  assert.equal(
    isMissingIssuedAtAttribute(
      Object.assign(new Error('Unknown attribute: "senha_temporaria_emitida_em"'), {
        type: "document_invalid_structure",
      }),
    ),
    true,
  );
  assert.equal(
    isMissingIssuedAtAttribute(new Error('Unknown attribute: "outro_campo"')),
    false,
  );
  assert.equal(isMissingIssuedAtAttribute(new Error("network failure")), false);
  assert.equal(isMissingIssuedAtAttribute(null), false);
});
