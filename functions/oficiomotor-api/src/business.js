import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { ID, Query } from "node-appwrite";
import {
  normalizePhone,
  normalizePlate,
  normalizePartCode,
  isSubscriptionWritable,
  hasCompleteAccess,
  brazilToday,
} from "./domain.js";
import { tempPasswordState } from "./temp-password.js";
import { hashPublicToken } from "./public-token.js";

const DB = "6b15f77b001bcdeef805";
const T = Object.freeze({
  oficinas: "6b15f7d10010177bc5f2",
  usuarios: "6b15fa920020e0a77f84",
  clientes: "6b15fb2d0000897b8d30",
  motos: "6b15fbac0027176b74be",
  ordens_servico: "6b15fc450003d4ba9d5c",
  os_itens: "6b15fd1f0031a6cb60b8",
  os_fotos: "6b15fd8a00294c5f3c58",
  servicos_catalogo: "6b15fdfe003607758217",
  pecas: "6b15fe470024021d7470",
  lembretes: "6b15fea9000ae9d49427",
  financeiro: "6b15ff060016d67aefed",
  movimentacoes_estoque: "om_mov_estoque",
  os_historico_atribuicao: "om_os_atribuicao",
  os_observacoes: "om_os_observacoes",
});

const ORDER_STATUSES = new Set([
  "orcamento",
  "aguardando_aprovacao",
  "aprovado",
  "em_andamento",
  "pronto",
  "entregue",
  "cancelado",
]);

const REMINDER_TYPES = new Set(["oleo", "revisao", "pneu", "outro"]);
const FINANCE_TYPES = new Set(["entrada", "saida"]);

function fail(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}

function requiredString(value, label, max = 255) {
  const result = String(value ?? "").trim();
  if (!result) fail(422, "validation_error", label + " é obrigatório.");
  if (result.length > max) fail(422, "validation_error", label + " excede o limite.");
  return result;
}

function optionalString(value, max = 2000) {
  const result = String(value ?? "").trim();
  if (!result) return null;
  if (result.length > max) fail(422, "validation_error", "Texto excede o limite permitido.");
  return result;
}

function optionalInteger(value, label, min = 0, max = 2147483647) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    fail(422, "validation_error", label + " inválido.");
  }
  return number;
}

function moneyToCents(value, label = "Valor") {
  const number = typeof value === "number"
    ? value
    : Number(String(value ?? "").replace(",", "."));
  if (!Number.isFinite(number) || number < 0 || number > 99999999.99) {
    fail(422, "validation_error", label + " inválido.");
  }
  return Math.round(number * 100);
}

function centsToMoney(cents) {
  return (Number(cents || 0) / 100).toFixed(2);
}

function normalizeMoneyRow(row, fields) {
  const result = { ...row };
  for (const [decimalField, centsField] of fields) {
    if (result[centsField] !== undefined) {
      result[decimalField] = Number(result[centsField]) / 100;
    } else if (result[decimalField] !== undefined) {
      result[decimalField] = Number(result[decimalField] || 0);
    }
  }
  return result;
}

// O token/hash do link público nunca sai em respostas de lista, detalhe ou
// status: o link em claro só é devolvido no momento em que é gerado.
function withoutPublicToken(row) {
  if (!row || typeof row !== "object") return row;
  const { token_publico: _ignored, ...rest } = row;
  return rest;
}

function normalizeClient(row) {
  return {
    ...row,
    telefone: normalizePhone(row.telefone) || null,
    observacoes: optionalString(row.observacoes, 4000),
  };
}

function normalizeMotorcycle(row) {
  const plate = normalizePlate(row.placa);
  if (!/^[A-Z0-9]{5,8}$/.test(plate)) {
    fail(422, "invalid_plate", "Informe uma placa válida.");
  }
  const vehicleType = String(row.tipo_veiculo ?? "moto");
  if (!["moto", "carro"].includes(vehicleType)) {
    fail(422, "invalid_vehicle_type", "Tipo de veículo inválido.");
  }
  return {
    ...row,
    placa: plate,
    tipo_veiculo: vehicleType,
    marca: optionalString(row.marca, 80),
    modelo: optionalString(row.modelo, 120),
    cor: optionalString(row.cor, 60),
    ano: optionalInteger(row.ano, "Ano", 1885, 2100),
    km_atual: optionalInteger(row.km_atual, "Quilometragem"),
  };
}

function getRouteQuery(req, key) {
  const value = req.query?.[key];
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function parseBody(req) {
  if (
    typeof req.bodyText === "string" &&
    Buffer.byteLength(req.bodyText, "utf8") > 2 * 1024 * 1024
  ) {
    fail(413, "body_too_large", "Corpo da solicitação muito grande.");
  }
  if (
    req.bodyJson &&
    typeof req.bodyJson === "object" &&
    !Array.isArray(req.bodyJson)
  ) return req.bodyJson;

  if (typeof req.bodyText !== "string" || req.bodyText.length === 0) return {};
  let parsed;
  try {
    parsed = JSON.parse(req.bodyText);
  } catch {
    fail(400, "invalid_json", "JSON inválido.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    fail(400, "invalid_json", "O corpo deve ser um objeto JSON.");
  }
  return parsed;
}

async function listRows(tables, tableId, officeId, extraQueries = []) {
  const result = [];
  const pageSize = 100;
  const scopedExtraQueries = extraQueries.filter((query) => {
    try {
      const parsed = JSON.parse(query);
      return parsed.method !== "limit" && parsed.method !== "offset";
    } catch {
      return true;
    }
  });
  for (let offset = 0; offset < 5000; offset += pageSize) {
    const page = await tables.listRows({
      databaseId: DB,
      tableId,
      queries: [
        Query.equal("oficina_id", officeId),
        ...scopedExtraQueries,
        Query.limit(pageSize),
        Query.offset(offset),
      ],
      total: false,
    });
    result.push(...page.rows);
    if (page.rows.length < pageSize) break;
  }
  return result;
}

async function getRow(tables, tableId, rowId) {
  try {
    return await tables.getRow({
      databaseId: DB,
      tableId,
      rowId,
    });
  } catch (error) {
    if (Number(error?.code) === 404 || error?.type === "row_not_found") return null;
    throw error;
  }
}

async function getOwned(tables, tableKey, rowId, officeId) {
  const row = await getRow(tables, T[tableKey], rowId);
  if (!row || row.oficina_id !== officeId) {
    fail(404, "not_found", "Registro não encontrado.");
  }
  return row;
}

async function startTransaction(tables, operations) {
  const tx = await tables.createTransaction({ ttl: 60 });
  try {
    await tables.createOperations({
      transactionId: tx.$id,
      operations,
    });
    await tables.updateTransaction({
      transactionId: tx.$id,
      commit: true,
    });
    return tx.$id;
  } catch (error) {
    try {
      const current = await tables.getTransaction({ transactionId: tx.$id });
      if (current.status === "pending") {
        await tables.updateTransaction({
          transactionId: tx.$id,
          rollback: true,
        });
      }
    } catch {
      // Keep original error; expired transactions are rolled back by Appwrite.
    }
    throw error;
  }
}

function createOperation(tableKey, rowId, data) {
  return {
    action: "create",
    databaseId: DB,
    tableId: T[tableKey],
    rowId,
    data,
  };
}

function updateOperation(tableKey, rowId, data) {
  return {
    action: "update",
    databaseId: DB,
    tableId: T[tableKey],
    rowId,
    data,
  };
}

function deleteOperation(tableKey, rowId) {
  return {
    action: "delete",
    databaseId: DB,
    tableId: T[tableKey],
    rowId,
  };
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

function completePlanCheck(profile, resource) {
  if (!hasCompleteAccess(profile.oficina)) {
    fail(
      403,
      "complete_plan_required",
      resource + " faz parte do Plano Completo. Faça upgrade para usar este recurso.",
    );
  }
}

async function getOffice(tables, officeId) {
  const office = await getRow(tables, T.oficinas, officeId);
  if (!office) fail(404, "workshop_not_found", "Oficina não encontrada.");
  return office;
}

async function listClients(tables, profile) {
  const officeId = profile.oficina.id;
  const [allClients, allMotorcycles, assignedOrders] = await Promise.all([
    listRows(tables, T.clientes, officeId, [Query.orderAsc("nome")]),
    listRows(tables, T.motos, officeId, [Query.orderAsc("criado_em")]),
    profile.user.papel === "mecanico"
      ? listRows(tables, T.ordens_servico, officeId, [Query.equal("mecanico_id", profile.user.id)])
      : Promise.resolve(null),
  ]);
  const allowedClients = assignedOrders
    ? new Set(assignedOrders.map((order) => order.cliente_id))
    : null;
  const allowedMotorcycles = assignedOrders
    ? new Set(assignedOrders.map((order) => order.moto_id))
    : null;
  const clients = allowedClients
    ? allClients.filter((client) => allowedClients.has(client.$id))
    : allClients;
  const motorcycles = allowedMotorcycles
    ? allMotorcycles.filter((moto) => allowedMotorcycles.has(moto.$id))
    : allMotorcycles;
  const grouped = new Map();
  for (const motorcycle of motorcycles) {
    const list = grouped.get(motorcycle.cliente_id) || [];
    list.push(motorcycle);
    grouped.set(motorcycle.cliente_id, list);
  }
  return clients.map((client) => ({
    ...client,
    motos: grouped.get(client.$id) || [],
  }));
}

async function saveClient(tables, profile, body, id = null) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  const nome = requiredString(body.nome, "Nome do cliente", 160);
  const telefone = normalizePhone(body.telefone) || null;
  const observacoes = optionalString(body.observacoes, 4000);

  if (id) {
    await getOwned(tables, "clientes", id, profile.oficina.id);
    const result = await tables.updateRow({
      databaseId: DB,
      tableId: T.clientes,
      rowId: id,
      data: { nome, telefone, observacoes },
    });
    return result;
  }

  const rowId = ID.unique();
  return tables.createRow({
    databaseId: DB,
    tableId: T.clientes,
    rowId,
    data: {
      oficina_id: profile.oficina.id,
      nome,
      telefone,
      observacoes,
      criado_em: new Date().toISOString(),
    },
  });
}

async function deleteClient(tables, profile, clientId) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  const client = await getOwned(tables, "clientes", clientId, profile.oficina.id);
  const orders = await listRows(tables, T.ordens_servico, profile.oficina.id, [
    Query.equal("cliente_id", clientId),
    Query.limit(1),
  ]);
  if (orders.length) {
    fail(409, "client_has_orders", "Não é possível remover um cliente que possui ordens de serviço.");
  }
  const motorcycles = await listRows(tables, T.motos, profile.oficina.id, [
    Query.equal("cliente_id", clientId),
  ]);
  const operations = [];
  for (const motorcycle of motorcycles) {
    const reminders = await listRows(tables, T.lembretes, profile.oficina.id, [
      Query.equal("moto_id", motorcycle.$id),
    ]);
    for (const reminder of reminders) {
      operations.push(deleteOperation("lembretes", reminder.$id));
    }
    operations.push(deleteOperation("motos", motorcycle.$id));
  }
  operations.push(deleteOperation("clientes", client.$id));
  await startTransaction(tables, operations);
}

async function listMotorcycles(tables, officeId, clientId = null, mechanicId = null) {
  const queries = [Query.orderAsc("placa")];
  if (clientId) queries.push(Query.equal("cliente_id", clientId));
  const [allMotorcycles, clients, assignedOrders] = await Promise.all([
    listRows(tables, T.motos, officeId, queries),
    listRows(tables, T.clientes, officeId),
    mechanicId
      ? listRows(tables, T.ordens_servico, officeId, [Query.equal("mecanico_id", mechanicId)])
      : Promise.resolve(null),
  ]);
  const allowed = assignedOrders ? new Set(assignedOrders.map((order) => order.moto_id)) : null;
  const motorcycles = allowed
    ? allMotorcycles.filter((moto) => allowed.has(moto.$id))
    : allMotorcycles;
  const clientMap = new Map(clients.map((client) => [client.$id, client]));
  return motorcycles.map((moto) => ({
    ...moto,
    clientes: clientMap.has(moto.cliente_id)
      ? { nome: clientMap.get(moto.cliente_id).nome }
      : null,
  }));
}

async function saveMotorcycle(tables, profile, body, id = null) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  const clienteId = requiredString(body.cliente_id, "Cliente", 36);
  await getOwned(tables, "clientes", clienteId, profile.oficina.id);
  const data = normalizeMotorcycle(body);
  const serviceType = profile.oficina.tipo_atendimento ?? "moto";
  if (serviceType !== "ambos" && serviceType !== data.tipo_veiculo) {
    fail(422, "vehicle_type_not_supported", "O tipo de veículo não é atendido por esta oficina.");
  }
  if (id) {
    await getOwned(tables, "motos", id, profile.oficina.id);
    return tables.updateRow({
      databaseId: DB,
      tableId: T.motos,
      rowId: id,
      data: {
        cliente_id: clienteId,
        placa: data.placa,
        tipo_veiculo: data.tipo_veiculo,
        marca: data.marca,
        modelo: data.modelo,
        ano: data.ano,
        cor: data.cor,
        km_atual: data.km_atual,
      },
    });
  }
  return tables.createRow({
    databaseId: DB,
    tableId: T.motos,
    rowId: ID.unique(),
    data: {
      oficina_id: profile.oficina.id,
      cliente_id: clienteId,
      placa: data.placa,
      tipo_veiculo: data.tipo_veiculo,
      marca: data.marca,
      modelo: data.modelo,
      ano: data.ano,
      cor: data.cor,
      km_atual: data.km_atual,
      criado_em: new Date().toISOString(),
    },
  });
}

