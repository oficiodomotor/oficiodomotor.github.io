import { Query } from "node-appwrite";
import { GoogleDriveClient } from "./google-drive.js";
import { publicTokenStoredValues } from "./public-token.js";

const DATABASE_ID = "6b15f77b001bcdeef805";
const PUBLIC_PHOTO_ORIGINS = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "https://oficiodomotor.pages.dev",
  "https://oficiodomotor.github.io",
]);
const TABLES = {
  oficinas: "6b15f7d10010177bc5f2",
  clientes: "6b15fb2d0000897b8d30",
  motos: "6b15fbac0027176b74be",
  ordens_servico: "6b15fc450003d4ba9d5c",
  os_itens: "6b15fd1f0031a6cb60b8",
  os_fotos: "6b15fd8a00294c5f3c58",
};

function fail(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}

function validToken(token) {
  return typeof token === "string" && /^[a-f0-9]{64}$/i.test(token);
}

function parseBody(req) {
  if (
    req.bodyJson &&
    typeof req.bodyJson === "object" &&
    !Array.isArray(req.bodyJson)
  ) return req.bodyJson;

  if (!req.bodyText) return {};
  if (Buffer.byteLength(req.bodyText, "utf8") > 4096) {
    fail(413, "body_too_large", "Corpo muito grande.");
  }
  try {
    const body = JSON.parse(req.bodyText);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("invalid");
    return body;
  } catch {
    fail(400, "invalid_json", "JSON inválido.");
  }
}

async function getRow(tables, tableId, rowId) {
  try {
    return await tables.getRow({
      databaseId: DATABASE_ID,
      tableId,
      rowId,
    });
  } catch (cause) {
    if (Number(cause?.code) === 404 || cause?.type === "row_not_found") return null;
    throw cause;
  }
}

async function findOrder(tables, token) {
  const result = await tables.listRows({
    databaseId: DATABASE_ID,
    tableId: TABLES.ordens_servico,
    queries: [Query.equal("token_publico", publicTokenStoredValues(token)), Query.limit(1)],
    total: false,
  });
  return result.rows[0] ?? null;
}

function amount(row, decimalField, centsField) {
  if (row[centsField] !== undefined && row[centsField] !== null) {
    return Number(row[centsField]) / 100;
  }
  return Number(row[decimalField] || 0);
}

function quoteTokenIsActive(order, now = Date.now()) {
  const expiresAt = Date.parse(order?.token_publico_expira_em ?? "");
  return Number.isFinite(expiresAt) && expiresAt > now;
}

async function readQuote(tables, token) {
  const order = await findOrder(tables, token);
  if (!order || !quoteTokenIsActive(order)) return null;

  const [office, client, motorcycle, items, photos] = await Promise.all([
    getRow(tables, TABLES.oficinas, order.oficina_id),
    getRow(tables, TABLES.clientes, order.cliente_id),
    getRow(tables, TABLES.motos, order.moto_id),
    tables.listRows({
      databaseId: DATABASE_ID,
      tableId: TABLES.os_itens,
      queries: [
        Query.equal("oficina_id", order.oficina_id),
        Query.equal("os_id", order.$id),
        Query.orderAsc("criado_em"),
        Query.limit(100),
      ],
      total: false,
    }),
    tables.listRows({
      databaseId: DATABASE_ID,
      tableId: TABLES.os_fotos,
      queries: [
        Query.equal("oficina_id", order.oficina_id),
        Query.equal("os_id", order.$id),
        Query.equal("status_upload", "pronto"),
        Query.orderAsc("criado_em"),
        Query.limit(30),
      ],
      total: false,
    }),
  ]);

  if (!office || !client || !motorcycle) return null;

  return {
    oficina: {
      nome: office.nome,
      telefone: office.telefone ?? null,
      endereco: office.endereco ?? null,
      logo: null,
    },
    os: {
      numero: order.numero,
      status: order.status,
      valor_total: amount(order, "valor_total", "valor_total_centavos"),
      defeito_relatado: order.defeito_relatado ?? null,
      km_entrada: order.km_entrada ?? null,
      criado_em: order.criado_em,
      aprovado_em: order.aprovado_em ?? null,
    },
    cliente: client.nome,
    moto: {
      placa: motorcycle.placa,
      marca: motorcycle.marca ?? null,
      modelo: motorcycle.modelo ?? null,
    },
    veiculo: {
      tipo: motorcycle.tipo_veiculo ?? "moto",
      placa: motorcycle.placa,
      marca: motorcycle.marca ?? null,
      modelo: motorcycle.modelo ?? null,
    },
    itens: items.rows.map((item) => ({
      tipo: item.tipo,
      descricao: item.descricao,
      quantidade: item.quantidade,
      valor_unitario: amount(item, "valor_unitario", "valor_unitario_centavos"),
    })),
    fotos: (photos.rows || []).map((photo) => ({
      id: photo.$id,
      nome_arquivo: photo.nome_arquivo,
      mime_type: photo.mime_type,
      legenda: photo.legenda ?? null,
      criado_em: photo.criado_em,
    })),
  };
}


