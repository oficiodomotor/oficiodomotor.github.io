import { ID, Query } from "node-appwrite";

const DATABASE_ID = "6b15f77b001bcdeef805";
const TABLES = Object.freeze({
  oficinas: "6b15f7d10010177bc5f2",
  usuarios: "6b15fa920020e0a77f84",
  ordens_servico: "6b15fc450003d4ba9d5c",
  pecas: "6b15fe470024021d7470",
  movimentacoes_estoque: "om_mov_estoque",
  os_historico_atribuicao: "om_os_atribuicao",
  os_observacoes: "om_os_observacoes",
});

function fail(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}

function requiredString(value, label, max = 255) {
  const result = String(value ?? "").trim();
  if (!result) fail(422, "validation_error", label + " é obrigatório.");
  if (result.length > max) fail(422, "validation_error", label + " excede o limite permitido.");
  return result;
}

function officeWriteCheck(profile) {
  if (!profile.podeGravar) {
    fail(423, "subscription_read_only", "A assinatura está bloqueada ou o teste grátis venceu. Os dados continuam disponíveis para consulta.");
  }
}

function ownerCheck(profile) {
  if (profile.user.papel !== "dono") {
    fail(403, "owner_required", "Somente o dono da oficina pode acessar esse recurso.");
  }
}

async function getRow(tables, tableId, rowId) {
  try {
    return await tables.getRow({ databaseId: DATABASE_ID, tableId, rowId });
  } catch (error) {
    if (Number(error?.code) === 404 || error?.type === "row_not_found") return null;
    throw error;
  }
}

async function getOwned(tables, tableId, rowId, officeId) {
  const row = await getRow(tables, tableId, rowId);
  if (!row || row.oficina_id !== officeId) {
    fail(404, "not_found", "Registro não encontrado.");
  }
  return row;
}

async function listRows(tables, tableId, officeId, extra = [], limit = 100) {
  const result = await tables.listRows({
    databaseId: DATABASE_ID,
    tableId,
    queries: [
      Query.equal("oficina_id", officeId),
      ...extra,
      Query.limit(limit),
    ],
    total: false,
  });
  return result.rows;
}

async function commit(tables, operations) {
  const tx = await tables.createTransaction({ ttl: 60 });
  try {
    await tables.createOperations({ transactionId: tx.$id, operations });
    await tables.updateTransaction({ transactionId: tx.$id, commit: true });
  } catch (error) {
    try {
      const current = await tables.getTransaction({ transactionId: tx.$id });
      if (current.status === "pending") {
        await tables.updateTransaction({ transactionId: tx.$id, rollback: true });
      }
    } catch {
      // Preserve the original failure; Appwrite expires abandoned transactions.
    }
    throw error;
  }
}

function create(tableId, rowId, data) {
  return { action: "create", databaseId: DATABASE_ID, tableId, rowId, data };
}

function update(tableId, rowId, data) {
  return { action: "update", databaseId: DATABASE_ID, tableId, rowId, data };
}

function decodePath(req) {
  return String(req.path ?? "/").split("?")[0].replace(/\/+$/, "") || "/";
}

export function isKnownOperationPath(method, path) {
  const parts = decodePath({ path }).split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "orders" && parts.length === 3) {
    if (parts[2] === "assignment" && method === "POST") return true;
    if (parts[2] === "assignment-history" && method === "GET") return true;
    if (parts[2] === "observations" && ["GET", "POST"].includes(method)) return true;
  }
  if (parts[0] === "parts" && parts.length === 3) {
    if (parts[2] === "stock-adjustments" && method === "POST") return true;
    if (parts[2] === "stock-history" && method === "GET") return true;
  }
  return false;
}