async function deleteMotorcycle(tables, profile, motorcycleId) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  const motorcycle = await getOwned(tables, "motos", motorcycleId, profile.oficina.id);
  const orders = await listRows(tables, T.ordens_servico, profile.oficina.id, [
    Query.equal("moto_id", motorcycleId),
    Query.limit(1),
  ]);
  if (orders.length) {
    fail(409, "motorcycle_has_orders", "Não é possível remover uma moto que possui ordens de serviço.");
  }
  const reminders = await listRows(tables, T.lembretes, profile.oficina.id, [
    Query.equal("moto_id", motorcycleId),
  ]);
  const operations = reminders.map((reminder) =>
    deleteOperation("lembretes", reminder.$id),
  );
  operations.push(deleteOperation("motos", motorcycle.$id));
  await startTransaction(tables, operations);
}

async function listCatalog(tables, tableKey, officeId) {
  const result = await listRows(tables, T[tableKey], officeId, [Query.orderAsc("nome")]);
  return result.map((row) => {
    if (tableKey === "servicos_catalogo") {
      return normalizeMoneyRow(row, [["valor_padrao", "valor_padrao_centavos"]]);
    }
    if (tableKey === "pecas") {
      return normalizeMoneyRow(row, [["preco_venda", "preco_venda_centavos"]]);
    }
    return row;
  });
}

async function saveService(tables, profile, body, id = null) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  const nome = requiredString(body.nome, "Nome do serviço", 160);
  const value = moneyToCents(body.valor_padrao ?? 0, "Valor padrão");
  const data = {
    nome,
    valor_padrao: centsToMoney(value),
    valor_padrao_centavos: value,
  };
  if (id) {
    await getOwned(tables, "servicos_catalogo", id, profile.oficina.id);
    return tables.updateRow({
      databaseId: DB,
      tableId: T.servicos_catalogo,
      rowId: id,
      data,
    });
  }
  return tables.createRow({
    databaseId: DB,
    tableId: T.servicos_catalogo,
    rowId: ID.unique(),
    data: {
      ...data,
      oficina_id: profile.oficina.id,
      criado_em: new Date().toISOString(),
    },
  });
}

async function savePart(tables, profile, body, id = null) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  completePlanCheck(profile, "Peças e estoque");
  const nome = requiredString(body.nome, "Nome da peça", 160);
  const tipoVeiculo = requiredString(body.tipo_veiculo, "Tipo de veículo", 10).toLowerCase();
  if (!["moto", "carro", "ambos"].includes(tipoVeiculo)) {
    fail(422, "invalid_vehicle_type", "Escolha se a peça se aplica a motos, carros ou ambos.");
  }
  const codigo = normalizePartCode(body.codigo);
  const value = moneyToCents(body.preco_venda ?? body.preco ?? 0, "Preço da peça");
  const quantidade = optionalInteger(body.quantidade_estoque ?? body.qtd ?? 0, "Estoque");
  const minimo = optionalInteger(body.estoque_minimo ?? body.min ?? 0, "Estoque mínimo");
  const data = {
    nome,
    codigo,
    tipo_veiculo: tipoVeiculo,
    preco_venda: centsToMoney(value),
    preco_venda_centavos: value,
    quantidade_estoque: quantidade ?? 0,
    estoque_minimo: minimo ?? 0,
  };
  if (id) {
    await getOwned(tables, "pecas", id, profile.oficina.id);
    return tables.updateRow({
      databaseId: DB,
      tableId: T.pecas,
      rowId: id,
      data,
    });
  }
  const rowId = ID.unique();
  const now = new Date().toISOString();
  const operations = [createOperation("pecas", rowId, {
    ...data,
    oficina_id: profile.oficina.id,
    criado_em: now,
  })];
  if (data.quantidade_estoque > 0) {
    operations.push(createOperation("movimentacoes_estoque", ID.unique(), {
      oficina_id: profile.oficina.id,
      peca_id: rowId,
      os_id: null,
      responsavel_id: profile.user.id,
      origem: "cadastro_inicial",
      quantidade_delta: data.quantidade_estoque,
      saldo_anterior: 0,
      saldo_posterior: data.quantidade_estoque,
      motivo: "Saldo inicial no cadastro da peça",
      criado_em: now,
    }));
  }
  await startTransaction(tables, operations);
  return getRow(tables, T.pecas, rowId);
}

async function deleteService(tables, profile, id) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  await getOwned(tables, "servicos_catalogo", id, profile.oficina.id);
  await tables.deleteRow({ databaseId: DB, tableId: T.servicos_catalogo, rowId: id });
}

async function deletePart(tables, profile, id) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  completePlanCheck(profile, "Peças e estoque");
  const part = await getOwned(tables, "pecas", id, profile.oficina.id);
  const items = await listRows(tables, T.os_itens, profile.oficina.id, [
    Query.equal("peca_id", id),
    Query.limit(1),
  ]);
  if (items.length) {
    fail(409, "part_has_order_history", "Esta peça está vinculada a uma OS e não pode ser removida para preservar o histórico.");
  }
  const movements = await listRows(tables, T.movimentacoes_estoque, profile.oficina.id, [
    Query.equal("peca_id", id),
    Query.limit(1),
  ]);
  if (movements.length) {
    fail(409, "part_has_stock_history", "Esta peça possui histórico de estoque e não pode ser removida.");
  }
  await tables.deleteRow({ databaseId: DB, tableId: T.pecas, rowId: part.$id });
}

async function buildOrderDetail(tables, profile, orderId) {
  const order = await getOwned(tables, "ordens_servico", orderId, profile.oficina.id);
  if (profile.user.papel === "mecanico" && order.mecanico_id !== profile.user.id) {
    fail(404, "not_found", "Registro não encontrado.");
  }
  const [client, motorcycle, items, photos] = await Promise.all([
    getOwned(tables, "clientes", order.cliente_id, profile.oficina.id),
    getOwned(tables, "motos", order.moto_id, profile.oficina.id),
    listRows(tables, T.os_itens, profile.oficina.id, [
      Query.equal("os_id", orderId),
      Query.orderAsc("criado_em"),
    ]),
    listRows(tables, T.os_fotos, profile.oficina.id, [
      Query.equal("os_id", orderId),
      Query.orderAsc("criado_em"),
    ]),
  ]);

  return {
    ...withoutPublicToken(normalizeMoneyRow(order, [["valor_total", "valor_total_centavos"]])),
    clientes: { nome: client.nome, telefone: client.telefone },
    motos: {
      placa: motorcycle.placa,
      marca: motorcycle.marca,
      modelo: motorcycle.modelo,
      tipo_veiculo: motorcycle.tipo_veiculo ?? "moto",
    },
    itens: items.map((item) =>
      normalizeMoneyRow(item, [["valor_unitario", "valor_unitario_centavos"]]),
    ),
    fotos: photos,
  };
}

async function listOrders(tables, profile) {
  const officeId = profile.oficina.id;
  const orderQueries = [Query.orderDesc("numero"), Query.limit(200)];
  if (profile.user.papel === "mecanico") {
    orderQueries.push(Query.equal("mecanico_id", profile.user.id));
  }
  const orders = await listRows(tables, T.ordens_servico, officeId, orderQueries);
  const [clients, motorcycles] = await Promise.all([
    listRows(tables, T.clientes, officeId),
    listRows(tables, T.motos, officeId),
  ]);
  const clientMap = new Map(clients.map((item) => [item.$id, item]));
  const motorcycleMap = new Map(motorcycles.map((item) => [item.$id, item]));
  return orders.map((order) => {
    const client = clientMap.get(order.cliente_id);
    const motorcycle = motorcycleMap.get(order.moto_id);
    return {
      ...withoutPublicToken(normalizeMoneyRow(order, [["valor_total", "valor_total_centavos"]])),
      clientes: client ? { nome: client.nome } : null,
      motos: motorcycle
        ? { placa: motorcycle.placa, modelo: motorcycle.modelo }
        : null,
    };
  });
}

