import { Query, ID } from "node-appwrite";

function brazilToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

function addIsoDays(isoDate, days) {
  const date = new Date(String(isoDate) + "T12:00:00.000Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const DATABASE_ID = "6b15f77b001bcdeef805";
const TABLES = Object.freeze({
  oficinas: "6b15f7d10010177bc5f2",
  pagamentos: "om_pagamentos",
  webhook: "om_asaas_webhook",
  eventos: "om_eventos_cobranca",
  notificacoes: "om_notificacoes",
});

function fail(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) {
    return false;
  }
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function isValidAsaasApiUrl(value) {
  return value === "https://api.asaas.com/v3" ||
    value === "https://api-sandbox.asaas.com/v3";
}

async function asaasRequest(path, apiKey, fetchImpl = fetch, apiUrl = "https://api.asaas.com/v3") {
  if (!isValidAsaasApiUrl(apiUrl)) {
    fail(503, "webhook_not_configured", "URL da API de pagamentos não permitida.");
  }
  const response = await fetchImpl(apiUrl + path, {
    method: "GET",
    headers: {
      access_token: apiKey,
      Accept: "application/json",
      "User-Agent": "OficioDoMotor/1.0",
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    fail(502, "asaas_verification_failed", "Não foi possível verificar a cobrança no Asaas.");
  }
  return data;
}

async function listBy(tables, tableId, column, value) {
  const result = await tables.listRows({
    databaseId: DATABASE_ID,
    tableId,
    queries: [Query.equal(column, value), Query.limit(2)],
    total: false,
  });
  return result.rows;
}

async function getRowOrNull(tables, tableId, rowId) {
  try {
    return await tables.getRow({ databaseId: DATABASE_ID, tableId, rowId });
  } catch (error) {
    if (Number(error?.code) === 404 || error?.type === "row_not_found") return null;
    throw error;
  }
}

function nextSubscriptionPeriod(office, today) {
  let baseDate = today;
  let preserve = false;
  const currentDue = String(office.vencimento_assinatura ?? "");
  const currentTrial = String(office.teste_ate ?? "");
  if (
    office.status_assinatura === "ativo" &&
    /^\d{4}-\d{2}-\d{2}$/.test(currentDue) &&
    currentDue >= today
  ) {
    baseDate = currentDue;
    preserve = true;
  } else if (
    office.status_assinatura === "teste" &&
    /^\d{4}-\d{2}-\d{2}$/.test(currentTrial) &&
    currentTrial >= today
  ) {
    baseDate = currentTrial;
    preserve = true;
  }
  const cycleDay = preserve
    ? Number(office.dia_ciclo || Number(baseDate.slice(8, 10)))
    : Number(today.slice(8, 10));
  const startDate = preserve ? addIsoDays(baseDate, 1) : today;
  const base = new Date(baseDate + "T12:00:00.000Z");
  const year = base.getUTCFullYear() + (base.getUTCMonth() === 11 ? 1 : 0);
  const month = (base.getUTCMonth() + 1) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const due = new Date(Date.UTC(year, month, Math.min(Math.max(cycleDay, 1), lastDay), 12));
  return {
    startDate,
    dueDate: due.toISOString().slice(0, 10),
    cycleDay,
    preserved: preserve,
  };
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
      // Preserve the original error.
    }
    throw error;
  }
}

function makeWebhookOperation(eventId, paymentId, eventType, now) {
  return {
    action: "create",
    databaseId: DATABASE_ID,
    tableId: TABLES.webhook,
    rowId: ID.unique(),
    data: {
      evento_id: eventId,
      pagamento_id: paymentId,
      tipo_evento: eventType,
      processado_em: now,
      criado_em: now,
    },
  };
}

export async function handleAsaasWebhook({
  req,
  res,
  tables,
  json,
  env = process.env,
  fetchImpl = fetch,
}) {
  const expectedToken = env.ASAAS_WEBHOOK_TOKEN;
  const apiKey = env.ASAAS_API_KEY;
  if (
    !expectedToken ||
    !apiKey ||
    !isValidAsaasApiUrl(env.ASAAS_API_URL)
  ) {
    return json(res, req, { error: "webhook_not_configured" }, 503);
  }
  const receivedToken = req.headers?.["asaas-access-token"] ?? "";
  if (!safeEqual(receivedToken, expectedToken)) {
    return json(res, req, { error: "unauthorized" }, 401);
  }

  let event;
  try {
    event = req.bodyJson && typeof req.bodyJson === "object"
      ? req.bodyJson
      : JSON.parse(String(req.bodyText ?? "{}"));
  } catch {
    return json(res, req, { error: "invalid_payload" }, 400);
  }

  const eventId = typeof event?.id === "string" ? event.id : "";
  const eventType = typeof event?.event === "string" ? event.event : "";
  const paymentId = typeof event?.payment?.id === "string" ? event.payment.id : "";
  if (!eventId || eventId.length > 160 || !eventType || !paymentId) {
    return json(res, req, { received: true, ignored: true });
  }
  if (eventType !== "PAYMENT_RECEIVED") {
    return json(res, req, { received: true, ignored: true });
  }

  const previousEvents = await listBy(tables, TABLES.webhook, "evento_id", eventId);
  if (previousEvents.length) {
    return json(res, req, { received: true, duplicate: true });
  }

  const payment = await asaasRequest("/payments/" + encodeURIComponent(paymentId), apiKey, fetchImpl, env.ASAAS_API_URL);
  if (payment.status !== "RECEIVED" || payment.billingType !== "PIX") {
    return json(res, req, { received: true, ignored: true, reason: "payment_not_received_as_pix" });
  }
  const amount = Number(payment.value);
  if (!Number.isFinite(amount) || amount <= 0) {
    return json(res, req, { error: "invalid_payment_amount" }, 400);
  }

  const qrId = typeof payment.pixQrCodeId === "string" ? payment.pixQrCodeId : "";
  const externalReference = typeof payment.externalReference === "string"
    ? payment.externalReference
    : "";
  if (!qrId) {
    return json(res, req, { received: true, ignored: true, reason: "missing_static_qr_reference" });
  }
  const qrMatches = await listBy(tables, TABLES.pagamentos, "asaas_pix_qrcode_id", qrId);
  if (qrMatches.length !== 1) {
    return json(res, req, { received: true, ignored: true, reason: "unlinked_qr_reference" });
  }
  const local = qrMatches[0];
  if (
    (externalReference && local.$id !== externalReference) ||
    local.provedor !== "asaas" ||
    local.asaas_pix_qrcode_id !== qrId
  ) {
    return json(res, req, { error: "payment_reference_mismatch" }, 400);
  }
  if (local.asaas_payment_id && local.asaas_payment_id !== paymentId) {
    return json(res, req, { error: "payment_id_conflict" }, 409);
  }
  if (Math.round(amount * 100) !== Number(local.valor_centavos)) {
    return json(res, req, { error: "payment_amount_mismatch" }, 400);
  }

  const existingEvent = await listBy(tables, TABLES.webhook, "evento_id", eventId);
  if (existingEvent.length) {
    return json(res, req, { received: true, duplicate: true });
  }

  const office = await getRowOrNull(tables, TABLES.oficinas, local.oficina_id);
  if (!office) return json(res, req, { error: "workshop_not_found" }, 404);
  const now = new Date().toISOString();

  if (local.status === "confirmado") {
    await commit(tables, [
      makeWebhookOperation(eventId, local.$id, eventType, now),
    ]);
    return json(res, req, {
      received: true,
      processed: true,
      duplicatePayment: true,
      dueDate: local.novo_vencimento ?? office.vencimento_assinatura ?? null,
    });
  }
  if (!["aguardando_pagamento", "expirado", "cancelado"].includes(local.status)) {
    return json(res, req, { error: "payment_not_pending" }, 409);
  }

  const period = nextSubscriptionPeriod(office, brazilToday());
  const operations = [
    makeWebhookOperation(eventId, local.$id, eventType, now),
    {
      action: "update",
      databaseId: DATABASE_ID,
      tableId: TABLES.pagamentos,
      rowId: local.$id,
      data: {
        asaas_payment_id: paymentId,
        asaas_status: "RECEIVED",
        status: "confirmado",
        confirmado_em: now,
        confirmado_por: null,
        periodo_inicio: period.startDate,
        vencimento_anterior: office.vencimento_assinatura ?? null,
        novo_vencimento: period.dueDate,
        dia_ciclo: period.cycleDay,
        motivo_rejeicao: null,
        active_payment_key: null,
      },
    },
    {
      action: "update",
      databaseId: DATABASE_ID,
      tableId: TABLES.oficinas,
      rowId: office.$id,
      data: {
        plano: local.plano,
        status_assinatura: "ativo",
        vencimento_assinatura: period.dueDate,
        dia_ciclo: period.cycleDay,
        cancelamento_agendado: false,
        cancelamento_solicitado_em: null,
      },
    },
    {
      action: "create",
      databaseId: DATABASE_ID,
      tableId: TABLES.eventos,
      rowId: ID.unique(),
      data: {
        oficina_id: office.$id,
        pagamento_id: local.$id,
        comprovante_id: null,
        evento: "pagamento_asaas_confirmado",
        ator_id: null,
        detalhes: JSON.stringify({
          valor_centavos: local.valor_centavos,
          plano: local.plano,
          periodo_inicio: period.startDate,
          vencimento: period.dueDate,
          asaas_payment_id: paymentId,
          preservou_tempo_restante: period.preserved,
        }),
        criado_em: now,
      },
    },
    {
      action: "create",
      databaseId: DATABASE_ID,
      tableId: TABLES.notificacoes,
      rowId: ID.unique(),
      data: {
        oficina_id: office.$id,
        pagamento_id: local.$id,
        tipo: "pagamento_confirmado",
        titulo: "Pagamento confirmado",
        mensagem: "Seu PIX foi confirmado automaticamente. Seu acesso está ativo até " + period.dueDate.split("-").reverse().join("/") + ".",
        criado_em: now,
        lida_em: null,
      },
    },
  ];

  try {
    await commit(tables, operations);
  } catch (error) {
    if (Number(error?.code) === 409 || error?.type === "row_already_exists") {
      const duplicates = await listBy(tables, TABLES.webhook, "evento_id", eventId);
      if (duplicates.length) {
        return json(res, req, { received: true, duplicate: true });
      }
    }
    throw error;
  }

  return json(res, req, {
    received: true,
    processed: true,
    dueDate: period.dueDate,
  });
}
