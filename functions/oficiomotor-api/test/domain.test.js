import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizePhone,
  isValidBrazilPhone,
  normalizePlate,
  normalizePartCode,
  canonicalEmail,
  isDisposableEmail,
  sha256,
  trialIdentityHashes,
  generateInviteCode,
  brazilToday,
  addIsoDays,
  isSubscriptionWritable,
  hasCompleteAccess,
  safeDisplayName,
  safeWorkshopName,
  safePersonName,
} from "../src/domain.js";

test("normalizes Brazilian phone and checks DDD/length", () => {
  assert.equal(normalizePhone("(11) 98765-4321"), "11987654321");
  assert.equal(isValidBrazilPhone("(11) 98765-4321"), true);
  assert.equal(isValidBrazilPhone("123"), false);
});

test("normalizes motorcycle plates", () => {
  assert.equal(normalizePlate("abc-1D23"), "ABC1D23");
  assert.equal(normalizePlate("abc 1234"), "ABC1234");
});

test("normalizes part code and empty to null", () => {
  assert.equal(normalizePartCode("  Filtro-01  "), "filtro-01");
  assert.equal(normalizePartCode("  "), null);
});

test("canonicalizes Gmail dots and plus aliases", () => {
  assert.equal(canonicalEmail("Jo.Ao+teste@googlemail.com"), "joao@gmail.com");
  assert.equal(canonicalEmail(" Name+tag@Example.com "), "name@example.com");
});

test("detects disposable domains and invalid email", () => {
  assert.equal(isDisposableEmail("abc@mailinator.com"), true);
  assert.equal(isDisposableEmail("name@example.com"), false);
  assert.equal(isDisposableEmail("invalid"), true);
});

test("produces stable 64-character hashes and separate email/phone keys", () => {
  assert.equal(sha256("abc").length, 64);
  const a = trialIdentityHashes("joao@gmail.com", "(11)98765-4321");
  const b = trialIdentityHashes("jo.ao+xyz@googlemail.com", "11987654321");
  assert.deepEqual(a, b);
  assert.notEqual(a.emailHash, a.phoneHash);
});

test("creates ten lowercase base32 invitation characters", () => {
  const code = generateInviteCode();
  assert.match(code, /^[abcdefghjkmnpqrstuvwxyz123456789]{10}$/);
});

test("calculates Brazilian date and 14-day trial", () => {
  assert.match(brazilToday(new Date("2026-12-07T14:00:00.000Z")), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(addIsoDays("2026-12-07", 13), "2026-12-20");
});

test("subscription write rules respect status and trial date", () => {
  assert.equal(isSubscriptionWritable("ativo", null, "2026-12-07"), true);
  assert.equal(isSubscriptionWritable("bloqueado", "2026-12-14", "2026-12-07"), false);
  assert.equal(isSubscriptionWritable("teste", "2026-12-07", "2026-12-07"), true);
  assert.equal(isSubscriptionWritable("teste", "2026-12-06", "2026-12-07"), false);
});

test("validates workshop and person names", () => {
  assert.equal(safeWorkshopName(" Oficina do Motor "), "Oficina do Motor");
  assert.equal(safePersonName("João Silva"), "João Silva");
  assert.equal(safeDisplayName("  João   Silva  "), "João Silva");
  assert.throws(() => safeWorkshopName("x"));
  assert.throws(() => safePersonName(""));
});

test("free trial unlocks complete access until its last day", () => {
  const today = "2026-12-22";
  assert.equal(hasCompleteAccess({ plano: "basico", status_assinatura: "teste", teste_ate: "2026-12-22" }, today), true);
  assert.equal(hasCompleteAccess({ plano: "basico", status_assinatura: "teste", teste_ate: "2026-12-21" }, today), false);
  assert.equal(hasCompleteAccess({ plano: "basico", status_assinatura: "ativo", teste_ate: "2026-12-25" }, today), true);
  assert.equal(hasCompleteAccess({ plano: "basico", status_assinatura: "ativo", teste_ate: "2026-12-21" }, today), false);
  assert.equal(hasCompleteAccess({ plano: "completo", status_assinatura: "ativo", teste_ate: null }, today), true);
  assert.equal(hasCompleteAccess({ plano: "basico", status_assinatura: "bloqueado", teste_ate: "2026-12-25" }, today), false);
});