async function createOrder(tables, profile, body) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  const clientId = requiredString(body.cliente_id, "Cliente", 36);
  const motorcycleId = requiredString(body.moto_id, "Moto", 36);
  const client = await getOwned(tables, "clientes", clientId, profile.oficina.id);
  const motorcycle = await getOwned(tables, "motos", motorcycleId, profile.oficina.id);
  if (motorcycle.cliente_id !== client.$id) {
    fail(422, "client_motorcycle_mismatch", "A moto não pertence ao cliente informado.");
  }

  const km = optionalInteger(body.km_entrada, "Quilometragem");
  const office = await getOffice(tables, profile.oficina.id);
  const number = Number(office.proximo_numero_os || 1);
  if (!Number.isInteger(number) || number < 1 || number >= 2147483647) {
    fail(409, "order_counter_invalid", "O contador de ordens de serviço precisa ser revisado.");
  }

  const orderId = ID.unique();
  const now = new Date().toISOString();
  // Só o hash vai para o banco; o token em claro é devolvido uma única vez,
  // nesta resposta de criação, para montar o link do cliente.
  const publicToken = randomBytes(32).toString("hex");
  const data = {
    oficina_id: profile.oficina.id,
    numero: number,
    cliente_id: clientId,
    moto_id: motorcycleId,
    mecanico_id: profile.user.papel === "mecanico" ? profile.user.id : null,
    defeito_relatado: optionalString(body.defeito_relatado, 4000),
    km_entrada: km,
    status: "orcamento",
    valor_total: "0.00",
    valor_total_centavos: 0,
    token_publico: hashPublicToken(publicToken),
    token_publico_expira_em: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    estoque_baixado: false,
    aprovado_em: null,
    entregue_em: null,
    criado_em: now,
  };

  const operations = [
    updateOperation("oficinas", profile.oficina.id, {
      proximo_numero_os: number + 1,
    }),
    createOperation("ordens_servico", orderId, data),
  ];
  if (km !== null && km > Number(motorcycle.km_atual || 0)) {
    operations.push(updateOperation("motos", motorcycleId, { km_atual: km }));
  }

  await startTransaction(tables, operations);
  return {
    $id: orderId,
    id: orderId,
    numero: number,
    status: "orcamento",
    valor_total: 0,
    token_publico: publicToken,
  };
}

async function updateOrderStatus(tables, profile, orderId, nextStatus) {
  officeWriteCheck(profile);
  if (!ORDER_STATUSES.has(nextStatus)) {
    fail(422, "invalid_order_status", "Status de ordem de serviço inválido.");
  }

  const order = await getOwned(tables, "ordens_servico", orderId, profile.oficina.id);
  if (order.status === nextStatus) return withoutPublicToken(order);

  const now = new Date().toISOString();
  const data = { status: nextStatus };
  if (nextStatus === "aprovado" && !order.aprovado_em) data.aprovado_em = now;
  if (nextStatus === "entregue" && !order.entregue_em) data.entregue_em = now;

  const operations = [];
  if (
    ["em_andamento", "pronto", "entregue"].includes(nextStatus) &&
    !order.estoque_baixado
  ) {
    const items = await listRows(tables, T.os_itens, profile.oficina.id, [
      Query.equal("os_id", orderId),
    ]);
    const requiredByPart = new Map();
    for (const item of items) {
      if (item.peca_id) {
        requiredByPart.set(
          item.peca_id,
          (requiredByPart.get(item.peca_id) || 0) + Number(item.quantidade),
        );
      }
    }
    const source = nextStatus === "em_andamento" ? "os_inicio" : "os_finalizacao";
    const reason = nextStatus === "em_andamento"
      ? "Baixa automática ao iniciar a OS"
      : "Baixa automática ao finalizar a OS";
    for (const [partId, needed] of requiredByPart) {
      const part = await getOwned(tables, "pecas", partId, profile.oficina.id);
      const stock = Number(part.quantidade_estoque || 0);
      if (!Number.isSafeInteger(needed) || needed < 1 || stock < needed) {
        fail(
          409,
          "insufficient_stock",
          "Estoque insuficiente para a peça " + part.nome + ". Disponível: " + stock + "; necessário: " + needed + ".",
        );
      }
      const nextStock = stock - needed;
      operations.push(updateOperation("pecas", partId, {
        quantidade_estoque: nextStock,
      }));
      operations.push(createOperation("movimentacoes_estoque", ID.unique(), {
        oficina_id: profile.oficina.id,
        peca_id: partId,
        os_id: orderId,
        responsavel_id: profile.user.id,
        origem: source,
        quantidade_delta: -needed,
        saldo_anterior: stock,
        saldo_posterior: nextStock,
        motivo: reason,
        criado_em: now,
      }));
    }
    data.estoque_baixado = true;
  }

  if (
    nextStatus === "entregue" &&
    order.status !== "entregue" &&
    hasCompleteAccess(profile.oficina) &&
    Number(order.valor_total_centavos || 0) > 0
  ) {
    const existingEntries = await listRows(tables, T.financeiro, profile.oficina.id, [
      Query.equal("os_id", orderId),
      Query.equal("tipo", "entrada"),
      Query.limit(1),
    ]);
    if (existingEntries.length === 0) {
      const client = await getOwned(tables, "clientes", order.cliente_id, profile.oficina.id);
      const amount = Number(order.valor_total_centavos || 0);
      operations.push(createOperation("financeiro", ID.unique(), {
        oficina_id: profile.oficina.id,
        tipo: "entrada",
        descricao: "OS #" + order.numero + " - " + client.nome,
        valor: centsToMoney(amount),
        valor_centavos: amount,
        data: brazilToday(),
        os_id: orderId,
        pago: false,
        criado_em: now,
      }));
    }
  }

  operations.push(updateOperation("ordens_servico", orderId, data));
  await startTransaction(tables, operations);
  return withoutPublicToken(
    await getOwned(tables, "ordens_servico", orderId, profile.oficina.id),
  );
}

async function stockOperationsForItemChange(
  tables,
  profile,
  order,
  previousItems,
  nextItems,
  now,
) {
  if (!order.estoque_baixado) return [];
  const deltas = new Map();
  for (const item of previousItems) {
    if (item.peca_id) {
      deltas.set(item.peca_id, (deltas.get(item.peca_id) || 0) + Number(item.quantidade));
    }
  }
  for (const item of nextItems) {
    if (item.peca_id) {
      deltas.set(item.peca_id, (deltas.get(item.peca_id) || 0) - Number(item.quantidade));
    }
  }

  const operations = [];
  for (const [partId, delta] of deltas) {
    if (delta === 0) continue;
    if (!Number.isSafeInteger(delta)) {
      fail(409, "invalid_stock_delta", "A quantidade do item da OS precisa ser revisada.");
    }
    const part = await getOwned(tables, "pecas", partId, profile.oficina.id);
    const previous = Number(part.quantidade_estoque || 0);
    const next = previous + delta;
    if (!Number.isSafeInteger(previous) || previous < 0 || next < 0) {
      fail(409, "insufficient_stock", "Estoque insuficiente para alterar os itens desta OS.");
    }
    operations.push(updateOperation("pecas", partId, {
      quantidade_estoque: next,
    }));
    operations.push(createOperation("movimentacoes_estoque", ID.unique(), {
      oficina_id: profile.oficina.id,
      peca_id: partId,
      os_id: order.$id,
      responsavel_id: profile.user.id,
      origem: "os_item",
      quantidade_delta: delta,
      saldo_anterior: previous,
      saldo_posterior: next,
      motivo: "Ajuste automático por alteração de item da OS",
      criado_em: now,
    }));
  }
  return operations;
}

async function saveOrderItem(tables, profile, orderId, body, itemId = null) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  const order = await getOwned(tables, "ordens_servico", orderId, profile.oficina.id);
  if (["entregue", "cancelado"].includes(order.status)) {
    fail(409, "order_closed", "Não é possível alterar itens de uma OS finalizada.");
  }

  const tipo = String(body.tipo ?? "");
  if (tipo !== "servico" && tipo !== "peca") {
    fail(422, "invalid_item_type", "Tipo de item inválido.");
  }
  const descricao = requiredString(body.descricao, "Descrição", 255);
  const quantidade = optionalInteger(body.quantidade ?? 1, "Quantidade", 1);
  const unitCents = moneyToCents(body.valor_unitario ?? 0, "Valor unitário");
  const pecaId = tipo === "peca" && body.peca_id
    ? requiredString(body.peca_id, "Peça", 36)
    : null;
  if (pecaId) await getOwned(tables, "pecas", pecaId, profile.oficina.id);

  const oldItems = await listRows(tables, T.os_itens, profile.oficina.id, [
    Query.equal("os_id", orderId),
  ]);
  let nextItems = [...oldItems];
  const now = new Date().toISOString();
  const itemData = {
    tipo,
    descricao,
    quantidade,
    valor_unitario: centsToMoney(unitCents),
    valor_unitario_centavos: unitCents,
    peca_id: pecaId,
  };
  let operation;

  if (itemId) {
    const existing = await getOwned(tables, "os_itens", itemId, profile.oficina.id);
    if (existing.os_id !== orderId) fail(404, "not_found", "Item não encontrado.");
    nextItems = nextItems.map((item) =>
      item.$id === itemId ? { ...item, ...itemData } : item,
    );
    operation = updateOperation("os_itens", itemId, itemData);
  } else {
    const newItem = {
      $id: ID.unique(),
      os_id: orderId,
      oficina_id: profile.oficina.id,
      ...itemData,
      criado_em: now,
    };
    nextItems.push(newItem);
    operation = createOperation("os_itens", newItem.$id, {
      os_id: orderId,
      oficina_id: profile.oficina.id,
      ...itemData,
      criado_em: now,
    });
  }

  const totalCents = nextItems.reduce(
    (sum, item) =>
      sum + Number(item.quantidade || 0) * Number(item.valor_unitario_centavos ?? 0),
    0,
  );
  const stockOperations = await stockOperationsForItemChange(
    tables,
    profile,
    order,
    oldItems,
    nextItems,
    now,
  );
  await startTransaction(tables, [
    operation,
    ...stockOperations,
    updateOperation("ordens_servico", orderId, {
      valor_total: centsToMoney(totalCents),
      valor_total_centavos: totalCents,
    }),
  ]);

  return {
    ok: true,
    valor_total: totalCents / 100,
    valor_total_centavos: totalCents,
  };
}

async function deleteOrderItem(tables, profile, orderId, itemId) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  const order = await getOwned(tables, "ordens_servico", orderId, profile.oficina.id);
  if (["entregue", "cancelado"].includes(order.status)) {
    fail(409, "order_closed", "Não é possível alterar itens de uma OS finalizada.");
  }
  const item = await getOwned(tables, "os_itens", itemId, profile.oficina.id);
  if (item.os_id !== orderId) fail(404, "not_found", "Item não encontrado.");
  const items = await listRows(tables, T.os_itens, profile.oficina.id, [
    Query.equal("os_id", orderId),
  ]);
  const nextItems = items.filter((entry) => entry.$id !== itemId);
  const totalCents = nextItems.reduce(
    (sum, entry) =>
      sum + Number(entry.quantidade || 0) * Number(entry.valor_unitario_centavos ?? 0),
    0,
  );
  const stockOperations = await stockOperationsForItemChange(
    tables,
    profile,
    order,
    items,
    nextItems,
    new Date().toISOString(),
  );

  await startTransaction(tables, [
    deleteOperation("os_itens", itemId),
    ...stockOperations,
    updateOperation("ordens_servico", orderId, {
      valor_total: centsToMoney(totalCents),
      valor_total_centavos: totalCents,
    }),
  ]);
}

