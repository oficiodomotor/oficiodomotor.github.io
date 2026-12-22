import { createHash, randomBytes } from "node:crypto";

const disposableDomains = new Set([
  "mailinator.com",
  "guerrillamail.com",
  "10minutemail.com",
  "tempmail.com",
  "temp-mail.org",
  "yopmail.com",
  "trashmail.com",
  "sharklasers.com",
  "getnada.com",
  "maildrop.cc",
  "dispostable.com",
  "throwawaymail.com",
  "fakeinbox.com",
  "mohmal.com",
  "emailondeck.com",
  "tempmailo.com",
  "burnermail.io",
]);

export function normalizePhone(value) {
  return String(value ?? "").replace(/\D/g, "");
}

export function isValidBrazilPhone(value) {
  return /^[1-9][1-9]9?[0-9]{8}$/.test(normalizePhone(value));
}

export function normalizePlate(value) {
  return String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function normalizePartCode(value) {
  const result = String(value ?? "").trim();
  return result ? result.toLowerCase() : null;
}

export function canonicalEmail(value) {
  const email = String(value ?? "").trim().toLowerCase();
  const at = email.lastIndexOf("@");
  if (at <= 0 || at === email.length - 1) return "";

  let local = email.slice(0, at);
  let domain = email.slice(at + 1);
  local = local.split("+", 1)[0];

  if (domain === "gmail.com" || domain === "googlemail.com") {
    domain = "gmail.com";
    local = local.replace(/\./g, "");
  }

  return local + "@" + domain;
}

export function isDisposableEmail(value) {
  const email = String(value ?? "").trim().toLowerCase();
  const at = email.lastIndexOf("@");
  if (at <= 0 || at === email.length - 1) return true;
  return disposableDomains.has(email.slice(at + 1));
}

export function sha256(value) {
  return createHash("sha256").update(String(value), "utf8").digest("hex");
}

export function trialIdentityHashes(email, phone) {
  const canonical = canonicalEmail(email);
  const digits = normalizePhone(phone);
  if (!canonical || !digits) {
    throw new TypeError("E-mail e telefone são obrigatórios para o controle de teste.");
  }
  return {
    emailHash: sha256("email:" + canonical),
    phoneHash: sha256("tel:" + digits),
  };
}

export function generateInviteCode() {
  const alphabet = "abcdefghjkmnpqrstuvwxyz123456789";
  const random = randomBytes(10);
  return Array.from(random, (byte) => alphabet[byte & 31]).join("");
}

export function brazilToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

export function addIsoDays(isoDate, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate))) {
    throw new TypeError("Data deve estar no formato YYYY-MM-DD.");
  }
  const date = new Date(isoDate + "T12:00:00.000Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function isSubscriptionWritable(status, trialUntil, today = brazilToday()) {
  if (status === "ativo") return true;
  if (status !== "teste" || !/^\d{4}-\d{2}-\d{2}$/.test(String(trialUntil ?? ""))) {
    return false;
  }
  return trialUntil >= today;
}

export function hasCompleteAccess(office, today = brazilToday()) {
  if (!office) return false;
  if (office.plano === "completo") return true;
  const trialUntil = String(office.teste_ate ?? "");
  return (
    ["teste", "ativo"].includes(office.status_assinatura) &&
    /^\d{4}-\d{2}-\d{2}$/.test(trialUntil) &&
    trialUntil >= today
  );
}

export function safeDisplayName(value, fallback = "Usuário") {
  const name = String(value ?? "").trim().replace(/\s+/g, " ");
  return (name || fallback).slice(0, 160);
}

export function safeWorkshopName(value) {
  const name = String(value ?? "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 160) {
    throw new TypeError("O nome da oficina deve ter entre 2 e 160 caracteres.");
  }
  return name;
}

export function safePersonName(value) {
  const name = String(value ?? "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 160) {
    throw new TypeError("O nome deve ter entre 2 e 160 caracteres.");
  }
  return name;
}