function publicImageMime(value) {
  return ["image/jpeg", "image/png", "image/webp"].includes(value)
    ? value
    : null;
}

async function readPublicPhoto(tables, order, photoId, driveFactory, req) {
  const photo = await getRow(tables, TABLES.os_fotos, photoId);
  if (
    !quoteTokenIsActive(order) ||
    !photo ||
    photo.oficina_id !== order.oficina_id ||
    photo.os_id !== order.$id ||
    photo.status_upload !== "pronto" ||
    typeof photo.drive_file_id !== "string"
  ) return null;

  const file = await driveFactory().downloadFile(photo.drive_file_id);
  const mime = publicImageMime(file.contentType);
  if (!mime || file.bytes.byteLength > 20 * 1024 * 1024) return null;

  const responseHeaders = {
    "content-type": mime,
    "content-length": String(file.bytes.byteLength),
    "cache-control": "private, no-store, max-age=0",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
  };
  const origin = req.headers?.origin;
  if (origin && PUBLIC_PHOTO_ORIGINS.has(origin)) {
    responseHeaders["access-control-allow-origin"] = origin;
    responseHeaders.vary = "Origin";
  }
  return new Response(file.bytes, {
    status: 200,
    headers: responseHeaders,
  });
}

export async function respondQuote(tables, token, approve) {
  const current = await findOrder(tables, token);
  if (!current || !quoteTokenIsActive(current)) return "nao_encontrado";
  const data = {
    status: approve ? "aprovado" : "cancelado",
    ...(approve ? { aprovado_em: new Date().toISOString() } : {}),
  };

  // This database-side conditional update makes the first answer win,
  // including when two customers submit simultaneously.
  const updated = await tables.updateRows({
    databaseId: DATABASE_ID,
    tableId: TABLES.ordens_servico,
    data,
    queries: [
      Query.equal("token_publico", publicTokenStoredValues(token)),
      Query.greaterThan("token_publico_expira_em", new Date().toISOString()),
      Query.equal("status", ["orcamento", "aguardando_aprovacao"]),
    ],
  });

  if (Number(updated.total || 0) > 0 || (updated.rows || []).length > 0) {
    return approve ? "aprovado" : "recusado";
  }

  const existing = await findOrder(tables, token);
  return existing ? "ja_respondido" : "nao_encontrado";
}

export async function handlePublicQuote({
  req,
  res,
  tables,
  json,
  driveFactory = () => new GoogleDriveClient(),
}) {
  const method = String(req.method ?? "GET").toUpperCase();
  const path = String(req.path ?? "/").split("?")[0].replace(/\/+$/, "") || "/";
  const parts = path.split("/").filter(Boolean).map((part) => decodeURIComponent(part));

  if (parts[0] !== "quote" || ![2, 3, 4].includes(parts.length)) {
    return json(res, req, { ok: false, error: "not_found" }, 404);
  }

  const token = parts[1];
  if (!validToken(token)) {
    return json(res, req, { error: "quote_not_found" }, 404);
  }

  if (method === "GET" && parts.length === 2) {
    const quote = await readQuote(tables, token);
    if (!quote) return json(res, req, { error: "quote_not_found" }, 404);
    return json(res, req, { data: quote });
  }

  if (
    method === "GET" &&
    parts.length === 4 &&
    parts[2] === "photos"
  ) {
    const order = await findOrder(tables, token);
    if (!order || !quoteTokenIsActive(order)) return json(res, req, { error: "quote_not_found" }, 404);
    const response = await readPublicPhoto(
      tables,
      order,
      parts[3],
      driveFactory,
      req,
    );
    if (!response) return json(res, req, { error: "photo_not_found" }, 404);
    return response;
  }

  if (method === "POST" && parts.length === 3 && parts[2] === "respond") {
    const body = parseBody(req);
    const approve = body.p_aprovar ?? body.approve;
    if (typeof approve !== "boolean") {
      fail(422, "invalid_response", "Informe se o orçamento será aprovado ou recusado.");
    }
    const result = await respondQuote(tables, token, approve);
    if (result === "nao_encontrado") {
      return json(res, req, { data: result }, 404);
    }
    return json(res, req, { data: result });
  }

  return json(res, req, { ok: false, error: "not_found" }, 404);
}