async function listReminders(tables, officeId, onlyPending = false) {
  const queries = [Query.orderAsc("data_prevista")];
  if (onlyPending) queries.push(Query.equal("enviado", false));
  const reminders = await listRows(tables, T.lembretes, officeId, queries);
  const motorcycles = await listRows(tables, T.motos, officeId);
  const clients = await listRows(tables, T.clientes, officeId);
  const motoMap = new Map(motorcycles.map((item) => [item.$id, item]));
  const clientMap = new Map(clients.map((item) => [item.$id, item]));
  return reminders.map((reminder) => {
    const moto = motoMap.get(reminder.moto_id);
    const client = moto ? clientMap.get(moto.cliente_id) : null;
    return {
      ...reminder,
      motos: moto
        ? {
            placa: moto.placa,
            marca: moto.marca,
            modelo: moto.modelo,
            clientes: client
              ? { nome: client.nome, telefone: client.telefone }
              : null,
          }
        : null,
    };
  });
}

async function saveReminder(tables, profile, body, id = null) {
  officeWriteCheck(profile);
  const motoId = requiredString(body.moto_id, "Moto", 36);
  await getOwned(tables, "motos", motoId, profile.oficina.id);
  ownerCheck(profile);
  completePlanCheck(profile, "Lembretes");
  const tipo = String(body.tipo ?? "oleo");
  if (!REMINDER_TYPES.has(tipo)) fail(422, "invalid_reminder_type", "Tipo de lembrete inválido.");
  const dataPrevista = body.data_prevista
    ? String(body.data_prevista)
    : null;
  if (dataPrevista && !/^\d{4}-\d{2}-\d{2}$/.test(dataPrevista)) {
    fail(422, "invalid_date", "Data prevista inválida.");
  }
  const kmPrevisto = optionalInteger(body.km_previsto, "Quilometragem prevista");
  if (!dataPrevista && kmPrevisto === null) {
    fail(422, "reminder_date_or_km_required", "Informe a data ou a quilometragem prevista.");
  }
  const data = {
    moto_id: motoId,
    tipo,
    data_prevista: dataPrevista,
    km_previsto: kmPrevisto,
  };

  if (id) {
    await getOwned(tables, "lembretes", id, profile.oficina.id);
    return tables.updateRow({
      databaseId: DB,
      tableId: T.lembretes,
      rowId: id,
      data,
    });
  }
  return tables.createRow({
    databaseId: DB,
    tableId: T.lembretes,
    rowId: ID.unique(),
    data: {
      ...data,
      oficina_id: profile.oficina.id,
      enviado: false,
      criado_em: new Date().toISOString(),
    },
  });
}

async function saveFinance(tables, profile, body, id = null) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  completePlanCheck(profile, "Financeiro");
  const tipo = String(body.tipo ?? "");
  if (!FINANCE_TYPES.has(tipo)) fail(422, "invalid_finance_type", "Tipo de lançamento inválido.");
  const descricao = requiredString(body.descricao, "Descrição", 2000);
  const cents = moneyToCents(body.valor, "Valor");
  const data = body.data ? String(body.data) : brazilToday();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) fail(422, "invalid_date", "Data do lançamento inválida.");
  const pago = Boolean(body.pago);
  const osId = body.os_id ? requiredString(body.os_id, "OS", 36) : null;
  if (osId) {
    if (tipo === "entrada") {
      fail(422, "automatic_order_income_only", "Entradas vinculadas a uma OS são criadas automaticamente ao entregar a ordem.");
    }
    await getOwned(tables, "ordens_servico", osId, profile.oficina.id);
  }
  const record = {
    tipo,
    descricao,
    valor: centsToMoney(cents),
    valor_centavos: cents,
    data,
    os_id: osId,
    pago,
  };
  if (id) {
    await getOwned(tables, "financeiro", id, profile.oficina.id);
    return tables.updateRow({
      databaseId: DB,
      tableId: T.financeiro,
      rowId: id,
      data: record,
    });
  }
  return tables.createRow({
    databaseId: DB,
    tableId: T.financeiro,
    rowId: ID.unique(),
    data: {
      ...record,
      oficina_id: profile.oficina.id,
      criado_em: new Date().toISOString(),
    },
  });
}

async function updateFinance(tables, profile, id, body) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  completePlanCheck(profile, "Financeiro");
  const current = await getOwned(tables, "financeiro", id, profile.oficina.id);

  if (Object.keys(body).length === 1 && body.pago !== undefined) {
    return tables.updateRow({
      databaseId: DB,
      tableId: T.financeiro,
      rowId: id,
      data: { pago: Boolean(body.pago) },
    });
  }

  return saveFinance(tables, profile, {
    tipo: body.tipo ?? current.tipo,
    descricao: body.descricao ?? current.descricao,
    valor: body.valor ?? (Number(current.valor_centavos || 0) / 100),
    data: body.data ?? current.data,
    pago: body.pago ?? current.pago,
    os_id: current.os_id ?? null,
  }, id);
}

async function listFinance(tables, officeId) {
  const result = await listRows(tables, T.financeiro, officeId, [
    Query.orderDesc("data"),
    Query.orderDesc("criado_em"),
  ]);
  return result.map((row) =>
    normalizeMoneyRow(row, [["valor", "valor_centavos"]]),
  );
}

async function getWorkshopLogo(tables, profile, driveFactory = configuredDrive) {
  const office = await getOffice(tables, profile.oficina.id);
  if (!office.logo_drive_file_id) return { logo_url: null };
  const file = await driveFactory().downloadFile(office.logo_drive_file_id);
  const mime = PHOTO_MIME_TYPES.has(file.contentType) ? file.contentType : "image/jpeg";
  return {
    logo_url: "data:" + mime + ";base64," + Buffer.from(file.bytes).toString("base64"),
  };
}

async function deleteWorkshopLogo(tables, profile, driveFactory = configuredDrive) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  const office = await getOffice(tables, profile.oficina.id);
  if (!office.logo_drive_file_id) return { ok: true, removed: false };
  const previousFileId = office.logo_drive_file_id;
  await tables.updateRow({
    databaseId: DB,
    tableId: T.oficinas,
    rowId: office.$id,
    data: { logo_drive_file_id: null },
  });
  await driveFactory().deleteFile(previousFileId);
  return { ok: true, removed: true };
}

async function saveWorkshopLogo(tables, profile, body, driveFactory = configuredDrive) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  const mimeType = String(body.mime_type ?? "");
  if (!PHOTO_MIME_TYPES.has(mimeType)) {
    fail(422, "invalid_logo_type", "Envie uma logo JPG, PNG ou WebP.");
  }
  const encoded = String(body.bytes_base64 ?? "");
  if (
    encoded.length === 0 ||
    encoded.length > Math.ceil(2 * 1024 * 1024 * 4 / 3) + 8 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)
  ) {
    fail(422, "invalid_logo_data", "Arquivo de logo inválido.");
  }
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length < 1 || bytes.length > 2 * 1024 * 1024 || bytes.toString("base64") !== encoded) {
    fail(413, "logo_size_limit", "A logo deve ter até 2 MB.");
  }
  const extension = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
  const oldOffice = await getOffice(tables, profile.oficina.id);
  const drive = driveFactory();
  const sessionUri = await drive.initiateResumableUpload({
    folderId: process.env.GOOGLE_DRIVE_FILES_FOLDER_ID,
    fileName: "logo-" + profile.oficina.id + "-" + Date.now() + "." + extension,
    mimeType,
    sizeBytes: bytes.length,
    checksumSha256: "",
    workshopId: profile.oficina.id,
    orderId: "logo",
  });
  const upload = await drive.uploadChunk({
    sessionUri,
    startByte: 0,
    totalBytes: bytes.length,
    bytes,
  });
  if (!upload.complete || !upload.file?.id) {
    fail(502, "logo_upload_incomplete", "O Google Drive não concluiu o envio da logo.");
  }
  try {
    await tables.updateRow({
      databaseId: DB,
      tableId: T.oficinas,
      rowId: oldOffice.$id,
      data: { logo_drive_file_id: upload.file.id },
    });
  } catch (error) {
    await drive.deleteFile(upload.file.id).catch(() => null);
    throw error;
  }
  if (oldOffice.logo_drive_file_id && oldOffice.logo_drive_file_id !== upload.file.id) {
    await drive.deleteFile(oldOffice.logo_drive_file_id).catch(() => null);
  }
  return {
    logo_url: "data:" + mimeType + ";base64," + bytes.toString("base64"),
  };
}

async function getWorkshopSettings(tables, profile) {
  const office = await getOffice(tables, profile.oficina.id);
  const team = await listRows(tables, T.usuarios, profile.oficina.id, [
    Query.orderAsc("criado_em"),
  ]);
  return {
    oficina: {
      id: office.$id,
      nome: office.nome,
      telefone: office.telefone ?? null,
      endereco: office.endereco ?? null,
      msg_orcamento: office.msg_orcamento ?? null,
      msg_pronta: office.msg_pronta ?? null,
      msg_lembrete: office.msg_lembrete ?? null,
      plano: office.plano,
      status_assinatura: office.status_assinatura,
      teste_ate: office.teste_ate ?? null,
      tipo_atendimento: office.tipo_atendimento ?? "moto",
      asaas_customer_id: office.asaas_customer_id ?? null,
      vencimento_assinatura: office.vencimento_assinatura ?? null,
      dia_ciclo: office.dia_ciclo ?? null,
      cancelamento_agendado: office.cancelamento_agendado === true,
    },
    equipe: team.map((member) => {
      const temporaria = tempPasswordState(member);
      return {
        id: member.$id,
        nome: member.nome,
        papel: member.papel === "mecanico" ? "funcionario" : member.papel,
        usuario_login: member.usuario_login ?? null,
        precisa_trocar_senha: member.precisa_trocar_senha === true,
        senha_temporaria_expira_em: temporaria.expira_em,
        senha_temporaria_expirada: temporaria.expirada,
      };
    }),
    codigo_convite: office.codigo_convite,
  };
}