export async function handleOperationRoute({ req, res, tables, profile, json }) {
  const method = String(req.method ?? "GET").toUpperCase();
  const path = decodePath(req);
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const officeId = profile.oficina.id;
  const body = req.bodyJson && typeof req.bodyJson === "object" && !Array.isArray(req.bodyJson)
    ? req.bodyJson
    : typeof req.bodyText === "string" && req.bodyText
      ? JSON.parse(req.bodyText)
      : {};

  if (parts[0] === "orders" && parts[2] === "assignment" && method === "POST") {
    officeWriteCheck(profile);
    ownerCheck(profile);
    const order = await getOwned(tables, TABLES.ordens_servico, parts[1], officeId);
    const employeeId = body.funcionario_id
      ? requiredString(body.funcionario_id, "Funcionário", 36)
      : null;
    if (employeeId) {
      const employee = await getOwned(tables, TABLES.usuarios, employeeId, officeId);
      if (!["funcionario", "mecanico"].includes(employee.papel)) {
        fail(422, "invalid_employee", "O usuário selecionado não é um funcionário desta oficina.");
      }
    }
    if ((order.mecanico_id ?? null) === employeeId) {
      return json(res, req, { ok: true, changed: false, funcionario_id: employeeId });
    }
    const now = new Date().toISOString();
    await commit(tables, [
      update(TABLES.ordens_servico, order.$id, { mecanico_id: employeeId }),
      create(TABLES.os_historico_atribuicao, ID.unique(), {
        oficina_id: officeId,
        os_id: order.$id,
        funcionario_id: employeeId,
        atribuido_por: profile.user.id,
        criado_em: now,
      }),
    ]);
    return json(res, req, { ok: true, changed: true, funcionario_id: employeeId });
  }

  if (parts[0] === "orders" && parts[2] === "assignment-history" && method === "GET") {
    ownerCheck(profile);
    const order = await getOwned(tables, TABLES.ordens_servico, parts[1], officeId);
    const history = await listRows(tables, TABLES.os_historico_atribuicao, officeId, [
      Query.equal("os_id", order.$id),
      Query.orderDesc("criado_em"),
    ]);
    const userIds = [...new Set(history.flatMap((item) =>
      [item.funcionario_id, item.atribuido_por].filter(Boolean),
    ))];
    const users = await Promise.all(userIds.map((id) => getRow(tables, TABLES.usuarios, id)));
    const names = new Map(users.filter(Boolean).map((user) => [user.$id, user.nome]));
    return json(res, req, {
      ok: true,
      data: history.map((item) => ({
        ...item,
        funcionario_nome: names.get(item.funcionario_id) ?? null,
        atribuido_por_nome: names.get(item.atribuido_por) ?? null,
      })),
    });
  }

  if (parts[0] === "orders" && parts[2] === "observations" && ["GET", "POST"].includes(method)) {
    const order = await getOwned(tables, TABLES.ordens_servico, parts[1], officeId);
    if (
      profile.user.papel !== "dono" &&
      (profile.user.papel !== "mecanico" || order.mecanico_id !== profile.user.id)
    ) {
      fail(404, "not_found", "Registro não encontrado.");
    }
    if (method === "GET") {
      const observations = await listRows(tables, TABLES.os_observacoes, officeId, [
        Query.equal("os_id", order.$id),
        Query.orderAsc("criado_em"),
      ]);
      const authors = await Promise.all([...new Set(observations.map((item) => item.autor_id))]
        .map((id) => getRow(tables, TABLES.usuarios, id)));
      const names = new Map(authors.filter(Boolean).map((user) => [user.$id, user.nome]));
      return json(res, req, {
        ok: true,
        data: observations.map((item) => ({
          ...item,
          autor_nome: names.get(item.autor_id) ?? null,
        })),
      });
    }
    officeWriteCheck(profile);
    const texto = requiredString(body.texto, "Observação", 2000);
    await tables.createRow({
      databaseId: DATABASE_ID,
      tableId: TABLES.os_observacoes,
      rowId: ID.unique(),
      data: {
        oficina_id: officeId,
        os_id: order.$id,
        autor_id: profile.user.id,
        texto,
        criado_em: new Date().toISOString(),
      },
    });
    return json(res, req, { ok: true }, 201);
  }

  if (parts[0] === "parts" && parts[2] === "stock-adjustments" && method === "POST") {
    officeWriteCheck(profile);
    ownerCheck(profile);
    const part = await getOwned(tables, TABLES.pecas, parts[1], officeId);
    const next = Number(body.nova_quantidade);
    if (!Number.isSafeInteger(next) || next < 0) {
      fail(422, "invalid_stock_quantity", "A quantidade deve ser um número inteiro igual ou maior que zero.");
    }
    const reason = requiredString(body.motivo, "Motivo", 500);
    if (reason.length < 5) fail(422, "invalid_stock_reason", "Explique o motivo do ajuste (mínimo de 5 caracteres).");
    const previous = Number(part.quantidade_estoque ?? 0);
    if (!Number.isSafeInteger(previous) || previous < 0) {
      fail(409, "invalid_stock_balance", "O saldo atual da peça precisa ser revisado.");
    }
    const delta = next - previous;
    if (delta === 0) return json(res, req, { ok: true, changed: false, quantidade_estoque: previous });
    const now = new Date().toISOString();
    await commit(tables, [
      update(TABLES.pecas, part.$id, { quantidade_estoque: next }),
      create(TABLES.movimentacoes_estoque, ID.unique(), {
        oficina_id: officeId,
        peca_id: part.$id,
        os_id: null,
        responsavel_id: profile.user.id,
        origem: "ajuste_manual",
        quantidade_delta: delta,
        saldo_anterior: previous,
        saldo_posterior: next,
        motivo: reason,
        criado_em: now,
      }),
    ]);
    return json(res, req, { ok: true, changed: true, quantidade_estoque: next });
  }

  if (parts[0] === "parts" && parts[2] === "stock-history" && method === "GET") {
    ownerCheck(profile);
    const part = await getOwned(tables, TABLES.pecas, parts[1], officeId);
    const history = await listRows(tables, TABLES.movimentacoes_estoque, officeId, [
      Query.equal("peca_id", part.$id),
      Query.orderDesc("criado_em"),
    ], 20);
    return json(res, req, { ok: true, data: history });
  }

  return null;
}
