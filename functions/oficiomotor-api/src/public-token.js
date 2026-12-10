// Token público de orçamento: o link carrega o token em claro, mas o banco
// guarda só o hash SHA-256 dele (prefixo "sha256:" + base64url = 50 chars,
// cabe no campo token_publico existente, sem migração de schema).
// Vazamento do banco não revela link utilizável: apresentar o valor
// guardado não passa na validação de formato do token nem casa com o
// hash recalculado a partir dele.
//
// Leitura dual temporária: links emitidos antes desta mudança têm o token
// em claro (hex) gravado e continuam válidos até expirarem (30 dias) ou
// até a oficina gerar um novo link, que substitui o valor pelo hash.
import { createHash } from "node:crypto";

export function hashPublicToken(token) {
  return "sha256:" + createHash("sha256")
    .update(String(token).toLowerCase(), "utf8")
    .digest("base64url");
}

// Valores aceitos no campo token_publico para o token apresentado:
// o hash (links novos) ou o próprio token (links antigos, em claro).
export function publicTokenStoredValues(token) {
  const normalized = String(token).toLowerCase();
  return [hashPublicToken(normalized), normalized];
}