async function updateWorkshopSettings(tables, profile, body) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  const data = {};
  if (body.nome !== undefined) data.nome = requiredString(body.nome, "Nome da oficina", 160);
  if (body.telefone !== undefined) data.telefone = normalizePhone(body.telefone) || null;
  if (body.endereco !== undefined) data.endereco = optionalString(body.endereco, 500);
  for (const field of ["msg_orcamento", "msg_pronta", "msg_lembrete"]) {
    if (body[field] !== undefined) data[field] = optionalString(body[field], 1000);
  }
  if (body.tipo_atendimento !== undefined) {
    const type = String(body.tipo_atendimento);
    if (!["moto", "carro", "ambos"].includes(type)) {
      fail(422, "invalid_service_type", "Tipo de atendimento inválido.");
    }
    data.tipo_atendimento = type;
  }
  if (Object.keys(data).length === 0) fail(422, "empty_update", "Nenhum campo para atualizar.");
  return tables.updateRow({
    databaseId: DB,
    tableId: T.oficinas,
    rowId: profile.oficina.id,
    data,
  });
}

async function listTeam(tables, profile) {
  const members = await listRows(tables, T.usuarios, profile.oficina.id, [
    Query.orderAsc("criado_em"),
  ]);
  return members.map((member) => {
    const temporaria = tempPasswordState(member);
    return {
      id: member.$id,
      nome: member.nome,
      papel: member.papel === "mecanico" ? "funcionario" : member.papel,
      usuario_login: member.usuario_login ?? null,
      precisa_trocar_senha: member.precisa_trocar_senha === true,
      senha_temporaria_expira_em: temporaria.expira_em,
      senha_temporaria_expirada: temporaria.expirada,
      criado_em: member.criado_em ?? null,
    };
  });
}


import { GoogleDriveClient } from "./google-drive.js";

const PHOTO_MAX_BYTES = 20 * 1024 * 1024;
const PHOTO_CHUNK_BYTES = 1024 * 1024;
const PHOTO_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function photoTokenHash(token) {
  return createHash("sha256").update(String(token), "utf8").digest("hex");
}

function photoTokenMatches(token, expectedHash) {
  if (
    typeof token !== "string" ||
    !/^[A-Za-z0-9_-]{40,60}$/.test(token) ||
    typeof expectedHash !== "string" ||
    !/^[a-f0-9]{64}$/.test(expectedHash)
  ) return false;
  const actual = Buffer.from(photoTokenHash(token), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function configuredDrive() {
  const drive = new GoogleDriveClient();
  if (!drive.isConfigured() || !process.env.GOOGLE_DRIVE_FILES_FOLDER_ID) {
    fail(503, "drive_not_configured", "O Google Drive ainda não foi conectado. Nenhuma foto foi armazenada.");
  }
  return drive;
}

function photoOutput(row) {
  return {
    id: row.$id,
    nome_arquivo: row.nome_arquivo,
    mime_type: row.mime_type,
    tamanho_bytes: row.tamanho_bytes,
    legenda: row.legenda ?? null,
    status_upload: row.status_upload,
    criado_em: row.criado_em,
  };
}

async function finalizePhotoUpload(tables, row, file) {
  const updated = await tables.updateRow({
    databaseId: DB,
    tableId: T.os_fotos,
    rowId: row.$id,
    data: {
      drive_file_id: file.id,
      nome_arquivo: file.name || row.nome_arquivo,
      mime_type: file.mimeType || row.mime_type,
      tamanho_bytes: Number(file.size) || Number(row.tamanho_bytes),
      status_upload: "pronto",
      upload_bytes_recebidos: Number(file.size) || Number(row.tamanho_bytes),
      drive_upload_session_uri: null,
    },
  });
  return photoOutput(updated);
}

async function startPhotoUpload(tables, profile, orderId, body, driveFactory = configuredDrive) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  const order = await getOwned(tables, "ordens_servico", orderId, profile.oficina.id);
  if (["entregue", "cancelado"].includes(order.status)) {
    fail(409, "order_closed", "Não é possível adicionar fotos após o encerramento da OS.");
  }

  const fileName = requiredString(body.nome_arquivo, "Nome do arquivo", 255);
  const mimeType = String(body.mime_type ?? "");
  if (!PHOTO_MIME_TYPES.has(mimeType)) {
    fail(422, "invalid_photo_type", "Envie uma foto JPG, PNG ou WebP.");
  }
  const sizeBytes = Number(body.tamanho_bytes);
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > PHOTO_MAX_BYTES) {
    fail(413, "photo_size_limit", "Cada foto deve ter até 20 MB após a compressão.");
  }
  const checksum = body.checksum_sha256 ? String(body.checksum_sha256).toLowerCase() : null;
  if (checksum !== null && !/^[a-f0-9]{64}$/.test(checksum)) {
    fail(422, "invalid_checksum", "Checksum da foto inválido.");
  }

  const drive = driveFactory();
  const sessionUri = await drive.initiateResumableUpload({
    folderId: process.env.GOOGLE_DRIVE_FILES_FOLDER_ID,
    fileName,
    mimeType,
    sizeBytes,
    checksumSha256: checksum || "",
    workshopId: profile.oficina.id,
    orderId: order.$id,
  });

  const uploadToken = randomBytes(32).toString("base64url");
  const row = await tables.createRow({
    databaseId: DB,
    tableId: T.os_fotos,
    rowId: ID.unique(),
    data: {
      oficina_id: profile.oficina.id,
      os_id: order.$id,
      drive_file_id: null,
      nome_arquivo: fileName,
      mime_type: mimeType,
      tamanho_bytes: sizeBytes,
      legenda: optionalString(body.legenda, 1000),
      status_upload: "enviando",
      checksum,
      drive_upload_session_uri: sessionUri,
      upload_token_hash: photoTokenHash(uploadToken),
      upload_bytes_recebidos: 0,
      criado_em: new Date().toISOString(),
    },
  });

  return {
    photoId: row.$id,
    uploadToken,
    chunkSize: PHOTO_CHUNK_BYTES,
    totalBytes: sizeBytes,
    expiresIn: 86400,
  };
}

async function getUploadPhoto(tables, profile, photoId, body) {
  const photo = await getOwned(tables, "os_fotos", photoId, profile.oficina.id);
  await getOwned(tables, "ordens_servico", photo.os_id, profile.oficina.id);

  if (!photoTokenMatches(body.upload_token, photo.upload_token_hash)) {
    fail(403, "upload_token_invalid", "Token temporário de envio inválido.");
  }

  if (photo.status_upload === "pronto" && photo.drive_file_id) {
    return photo;
  }

  if (photo.status_upload !== "enviando" || !photo.drive_upload_session_uri) {
    fail(409, "upload_not_active", "Este envio não está mais ativo.");
  }

  const createdAt = Date.parse(photo.criado_em || "");
  if (!Number.isFinite(createdAt) || Date.now() - createdAt > 24 * 60 * 60 * 1000) {
    await tables.updateRow({
      databaseId: DB,
      tableId: T.os_fotos,
      rowId: photo.$id,
      data: {
        status_upload: "falhou",
        drive_upload_session_uri: null,
        upload_token_hash: null,
      },
    });
    fail(410, "upload_expired", "O prazo deste envio terminou. Inicie um novo upload.");
  }

  return photo;
}

function parsePhotoChunk(body) {
  const startByte = Number(body.start_byte);
  const encoded = body.bytes_base64;
  if (
    !Number.isSafeInteger(startByte) ||
    startByte < 0 ||
    typeof encoded !== "string" ||
    encoded.length === 0 ||
    encoded.length > Math.ceil(PHOTO_CHUNK_BYTES * 4 / 3) + 8 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)
  ) {
    fail(422, "invalid_upload_chunk", "Bloco de envio inválido.");
  }
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length < 1 || bytes.length > PHOTO_CHUNK_BYTES || bytes.toString("base64") !== encoded) {
    fail(422, "invalid_upload_chunk", "Bloco de envio inválido.");
  }
  return { startByte, bytes };
}

async function syncPhotoUploadStatus(tables, photo, drive) {
  const totalBytes = Number(photo.tamanho_bytes);
  const status = await drive.getUploadStatus({
    sessionUri: photo.drive_upload_session_uri,
    totalBytes,
  });
  if (status.complete) {
    const data = await finalizePhotoUpload(tables, photo, status.file);
    return { complete: true, nextByte: totalBytes, photo: data };
  }
  const received = Number(status.nextByte);
  if (received > Number(photo.upload_bytes_recebidos || 0)) {
    await tables.updateRow({
      databaseId: DB,
      tableId: T.os_fotos,
      rowId: photo.$id,
      data: { upload_bytes_recebidos: received },
    });
  }
  return { complete: false, nextByte: received };
}

async function receivePhotoChunk(tables, profile, photoId, body, driveFactory = configuredDrive) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  const photo = await getUploadPhoto(tables, profile, photoId, body);
  if (photo.status_upload === "pronto" && photo.drive_file_id) {
    return {
      complete: true,
      nextByte: Number(photo.tamanho_bytes),
      photo: photoOutput(photo),
      duplicate: true,
    };
  }
  const { startByte, bytes } = parsePhotoChunk(body);
  const totalBytes = Number(photo.tamanho_bytes);
  const endByte = startByte + bytes.length;
  if (endByte > totalBytes) fail(422, "invalid_upload_range", "O bloco excede o tamanho informado da foto.");

  const drive = driveFactory();
  const current = await syncPhotoUploadStatus(tables, photo, drive);
  if (current.complete) {
    return { complete: true, nextByte: current.nextByte, photo: current.photo, duplicate: true };
  }
  if (current.nextByte === endByte && startByte < current.nextByte) {
    return { complete: false, nextByte: current.nextByte, duplicate: true };
  }
  if (current.nextByte !== startByte) {
    fail(409, "upload_offset_conflict", "O próximo bloco deve começar em " + current.nextByte + " bytes.");
  }

  const result = await drive.uploadChunk({
    sessionUri: photo.drive_upload_session_uri,
    startByte,
    totalBytes,
    bytes,
  });

  if (result.complete) {
    const updated = await finalizePhotoUpload(tables, photo, result.file);
    return { complete: true, nextByte: totalBytes, photo: updated, duplicate: false };
  }

  await tables.updateRow({
    databaseId: DB,
    tableId: T.os_fotos,
    rowId: photo.$id,
    data: { upload_bytes_recebidos: result.nextByte },
  });
  return { complete: false, nextByte: result.nextByte, duplicate: false };
}

async function getPhotoUploadStatus(tables, profile, photoId, body, driveFactory = configuredDrive) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  const photo = await getUploadPhoto(tables, profile, photoId, body);
  if (photo.status_upload === "pronto" && photo.drive_file_id) {
    return {
      complete: true,
      nextByte: Number(photo.tamanho_bytes),
      photo: photoOutput(photo),
    };
  }
  const drive = driveFactory();
  return syncPhotoUploadStatus(tables, photo, drive);
}

