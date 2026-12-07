import { ID, Query } from "node-appwrite";

const DATABASE_ID = "6b15f77b001bcdeef805";
const TABLES = Object.freeze({
  notificacoes_cobranca: "om_notificacoes",
  oficina_funcionalidades: "om_funcionalidades",
  solicitacoes_melhorias: "om_solicitacoes",
});

function fail(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}

function ownerCheck(profile) {
  if (profile.user.papel !== "dono") {
    fail(403, "owner_required", "Somente o dono da oficina pode acessar esse recurso.");
  }
}

function required(value, label, min, max) {
  const text = String(value ?? "").trim();
  if (text.length < min || text.length > max) {
    fail(422, "validation_error", label + " deve ter entre " + min + " e " + max + " caracteres.");
  }
  return text;
}

export function isKnownSupportPath(method, path) {
  const parts = String(path ?? "/").split("?")[0].replace(/\/+$/, "").split("/").filter(Boolean);
  if (parts.length === 2 && parts[0] === "notifications" && method === "PATCH") return true;
  if (parts.length === 1 && parts[0] === "notifications" && method === "GET") return true;
  if (parts.length === 2 && parts[0] === "workshop" && parts[1] === "features" && method === "GET") return true;
  if (parts.length === 2 && parts[0] === "support" && parts[1] === "requests" && ["GET", "POST"].includes(method)) return true;
  return false;
}

export async function handleSupportRoute({ req, res, tables, profile, json }) {
  const method = String(req.method ?? "GET").toUpperCase();
  const parts = String(req.path ?? "/").split("?")[0].replace(/\/+$/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const officeId = profile.oficina.id;
  const body = req.bodyJson && typeof req.bodyJson === "object" && !Array.isArray(req.bodyJson)
    ? req.bodyJson
    : typeof req.bodyText === "string" && req.bodyText
      ? JSON.parse(req.bodyText)
      : {};

  if (parts[0] === "workshop" && parts[1] === "features" && method === "GET") {
    const result = await tables.listRows({
      databaseId: DATABASE_ID,
      tableId: TABLES.oficina_funcionalidades,
      queries: [Query.equal("oficina_id", officeId), Query.limit(100)],
      total: false,
    });
    return json(res, req, { ok: true, data: result.rows });
  }

  if (parts[0] === "notifications" && method === "GET") {
    ownerCheck(profile);
    const result = await tables.listRows({
      databaseId: DATABASE_ID,
      tableId: TABLES.notificacoes_cobranca,
      queries: [
        Query.equal("oficina_id", officeId),
        Query.orderDesc("criado_em"),
        Query.limit(100),
      ],
      total: false,
    });
    return json(res, req, { ok: true, data: result.rows });
  }

  if (parts[0] === "notifications" && parts.length === 2 && method === "PATCH") {
    ownerCheck(profile);
    const notification = await tables.getRow({
      databaseId: DATABASE_ID,
      tableId: TABLES.notificacoes_cobranca,
      rowId: parts[1],
    }).catch((error) => {
      if (Number(error?.code) === 404 || error?.type === "row_not_found") return null;
      throw error;
    });
    if (!notification || notification.oficina_id !== officeId) {
      fail(404, "not_found", "Notificação não encontrada.");
    }
    const now = new Date().toISOString();
    await tables.updateRow({
      databaseId: DATABASE_ID,
      tableId: TABLES.notificacoes_cobranca,
      rowId: notification.$id,
      data: { lida_em: body.lida === false ? null : now },
    });
    return json(res, req, { ok: true, lida_em: body.lida === false ? null : now });
  }

  if (parts[0] === "support" && parts[1] === "requests" && method === "GET") {
    ownerCheck(profile);
    const result = await tables.listRows({
      databaseId: DATABASE_ID,
      tableId: TABLES.solicitacoes_melhorias,
      queries: [
        Query.equal("oficina_id", officeId),
        Query.orderDesc("criado_em"),
        Query.limit(100),
      ],
      total: false,
    });
    return json(res, req, { ok: true, data: result.rows });
  }

  if (parts[0] === "support" && parts[1] === "requests" && method === "POST") {
    ownerCheck(profile);
    const categoria = String(body.categoria ?? "melhoria");
    const escopo = String(body.escopo ?? "exclusivo");
    if (!["melhoria", "correcao", "duvida"].includes(categoria)) {
      fail(422, "invalid_category", "Categoria de solicitação inválida.");
    }
    if (!["exclusivo", "geral"].includes(escopo)) {
      fail(422, "invalid_scope", "Escopo da solicitação inválido.");
    }
    const titulo = required(body.titulo, "Título", 4, 120);
    const descricao = required(body.descricao, "Descrição", 10, 4000);
    const now = new Date().toISOString();
    const row = await tables.createRow({
      databaseId: DATABASE_ID,
      tableId: TABLES.solicitacoes_melhorias,
      rowId: ID.unique(),
      data: {
        oficina_id: officeId,
        criado_por: profile.user.id,
        categoria,
        escopo,
        titulo,
        descricao,
        status: "pendente",
        valor_estimado_centavos: null,
        resposta_admin: null,
        criado_em: now,
        atualizado_em: now,
      },
    });
    return json(res, req, { ok: true, data: row }, 201);
  }

  return null;
}
