// Expiração da senha temporária de funcionário.
//
// A senha temporária (código gerado pelo dono na criação ou na redefinição
// do acesso) vale por 7 dias a partir da emissão. O instante da emissão é
// gravado na linha do usuário em `senha_temporaria_emitida_em` (coluna
// datetime anulável da tabela de usuários). Contas legadas, emitidas antes
// deste registro existir, não têm o campo e NÃO são bloqueadas
// retroativamente: sem registro de emissão, a senha temporária segue o
// fluxo antigo (troca obrigatória no primeiro acesso, sem prazo).
//
// A troca da senha pelo funcionário limpa o registro junto com
// `precisa_trocar_senha`, encerrando a temporariedade.
//
// Enquanto a coluna não existir no Appwrite, as escritas tentam gravar o
// campo e, se o banco recusar por atributo desconhecido, repetem sem ele
// (ver writeRowWithIssuedAt em employees.js): nada quebra, apenas a
// expiração ainda não é registrada para senhas emitidas nesse intervalo.

export const TEMP_PASSWORD_TTL_DAYS = 7;
const TEMP_PASSWORD_TTL_MS = TEMP_PASSWORD_TTL_DAYS * 24 * 60 * 60 * 1000;

export const TEMP_PASSWORD_EXPIRED_MESSAGE =
  "Sua senha temporária expirou. Peça ao dono da oficina para gerar uma nova senha temporária.";

// Instante em que a senha temporária emitida em `issuedAt` expira (ISO),
// ou null quando não há registro de emissão válido (conta legada).
export function tempPasswordExpiresAt(issuedAt) {
  const issued = Date.parse(String(issuedAt ?? ""));
  if (!Number.isFinite(issued)) return null;
  return new Date(issued + TEMP_PASSWORD_TTL_MS).toISOString();
}

// Estado da senha temporária de uma linha de usuário (ou perfil com os
// mesmos campos): { expira_em, expirada }. Sem troca pendente ou sem
// registro de emissão, nunca está expirada.
export function tempPasswordState(row, now = new Date()) {
  if (!row || row.precisa_trocar_senha !== true) {
    return { expira_em: null, expirada: false };
  }
  const expiraEm = tempPasswordExpiresAt(row.senha_temporaria_emitida_em);
  if (!expiraEm) return { expira_em: null, expirada: false };
  return { expira_em: expiraEm, expirada: Date.parse(expiraEm) <= now.getTime() };
}

// Verdadeiro quando a escrita falhou porque a coluna
// `senha_temporaria_emitida_em` ainda não existe na tabela de usuários.
export function isMissingIssuedAtAttribute(error) {
  const message = String(error?.message ?? "");
  if (!message.includes("senha_temporaria_emitida_em")) return false;
  return (
    /unknown attribute/i.test(message) ||
    String(error?.type ?? "").includes("invalid_structure")
  );
}