async function readPhotoContent(tables, profile, photoId, driveFactory = configuredDrive) {
  const photo = await getOwned(tables, "os_fotos", photoId, profile.oficina.id);
  const order = await getOwned(tables, "ordens_servico", photo.os_id, profile.oficina.id);
  if (profile.user.papel === "mecanico" && order.mecanico_id !== profile.user.id) {
    fail(404, "not_found", "Registro não encontrado.");
  }
  if (photo.status_upload !== "pronto" || !photo.drive_file_id) {
    fail(404, "photo_not_ready", "A foto ainda não está disponível.");
  }
  const file = await driveFactory().downloadFile(photo.drive_file_id);
  const mime = PHOTO_MIME_TYPES.has(file.contentType) ? file.contentType : "application/octet-stream";
  return {
    mimeType: mime,
    dataBase64: Buffer.from(file.bytes).toString("base64"),
  };
}

async function deletePhoto(tables, profile, photoId, driveFactory = configuredDrive) {
  officeWriteCheck(profile);
  ownerCheck(profile);
  const photo = await getOwned(tables, "os_fotos", photoId, profile.oficina.id);
  await getOwned(tables, "ordens_servico", photo.os_id, profile.oficina.id);
  if (photo.drive_file_id) {
    await driveFactory().deleteFile(photo.drive_file_id);
  }
  await tables.deleteRow({
    databaseId: DB,
    tableId: T.os_fotos,
    rowId: photo.$id,
  });
}

// --- Portabilidade de dados da própria oficina (exportação/importação) ---
// Somente o dono; peças/financeiro seguem o gate do Plano Completo já
// existente. Nenhum campo interno (token público, IDs de Drive, centavos)
// sai na exportação: cada conjunto tem lista explícita de colunas.

const EXPORT_DATASETS = Object.freeze({
  clientes: {
    tableKey: "clientes",
    order: () => Query.orderAsc("nome"),
    columns: ["id", "nome", "telefone", "observacoes", "criado_em"],
  },
  veiculos: {
    tableKey: "motos",
    order: () => Query.orderAsc("placa"),
    columns: ["id", "cliente_id", "placa", "tipo_veiculo", "marca", "modelo", "ano", "cor", "km_atual", "criado_em"],
  },
  ordens_servico: {
    tableKey: "ordens_servico",
    order: () => Query.orderDesc("numero"),
    columns: ["id", "numero", "cliente_id", "moto_id", "status", "defeito_relatado", "km_entrada", "valor_total", "criado_em", "aprovado_em", "entregue_em"],
    money: [["valor_total", "valor_total_centavos"]],
  },
  servicos: {
    tableKey: "servicos_catalogo",
    order: () => Query.orderAsc("nome"),
    columns: ["id", "nome", "valor_padrao", "criado_em"],
    money: [["valor_padrao", "valor_padrao_centavos"]],
  },
  pecas: {
    tableKey: "pecas",
    order: () => Query.orderAsc("nome"),
    columns: ["id", "nome", "codigo", "tipo_veiculo", "preco_venda", "quantidade_estoque", "estoque_minimo", "criado_em"],
    money: [["preco_venda", "preco_venda_centavos"]],
    completePlan: "Peças e estoque",
  },
  financeiro: {
    tableKey: "financeiro",
    order: () => Query.orderDesc("data"),
    columns: ["id", "tipo", "descricao", "valor", "data", "pago", "os_id", "criado_em"],
    money: [["valor", "valor_centavos"]],
    completePlan: "Financeiro",
  },
});

const EXPORT_MAX_PAGE = 1000;
const IMPORT_MAX_ROWS = 500;

function exportRow(row, dataset) {
  const normalized = dataset.money ? normalizeMoneyRow(row, dataset.money) : row;
  const result = {};
  for (const column of dataset.columns) {
    result[column] = column === "id" ? row.$id : (normalized[column] ?? null);
  }
  return result;
}

async function exportWorkshopData(tables, profile, req) {
  ownerCheck(profile);
  const conjunto = String(getRouteQuery(req, "conjunto") ?? "");
  const dataset = EXPORT_DATASETS[conjunto];
  if (!dataset) {
    fail(422, "invalid_export_dataset", "Conjunto de exportação inválido.");
  }
  if (dataset.completePlan) completePlanCheck(profile, dataset.completePlan);
  const limiteBruto = Number(getRouteQuery(req, "limite") ?? EXPORT_MAX_PAGE);
  const deslocamentoBruto = Number(getRouteQuery(req, "deslocamento") ?? 0);
  const limite = Number.isInteger(limiteBruto)
    ? Math.min(Math.max(limiteBruto, 1), EXPORT_MAX_PAGE)
    : EXPORT_MAX_PAGE;
  const deslocamento = Number.isInteger(deslocamentoBruto) && deslocamentoBruto >= 0
    ? Math.min(deslocamentoBruto, 100000)
    : 0;
  const page = await tables.listRows({
    databaseId: DB,
    tableId: T[dataset.tableKey],
    queries: [
      Query.equal("oficina_id", profile.oficina.id),
      dataset.order(),
      Query.limit(limite + 1),
      Query.offset(deslocamento),
    ],
    total: false,
  });
  const rows = page.rows ?? [];
  const temMais = rows.length > limite;
  const linhas = rows.slice(0, limite).map((row) => exportRow(row, dataset));
  return {
    conjunto,
    colunas: dataset.columns,
    linhas,
    total_retornado: linhas.length,
    deslocamento,
    tem_mais: temMais,
    gerado_em: new Date().toISOString(),
  };
}

function importText(value, max) {
  const result = String(value ?? "").trim();
  return result ? result.slice(0, max) : null;
}

function importInteger(value, label, min, max) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const number = Number(String(value).trim().replace(/\./g, ""));
  if (!Number.isInteger(number) || number < min || number > max) {
    fail(422, "validation_error", label + " inválido.");
  }
  return number;
}

function importMoneyCents(value, label) {
  if (value === null || value === undefined || String(value).trim() === "") return 0;
  let text = String(value).trim().replace(/[R$\s]/g, "");
  if (text.includes(",")) text = text.replace(/\./g, "").replace(",", ".");
  const number = Number(text);
  if (!Number.isFinite(number) || number < 0 || number > 99999999.99) {
    fail(422, "validation_error", label + " inválido.");
  }
  return Math.round(number * 100);
}

function clientImportKey(nome, telefone) {
  const phone = normalizePhone(telefone);
  if (phone) return "tel:" + phone;
  return "nome:" + String(nome ?? "").trim().toLowerCase();
}

async function importClientsVehicles(tables, profile, linhas, confirmar) {
  const officeId = profile.oficina.id;
  const [existingClients, existingVehicles] = await Promise.all([
    listRows(tables, T.clientes, officeId),
    listRows(tables, T.motos, officeId),
  ]);
  const clientByKey = new Map();
  for (const client of existingClients) {
    const key = clientImportKey(client.nome, client.telefone);
    if (!clientByKey.has(key)) clientByKey.set(key, client.$id);
  }
  const vehiclePlates = new Set(existingVehicles.map((v) => normalizePlate(v.placa)));
  const seenPlates = new Set();
  const serviceType = profile.oficina.tipo_atendimento ?? "moto";
  const detalhes = [];
  let validas = 0;
  let duplicadas = 0;
  let erros = 0;
  let clientesCriados = 0;
  let veiculosCriados = 0;
  let importadas = 0;

  for (let index = 0; index < linhas.length; index++) {
    const numeroLinha = index + 2; // linha 1 é o cabeçalho do CSV
    const raw = linhas[index] && typeof linhas[index] === "object" ? linhas[index] : {};
    try {
      const nome = importText(raw.nome_cliente ?? raw.nome, 160);
      if (!nome) fail(422, "validation_error", "Nome do cliente é obrigatório.");
      const telefone = normalizePhone(raw.telefone) || null;
      if (telefone && (telefone.length < 10 || telefone.length > 13)) {
        fail(422, "validation_error", "Telefone inválido (use DDD + número).");
      }
      const observacoes = importText(raw.observacoes, 4000);
      const placaBruta = importText(raw.placa, 20);
      let veiculo = null;
      if (placaBruta) {
        const placa = normalizePlate(placaBruta);
        if (!/^[A-Z0-9]{5,8}$/.test(placa)) fail(422, "invalid_plate", "Placa inválida.");
        const tipoVeiculo = String(raw.tipo_veiculo ?? "").trim().toLowerCase()
          || (serviceType === "carro" ? "carro" : "moto");
        if (!["moto", "carro"].includes(tipoVeiculo)) {
          fail(422, "invalid_vehicle_type", "Tipo de veículo deve ser moto ou carro.");
        }
        if (serviceType !== "ambos" && serviceType !== tipoVeiculo) {
          fail(422, "vehicle_type_not_supported", "O tipo de veículo não é atendido por esta oficina.");
        }
        veiculo = {
          placa,
          tipo_veiculo: tipoVeiculo,
          marca: importText(raw.marca, 80),
          modelo: importText(raw.modelo, 120),
          ano: importInteger(raw.ano, "Ano", 1885, 2100),
          cor: importText(raw.cor, 60),
          km_atual: importInteger(raw.km_atual, "Quilometragem", 0, 2147483647),
        };
        if (vehiclePlates.has(placa) || seenPlates.has(placa)) {
          duplicadas += 1;
          detalhes.push({ linha: numeroLinha, status: "duplicada", mensagem: "Já existe veículo com a placa " + placa + "; linha pulada, nada foi sobrescrito." });
          continue;
        }
        seenPlates.add(placa);
      }
      const key = clientImportKey(nome, telefone);
      const clienteExistenteId = clientByKey.get(key) ?? null;
      if (clienteExistenteId && !veiculo) {
        duplicadas += 1;
        detalhes.push({ linha: numeroLinha, status: "duplicada", mensagem: "Cliente já cadastrado (mesmo telefone ou nome); linha pulada." });
        continue;
      }
      validas += 1;
      if (!confirmar) {
        // Reserva a chave para a prévia enxergar duplicados dentro do arquivo.
        if (!clienteExistenteId) clientByKey.set(key, "previa");
        detalhes.push({ linha: numeroLinha, status: "valida", mensagem: clienteExistenteId ? "Veículo novo para cliente já cadastrado." : "Pronta para importar." });
        continue;
      }
      let clienteId = clienteExistenteId;
      if (!clienteId) {
        clienteId = ID.unique();
        await tables.createRow({
          databaseId: DB,
          tableId: T.clientes,
          rowId: clienteId,
          data: {
            oficina_id: officeId,
            nome,
            telefone,
            observacoes,
            criado_em: new Date().toISOString(),
          },
        });
        clientByKey.set(key, clienteId);
        clientesCriados += 1;
      }
      if (veiculo) {
        await tables.createRow({
          databaseId: DB,
          tableId: T.motos,
          rowId: ID.unique(),
          data: {
            oficina_id: officeId,
            cliente_id: clienteId,
            ...veiculo,
            criado_em: new Date().toISOString(),
          },
        });
        vehiclePlates.add(veiculo.placa);
        veiculosCriados += 1;
      }
      importadas += 1;
      detalhes.push({ linha: numeroLinha, status: "importada", mensagem: "Importada." });
    } catch (error) {
      erros += 1;
      detalhes.push({
        linha: numeroLinha,
        status: "erro",
        mensagem: error?.status === 422 ? error.message : "Não foi possível importar esta linha.",
      });
    }
  }
  return {
    resumo: {
      total: linhas.length,
      validas: confirmar ? importadas : validas,
      importadas,
      duplicadas,
      erros,
      clientes_criados: clientesCriados,
      veiculos_criados: veiculosCriados,
    },
    detalhes,
  };
}

async function importParts(tables, profile, linhas, confirmar) {
  completePlanCheck(profile, "Peças e estoque");
  const officeId = profile.oficina.id;
  const existing = await listRows(tables, T.pecas, officeId);
  const partKey = (nome, codigo, tipo) => {
    const code = normalizePartCode(codigo);
    return code ? "codigo:" + code : "nome:" + String(nome ?? "").trim().toLowerCase() + "|" + tipo;
  };
  const known = new Set(existing.map((p) => partKey(p.nome, p.codigo, p.tipo_veiculo)));
  const detalhes = [];
  let validas = 0;
  let duplicadas = 0;
  let erros = 0;
  let pecasCriadas = 0;
  let importadas = 0;

  for (let index = 0; index < linhas.length; index++) {
    const numeroLinha = index + 2;
    const raw = linhas[index] && typeof linhas[index] === "object" ? linhas[index] : {};
    try {
      const nome = importText(raw.nome, 160);
      if (!nome) fail(422, "validation_error", "Nome da peça é obrigatório.");
      const tipoVeiculo = String(raw.tipo_veiculo ?? "ambos").trim().toLowerCase() || "ambos";
      if (!["moto", "carro", "ambos"].includes(tipoVeiculo)) {
        fail(422, "invalid_vehicle_type", "Tipo de veículo deve ser moto, carro ou ambos.");
      }
      const codigo = normalizePartCode(raw.codigo);
      const cents = importMoneyCents(raw.preco_venda ?? raw.preco, "Preço da peça");
      const quantidade = importInteger(raw.quantidade_estoque ?? raw.qtd, "Estoque", 0, 2147483647) ?? 0;
      const minimo = importInteger(raw.estoque_minimo ?? raw.min, "Estoque mínimo", 0, 2147483647) ?? 0;
      const key = partKey(nome, codigo, tipoVeiculo);
      if (known.has(key)) {
        duplicadas += 1;
        detalhes.push({ linha: numeroLinha, status: "duplicada", mensagem: "Peça já cadastrada (mesmo código ou nome); linha pulada, nada foi sobrescrito." });
        continue;
      }
      known.add(key);
      validas += 1;
      if (!confirmar) {
        detalhes.push({ linha: numeroLinha, status: "valida", mensagem: "Pronta para importar." });
        continue;
      }
      const rowId = ID.unique();
      const now = new Date().toISOString();
      const operations = [createOperation("pecas", rowId, {
        nome,
        codigo,
        tipo_veiculo: tipoVeiculo,
        preco_venda: centsToMoney(cents),
        preco_venda_centavos: cents,
        quantidade_estoque: quantidade,
        estoque_minimo: minimo,
        oficina_id: officeId,
        criado_em: now,
      })];
      if (quantidade > 0) {
        operations.push(createOperation("movimentacoes_estoque", ID.unique(), {
          oficina_id: officeId,
          peca_id: rowId,
          os_id: null,
          responsavel_id: profile.user.id,
          origem: "cadastro_inicial",
          quantidade_delta: quantidade,
          saldo_anterior: 0,
          saldo_posterior: quantidade,
          motivo: "Saldo inicial na importação CSV",
          criado_em: now,
        }));
      }
      await startTransaction(tables, operations);
      pecasCriadas += 1;
      importadas += 1;
      detalhes.push({ linha: numeroLinha, status: "importada", mensagem: "Importada." });
    } catch (error) {
      erros += 1;
      detalhes.push({
        linha: numeroLinha,
        status: "erro",
        mensagem: error?.status === 422 ? error.message : "Não foi possível importar esta linha.",
      });
    }
  }
  return {
    resumo: {
      total: linhas.length,
      validas: confirmar ? importadas : validas,
      importadas,
      duplicadas,
      erros,
      pecas_criadas: pecasCriadas,
    },
    detalhes,
  };
}

async function importWorkshopData(tables, profile, body) {
  ownerCheck(profile);
  const confirmar = body.confirmar === true;
  if (confirmar) officeWriteCheck(profile);
  const linhas = body.linhas;
  if (!Array.isArray(linhas) || linhas.length === 0) {
    fail(422, "import_rows_required", "Envie as linhas do CSV para importar.");
  }
  if (linhas.length > IMPORT_MAX_ROWS) {
    fail(422, "import_too_many_rows", "Importe no máximo " + IMPORT_MAX_ROWS + " linhas por arquivo.");
  }
  let resultado;
  if (body.tipo === "clientes_veiculos") {
    resultado = await importClientsVehicles(tables, profile, linhas, confirmar);
  } else if (body.tipo === "pecas") {
    resultado = await importParts(tables, profile, linhas, confirmar);
  } else {
    fail(422, "invalid_import_type", "Tipo de importação inválido.");
  }
  return { confirmado: confirmar, ...resultado };
}

export function isKnownBusinessPath(method, path) {
  const parts = String(path ?? "/")
    .split("?")[0]
    .replace(/\/+$/, "")
    .split("/")
    .filter(Boolean)
    .map((part) => decodeURIComponent(part));

  if (["/clients", "/motorcycles", "/services", "/parts", "/orders", "/reminders", "/finance", "/workshop/settings", "/workshop/team", "/workshop/logo", "/workshop/export", "/workshop/import"].includes(path)) return true;
  if (parts[0] === "clients" && parts.length === 2) return true;
  if (parts[0] === "motorcycles" && parts.length === 2) return true;
  if (parts[0] === "services" && parts.length === 2) return true;
  if (parts[0] === "parts" && parts.length === 2) return true;
  if (parts[0] === "reminders" && parts.length === 2) return true;
  if (parts[0] === "finance" && parts.length === 2) return true;
  if (parts[0] === "orders" && (
    parts.length === 2 ||
    (parts.length === 3 && ["items", "status", "photos", "quote-link"].includes(parts[2])) ||
    (parts.length === 4 && parts[2] === "items") ||
    (parts.length === 4 && parts[2] === "photos" && parts[3] === "init")
  )) return true;
  if (parts[0] === "photos" && parts.length === 3 &&
      ["chunk", "status", "content"].includes(parts[2])) return true;
  if (parts[0] === "photos" && parts.length === 2) return true;
  if (parts[0] === "items" && parts.length === 2) return true;
  return false;
}

export async function handleBusinessRoute({ req, res, tables, profile, json, driveFactory = configuredDrive }) {
  const method = String(req.method ?? "GET").toUpperCase();
  const path = String(req.path ?? "/").split("?")[0].replace(/\/+$/, "") || "/";
  const parts = path.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
  const body = parseBody(req);

  if (method === "GET" && path === "/clients") {
    return json(res, req, { ok: true, data: await listClients(tables, profile) });
  }
  if (parts[0] === "clients" && parts.length === 2 && method === "GET") {
    const client = await getOwned(tables, "clientes", parts[1], profile.oficina.id);
    const assignedOrders = profile.user.papel === "mecanico"
      ? await listRows(tables, T.ordens_servico, profile.oficina.id, [
          Query.equal("mecanico_id", profile.user.id),
          Query.equal("cliente_id", client.$id),
        ])
      : null;
    if (assignedOrders && assignedOrders.length === 0) {
      fail(404, "not_found", "Registro não encontrado.");
    }
    const assignedMotoIds = assignedOrders
      ? new Set(assignedOrders.map((order) => order.moto_id))
      : null;
    const motorcycles = (await listRows(tables, T.motos, profile.oficina.id, [
      Query.equal("cliente_id", client.$id),
      Query.orderAsc("criado_em"),
    ])).filter((moto) => !assignedMotoIds || assignedMotoIds.has(moto.$id));
    return json(res, req, { ok: true, data: { ...client, motos: motorcycles } });
  }
  if (path === "/clients" && method === "POST") {
    const result = await saveClient(tables, profile, body);
    return json(res, req, { ok: true, data: result }, 201);
  }
  if (parts[0] === "clients" && parts.length === 2 && method === "PATCH") {
    const result = await saveClient(tables, profile, body, parts[1]);
    return json(res, req, { ok: true, data: result });
  }
  if (parts[0] === "clients" && parts.length === 2 && method === "DELETE") {
    await deleteClient(tables, profile, parts[1]);
    return json(res, req, { ok: true });
  }

  if (parts[0] === "motorcycles" && method === "GET") {
    const clientId = getRouteQuery(req, "client_id");
    return json(res, req, {
      ok: true,
      data: await listMotorcycles(tables, profile.oficina.id, clientId, profile.user.papel === "mecanico" ? profile.user.id : null),
    });
  }
  if (path === "/motorcycles" && method === "POST") {
    const result = await saveMotorcycle(tables, profile, body);
    return json(res, req, { ok: true, data: result }, 201);
  }
  if (parts[0] === "motorcycles" && parts.length === 2 && method === "PATCH") {
    const result = await saveMotorcycle(tables, profile, body, parts[1]);
    return json(res, req, { ok: true, data: result });
  }
  if (parts[0] === "motorcycles" && parts.length === 2 && method === "DELETE") {
    await deleteMotorcycle(tables, profile, parts[1]);
    return json(res, req, { ok: true });
  }

  if (method === "GET" && path === "/services") {
    ownerCheck(profile);
    return json(res, req, {
      ok: true,
      data: await listCatalog(tables, "servicos_catalogo", profile.oficina.id),
    });
  }
  if (path === "/services" && method === "POST") {
    return json(res, req, { ok: true, data: await saveService(tables, profile, body) }, 201);
  }
  if (parts[0] === "services" && parts.length === 2 && method === "PATCH") {
    return json(res, req, { ok: true, data: await saveService(tables, profile, body, parts[1]) });
  }
  if (parts[0] === "services" && parts.length === 2 && method === "DELETE") {
    await deleteService(tables, profile, parts[1]);
    return json(res, req, { ok: true });
  }

  if (method === "GET" && path === "/parts") {
    ownerCheck(profile);
    completePlanCheck(profile, "Peças e estoque");
    return json(res, req, {
      ok: true,
      data: await listCatalog(tables, "pecas", profile.oficina.id),
    });
  }
  if (path === "/parts" && method === "POST") {
    return json(res, req, { ok: true, data: await savePart(tables, profile, body) }, 201);
  }
  if (parts[0] === "parts" && parts.length === 2 && method === "PATCH") {
    return json(res, req, { ok: true, data: await savePart(tables, profile, body, parts[1]) });
  }
  if (parts[0] === "parts" && parts.length === 2 && method === "DELETE") {
    await deletePart(tables, profile, parts[1]);
    return json(res, req, { ok: true });
  }

  if (method === "GET" && path === "/orders") {
    return json(res, req, { ok: true, data: await listOrders(tables, profile) });
  }
  if (path === "/orders" && method === "POST") {
    return json(res, req, { ok: true, data: await createOrder(tables, profile, body) }, 201);
  }
  if (parts[0] === "orders" && parts.length === 3 && parts[2] === "quote-link" && method === "POST") {
    officeWriteCheck(profile);
    ownerCheck(profile);
    const order = await getOwned(tables, "ordens_servico", parts[1], profile.oficina.id);
    // Reenvio sempre gera um link novo (o anterior é invalidado ao
    // substituir o hash), inclusive após a resposta do cliente: como o
    // token em claro não fica guardado, não há como recuperar o link
    // antigo. Responder continua restrito a OS aguardando resposta.
    const token = randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    await tables.updateRow({
      databaseId: DB,
      tableId: T.ordens_servico,
      rowId: order.$id,
      data: {
        token_publico: hashPublicToken(token),
        token_publico_expira_em: expiresAt,
      },
    });
    return json(res, req, { ok: true, token, expires_at: expiresAt });
  }
  if (parts[0] === "orders" && parts.length === 2 && method === "GET") {
    return json(res, req, { ok: true, data: await buildOrderDetail(tables, profile, parts[1]) });
  }
  if (parts[0] === "orders" && parts.length === 3 && parts[2] === "status" && method === "PATCH") {
    const order = await getOwned(tables, "ordens_servico", parts[1], profile.oficina.id);
    if (profile.user.papel === "mecanico") {
      if (order.mecanico_id !== profile.user.id) {
        fail(404, "not_found", "Registro não encontrado.");
      }
      const allowed =
        (order.status === "aprovado" && body.status === "em_andamento") ||
        (order.status === "em_andamento" && body.status === "pronto");
      if (!allowed) {
        fail(403, "invalid_mechanic_transition", "Funcionários só podem iniciar um atendimento aprovado ou marcá-lo como pronto.");
      }
    } else {
      ownerCheck(profile);
    }
    const result = await updateOrderStatus(tables, profile, parts[1], body.status);
    return json(res, req, { ok: true, data: result });
  }
  if (parts[0] === "orders" && parts.length === 3 && parts[2] === "items" && method === "GET") {
    const order = await getOwned(tables, "ordens_servico", parts[1], profile.oficina.id);
    if (profile.user.papel === "mecanico" && order.mecanico_id !== profile.user.id) fail(404, "not_found", "Registro não encontrado.");
    const items = await listRows(tables, T.os_itens, profile.oficina.id, [
      Query.equal("os_id", parts[1]),
      Query.orderAsc("criado_em"),
    ]);
    return json(res, req, {
      ok: true,
      data: items.map((item) =>
        normalizeMoneyRow(item, [["valor_unitario", "valor_unitario_centavos"]]),
      ),
    });
  }
  if (parts[0] === "orders" && parts.length === 3 && parts[2] === "items" && method === "POST") {
    ownerCheck(profile);
    return json(res, req, {
      ok: true,
      data: await saveOrderItem(tables, profile, parts[1], body),
    }, 201);
  }
  if (parts[0] === "orders" && parts.length === 4 && parts[2] === "items" && method === "PATCH") {
    ownerCheck(profile);
    return json(res, req, {
      ok: true,
      data: await saveOrderItem(tables, profile, parts[1], body, parts[3]),
    });
  }
  if (parts[0] === "orders" && parts.length === 4 && parts[2] === "items" && method === "DELETE") {
    ownerCheck(profile);
    await deleteOrderItem(tables, profile, parts[1], parts[3]);
    return json(res, req, { ok: true });
  }
  if (parts[0] === "items" && parts.length === 2 && method === "PATCH") {
    const item = await getOwned(tables, "os_itens", parts[1], profile.oficina.id);
    return json(res, req, {
      ok: true,
      data: await saveOrderItem(tables, profile, item.os_id, body, item.$id),
    });
  }
  if (parts[0] === "items" && parts.length === 2 && method === "DELETE") {
    const item = await getOwned(tables, "os_itens", parts[1], profile.oficina.id);
    await deleteOrderItem(tables, profile, item.os_id, item.$id);
    return json(res, req, { ok: true });
  }
  if (parts[0] === "orders" && parts.length === 3 && parts[2] === "photos" && method === "GET") {
    const order = await getOwned(tables, "ordens_servico", parts[1], profile.oficina.id);
    if (profile.user.papel === "mecanico" && order.mecanico_id !== profile.user.id) fail(404, "not_found", "Registro não encontrado.");
    const photos = await listRows(tables, T.os_fotos, profile.oficina.id, [
      Query.equal("os_id", parts[1]),
      Query.orderAsc("criado_em"),
    ]);
    return json(res, req, {
      ok: true,
      data: photos.map((photo) => ({
        id: photo.$id,
        // Compatibilidade com o cliente legado: path identifica o arquivo no endpoint /photos/:id/content.
        path: photo.$id,
        nome_arquivo: photo.nome_arquivo,
        mime_type: photo.mime_type,
        tamanho_bytes: photo.tamanho_bytes,
        legenda: photo.legenda,
        status_upload: photo.status_upload,
        criado_em: photo.criado_em,
      })),
    });
  }
  if (parts[0] === "orders" && parts.length === 4 &&
      parts[2] === "photos" && parts[3] === "init" && method === "POST") {
    return json(res, req, {
      ok: true,
      data: await startPhotoUpload(tables, profile, parts[1], body, driveFactory),
    }, 201);
  }
  if (parts[0] === "photos" && parts.length === 3 &&
      parts[2] === "chunk" && method === "POST") {
    return json(res, req, {
      ok: true,
      data: await receivePhotoChunk(tables, profile, parts[1], body, driveFactory),
    });
  }
  if (parts[0] === "photos" && parts.length === 3 &&
      parts[2] === "status" && method === "POST") {
    return json(res, req, {
      ok: true,
      data: await getPhotoUploadStatus(tables, profile, parts[1], body, driveFactory),
    });
  }
  if (parts[0] === "photos" && parts.length === 3 &&
      parts[2] === "content" && method === "GET") {
    return json(res, req, {
      ok: true,
      data: await readPhotoContent(tables, profile, parts[1], driveFactory),
    });
  }
  if (parts[0] === "photos" && parts.length === 2 && method === "PATCH") {
    officeWriteCheck(profile);
    ownerCheck(profile);
    const photo = await getOwned(tables, "os_fotos", parts[1], profile.oficina.id);
    await getOwned(tables, "ordens_servico", photo.os_id, profile.oficina.id);
    const legenda = optionalString(body.legenda, 1000);
    const updated = await tables.updateRow({
      databaseId: DB,
      tableId: T.os_fotos,
      rowId: photo.$id,
      data: { legenda },
    });
    return json(res, req, { ok: true, data: photoOutput(updated) });
  }
  if (parts[0] === "photos" && parts.length === 2 && method === "DELETE") {
    await deletePhoto(tables, profile, parts[1], driveFactory);
    return json(res, req, { ok: true });
  }

  if (method === "GET" && path === "/reminders") {
    ownerCheck(profile);
    completePlanCheck(profile, "Lembretes");
    return json(res, req, {
      ok: true,
      data: await listReminders(tables, profile.oficina.id, getRouteQuery(req, "pending") !== "false"),
    });
  }
  if (path === "/reminders" && method === "POST") {
    // saveReminder valida a posse do veículo antes do papel/plano para não
    // revelar registros de outra oficina.
    return json(res, req, { ok: true, data: await saveReminder(tables, profile, body) }, 201);
  }
  if (parts[0] === "reminders" && parts.length === 2 && method === "PATCH") {
    ownerCheck(profile);
    completePlanCheck(profile, "Lembretes");
    if (body.enviado !== undefined && Object.keys(body).length === 1) {
      officeWriteCheck(profile);
      await getOwned(tables, "lembretes", parts[1], profile.oficina.id);
      return json(res, req, {
        ok: true,
        data: await tables.updateRow({
          databaseId: DB,
          tableId: T.lembretes,
          rowId: parts[1],
          data: { enviado: Boolean(body.enviado) },
        }),
      });
    }
    return json(res, req, { ok: true, data: await saveReminder(tables, profile, body, parts[1]) });
  }
  if (parts[0] === "reminders" && parts.length === 2 && method === "DELETE") {
    officeWriteCheck(profile);
    ownerCheck(profile);
    completePlanCheck(profile, "Lembretes");
    await getOwned(tables, "lembretes", parts[1], profile.oficina.id);
    await tables.deleteRow({ databaseId: DB, tableId: T.lembretes, rowId: parts[1] });
    return json(res, req, { ok: true });
  }

  if (method === "GET" && path === "/finance") {
    ownerCheck(profile);
    completePlanCheck(profile, "Financeiro");
    return json(res, req, { ok: true, data: await listFinance(tables, profile.oficina.id) });
  }
  if (path === "/finance" && method === "POST") {
    return json(res, req, { ok: true, data: await saveFinance(tables, profile, body) }, 201);
  }
  if (parts[0] === "finance" && parts.length === 2 && method === "PATCH") {
    return json(res, req, { ok: true, data: await updateFinance(tables, profile, parts[1], body) });
  }
  if (parts[0] === "finance" && parts.length === 2 && method === "DELETE") {
    officeWriteCheck(profile);
    ownerCheck(profile);
    completePlanCheck(profile, "Financeiro");
    await getOwned(tables, "financeiro", parts[1], profile.oficina.id);
    await tables.deleteRow({ databaseId: DB, tableId: T.financeiro, rowId: parts[1] });
    return json(res, req, { ok: true });
  }

  if (method === "GET" && path === "/workshop/export") {
    return json(res, req, { ok: true, ...await exportWorkshopData(tables, profile, req) });
  }
  if (method === "POST" && path === "/workshop/import") {
    return json(res, req, { ok: true, ...await importWorkshopData(tables, profile, body) });
  }

  if (method === "GET" && path === "/workshop/logo") {
    return json(res, req, { ok: true, ...await getWorkshopLogo(tables, profile, driveFactory) });
  }
  if (method === "POST" && path === "/workshop/logo") {
    const result = await saveWorkshopLogo(tables, profile, body, driveFactory);
    return json(res, req, { ok: true, ...result });
  }
  if (method === "DELETE" && path === "/workshop/logo") {
    const result = await deleteWorkshopLogo(tables, profile, driveFactory);
    return json(res, req, result);
  }

  if (method === "GET" && path === "/workshop/settings") {
    ownerCheck(profile);
    return json(res, req, {
      ok: true,
      data: await getWorkshopSettings(tables, profile),
    });
  }
  if (path === "/workshop/settings" && method === "PATCH") {
    await updateWorkshopSettings(tables, profile, body);
    return json(res, req, { ok: true });
  }
  if (method === "GET" && path === "/workshop/team") {
    ownerCheck(profile);
    return json(res, req, {
      ok: true,
      data: await listTeam(tables, profile),
    });
  }

  return null;
}
