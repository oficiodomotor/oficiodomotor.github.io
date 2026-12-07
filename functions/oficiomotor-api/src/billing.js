import { ID, Query } from "node-appwrite";

const DATABASE_ID = "6b15f77b001bcdeef805";
const TABLES = Object.freeze({
  oficinas: "6b15f7d10010177bc5f2",
  pagamentos: "om_pagamentos",
  planos: "om_planos_cobranca",
  eventos: "om_eventos_cobranca",
  notificacoes: "om_notificacoes",
});

function fail(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}

function ownerCheck(profile) {
  if (profile.user.papel !== "dono") {
    fail(403, "owner_required", "Somente o dono da oficina pode acessar a cobrança.");
  }
}

function writableCheck(profile) {
  if (!profile.podeGravar) {
    fail(423, "subscription_read_only", "A assinatura não permite novas alterações.");
  }
}

function centsToMoney(value) {
  return Number(Number(value || 0) / 100).toFixed(2);
}

function normalizePayment(row) {
  return {
    ...row,
    valor: Number(row.valor_centavos || 0) / 100,
  };
}

export async function ensureBillingPlans(tables) {
  const defaults = [
    { plano: "basico", preco_centavos: 4990 },
    { plano: "completo", preco_centavos: 7990 },
  ];
  let listed = await tables.listRows({
    databaseId: DATABASE_ID,
    tableId: TABLES.planos,
    queries: [Query.limit(20)],
    total: false,
  });
  const present = new Set(listed.rows.map((row) => row.plano));
  for (const plan of defaults) {
    if (present.has(plan.plano)) continue;
    try {
      await tables.createRow({
        databaseId: DATABASE_ID,
        tableId: TABLES.planos,
        rowId: ID.unique(),
        data: {
          ...plan,
          atualizado_em: new Date().toISOString(),
          atualizado_por: null,
        },
      });
    } catch (error) {
      if (Number(error?.code) !== 409 && error?.type !== "row_already_exists") throw error;
    }
  }
  listed = await tables.listRows({
    databaseId: DATABASE_ID,
    tableId: TABLES.planos,
    queries: [Query.limit(20)],
    total: false,
  });
  return listed.rows;
}

async function getBody(req) {
  if (req.bodyJson && typeof req.bodyJson === "object" && !Array.isArray(req.bodyJson)) {
    return req.bodyJson;
  }
  if (typeof req.bodyText !== "string" || !req.bodyText) return {};
  try {
    const body = JSON.parse(req.bodyText);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      fail(400, "invalid_json", "O corpo deve ser um objeto JSON.");
    }
    return body;
  } catch (error) {
    if (error?.status) throw error;
    fail(400, "invalid_json", "JSON inválido.");
  }
}

function getRouteQuery(req, key) {
  const value = req.query?.[key];
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function isValidAsaasApiUrl(value) {
  return value === "https://api.asaas.com/v3" ||
    value === "https://api-sandbox.asaas.com/v3";
}

async function asaasRequest(path, apiKey, init = {}, fetchImpl = fetch, apiUrl = "https://api.asaas.com/v3") {
  if (!isValidAsaasApiUrl(apiUrl)) {
    fail(503, "billing_not_configured", "URL da API de pagamentos não permitida.");
  }
  const response = await fetchImpl(apiUrl + path, {
    ...init,
    headers: {
      access_token: apiKey,
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": "OficioDoMotor/1.0",
      ...(init.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = Array.isArray(data?.errors)
      ? data.errors.map((item) => item?.description).filter(Boolean).join("; ")
      : "";
    fail(502, "asaas_request_failed", message || "Falha ao comunicar com o Asaas.");
  }
  return data;
}

async function listRows(tables, tableId, officeId, queries = []) {
  const result = await tables.listRows({
    databaseId: DATABASE_ID,
    tableId,
    queries: [
      Query.equal("oficina_id", officeId),
      ...queries,
      Query.limit(100),
    ],
    total: false,
  });
  return result.rows;
}

async function reconcileExpiredPayments(tables, officeId, apiKey, fetchImpl, apiUrl) {
  const pending = await listRows(tables, TABLES.pagamentos, officeId, [
    Query.equal("status", "aguardando_pagamento"),
  ]);
  const now = Date.now();
  for (const row of pending) {
    const expiry = Date.parse(row.pix_expira_em || "");
    if (!Number.isFinite(expiry) || expiry > now || !row.asaas_pix_qrcode_id) continue;
    try {
      const query = "?pixQrCodeId=" + encodeURIComponent(row.asaas_pix_qrcode_id) +
        "&billingType=PIX&limit=100&offset=0";
      const provider = await asaasRequest("/payments" + query, apiKey, {}, fetchImpl, apiUrl);
      if (!Array.isArray(provider?.data)) continue;
      const received = provider.data.some((payment) =>
        (payment?.status === "RECEIVED" || payment?.status === "CONFIRMED") &&
        payment?.billingType === "PIX" &&
        payment?.pixQrCodeId === row.asaas_pix_qrcode_id
      );
      if (received) continue;
      await tables.updateRow({
        databaseId: DATABASE_ID,
        tableId: TABLES.pagamentos,
        rowId: row.$id,
        data: {
          status: "expirado",
          asaas_status: "EXPIRED",
          active_payment_key: null,
        },
      });
    } catch {
      // If Asaas cannot be queried, never expire or unlock an ambiguous payment.
    }
  }
}

async function createEventAndNotification(tables, officeId, paymentId, userId, now) {
  const operations = [
    {
      action: "create",
      databaseId: DATABASE_ID,
      tableId: TABLES.eventos,
      rowId: ID.unique(),
      data: {
        oficina_id: officeId,
        pagamento_id: paymentId,
        comprovante_id: null,
        evento: "pagamento_asaas_solicitado",
        ator_id: userId,
        detalhes: JSON.stringify({ provedor: "asaas" }),
        criado_em: now,
      },
    },
    {
      action: "create",
      databaseId: DATABASE_ID,
      tableId: TABLES.notificacoes,
      rowId: ID.unique(),
      data: {
        oficina_id: officeId,
        pagamento_id: paymentId,
        tipo: "cobranca_gerada",
        titulo: "PIX gerado",
        mensagem: "O QR Code PIX está disponível para pagamento.",
        criado_em: now,
        lida_em: null,
      },
    },
  ];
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
      // Preserve the original failure.
    }
    throw error;
  }
}

export function isKnownBillingPath(method, path) {
  const normalized = String(path ?? "/").split("?")[0].replace(/\/+$/, "") || "/";
  return (
    (method === "GET" && ["/billing/plans", "/billing/payments"].includes(normalized)) ||
    (method === "POST" && ["/billing/pix", "/billing/cancel"].includes(normalized))
  );
}

export async function handleBillingRoute({
  req,
  res,
  tables,
  profile,
  json,
  fetchImpl = fetch,
  env = process.env,
}) {
  const method = String(req.method ?? "GET").toUpperCase();
  const path = String(req.path ?? "/").split("?")[0].replace(/\/+$/, "") || "/";
  const officeId = profile.oficina.id;

  if (method === "GET" && path === "/billing/plans") {
    const rows = await ensureBillingPlans(tables);
    return json(res, req, {
      ok: true,
      data: rows.map((row) => ({
        ...row,
        preco: Number(row.preco_centavos || 0) / 100,
      })),
    });
  }

  if (method === "GET" && path === "/billing/payments") {
    ownerCheck(profile);
    if (env.ASAAS_API_KEY && isValidAsaasApiUrl(env.ASAAS_API_URL)) {
      await reconcileExpiredPayments(tables, officeId, env.ASAAS_API_KEY, fetchImpl, env.ASAAS_API_URL);
    }
    const payments = await listRows(tables, TABLES.pagamentos, officeId, [
      Query.orderDesc("criado_em"),
    ]);
    return json(res, req, { ok: true, data: payments.map(normalizePayment) });
  }

  if (method === "POST" && path === "/billing/cancel") {
    writableCheck(profile);
    ownerCheck(profile);
    const office = await tables.getRow({
      databaseId: DATABASE_ID,
      tableId: TABLES.oficinas,
      rowId: officeId,
    });
    const due = String(office.vencimento_assinatura ?? "");
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    if (
      office.status_assinatura !== "ativo" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(due) ||
      due < today
    ) {
      fail(409, "no_active_paid_period", "Não há período pago ativo para agendar o cancelamento.");
    }
    const now = new Date().toISOString();
    const operations = [
      {
        action: "update",
        databaseId: DATABASE_ID,
        tableId: TABLES.oficinas,
        rowId: officeId,
        data: {
          cancelamento_agendado: true,
          cancelamento_solicitado_em: now,
        },
      },
      {
        action: "create",
        databaseId: DATABASE_ID,
        tableId: TABLES.eventos,
        rowId: ID.unique(),
        data: {
          oficina_id: officeId,
          pagamento_id: null,
          comprovante_id: null,
          evento: "cancelamento_agendado",
          ator_id: profile.user.id,
          detalhes: JSON.stringify({ vencimento_assinatura: due }),
          criado_em: now,
        },
      },
      {
        action: "create",
        databaseId: DATABASE_ID,
        tableId: TABLES.notificacoes,
        rowId: ID.unique(),
        data: {
          oficina_id: officeId,
          pagamento_id: null,
          tipo: "cancelamento_agendado",
          titulo: "Cancelamento agendado",
          mensagem: "Sua assinatura não será renovada. O acesso permanece até o fim do período pago.",
          criado_em: now,
          lida_em: null,
        },
      },
    ];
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
        // Preserve the original failure.
      }
      throw error;
    }
    return json(res, req, { ok: true, cancelamento_agendado: true, vencimento_assinatura: due });
  }

  if (method === "POST" && path === "/billing/pix") {
    writableCheck(profile);
    ownerCheck(profile);
    const body = await getBody(req);
    const plan = String(body.plano ?? "");
    if (!["basico", "completo"].includes(plan)) {
      fail(422, "invalid_plan", "Plano inválido.");
    }
    const apiKey = env.ASAAS_API_KEY;
    if (!apiKey || !isValidAsaasApiUrl(env.ASAAS_API_URL)) {
      fail(503, "billing_not_configured", "A integração de pagamentos não está configurada para produção.");
    }
    const office = await tables.getRow({
      databaseId: DATABASE_ID,
      tableId: TABLES.oficinas,
      rowId: officeId,
    });
    if (!office || !office.$id) fail(404, "workshop_not_found", "Oficina não encontrada.");

    await reconcileExpiredPayments(tables, officeId, apiKey, fetchImpl, env.ASAAS_API_URL);
    await ensureBillingPlans(tables);
    const [planRows, openPayments] = await Promise.all([
      tables.listRows({
        databaseId: DATABASE_ID,
        tableId: TABLES.planos,
        queries: [Query.equal("plano", plan), Query.limit(1)],
        total: false,
      }),
      listRows(tables, TABLES.pagamentos, officeId, [
        Query.equal("active_payment_key", officeId),
      ]),
    ]);
    const planRow = planRows.rows[0];
    if (!planRow || !Number.isSafeInteger(Number(planRow.preco_centavos)) || Number(planRow.preco_centavos) <= 0) {
      fail(409, "plan_price_unavailable", "O preço deste plano não está configurado.");
    }
    if (openPayments.length) {
      const existing = openPayments[0];
      if (
        existing.provedor === "asaas" &&
        existing.status === "aguardando_pagamento" &&
        existing.pix_payload &&
        existing.pix_encoded_image
      ) {
        return json(res, req, { ok: true, paymentId: existing.$id, expiresAt: existing.pix_expira_em, duplicate: true });
      }
      fail(409, "open_payment_exists", "Já existe uma cobrança em aberto. Atualize a tela ou contate o suporte antes de tentar novamente.");
    }

    const now = new Date().toISOString();
    const paymentId = ID.unique();
    const amountCents = Number(planRow.preco_centavos);
    try {
      await tables.createRow({
        databaseId: DATABASE_ID,
        tableId: TABLES.pagamentos,
        rowId: paymentId,
        data: {
          oficina_id: officeId,
          plano: plan,
          valor_centavos: amountCents,
          status: "aguardando_pagamento",
          criado_em: now,
          criado_por: profile.user.id,
          confirmado_em: null,
          confirmado_por: null,
          periodo_inicio: null,
          vencimento_anterior: null,
          novo_vencimento: null,
          dia_ciclo: null,
          motivo_rejeicao: null,
          provedor: "asaas",
          asaas_payment_id: null,
          asaas_status: "PENDING",
          pix_payload: null,
          pix_encoded_image: null,
          pix_expira_em: null,
          asaas_pix_qrcode_id: null,
          active_payment_key: officeId,
        },
      });
    } catch (error) {
      if (Number(error?.code) !== 409 && error?.type !== "row_already_exists") throw error;
      const raced = await listRows(tables, TABLES.pagamentos, officeId, [
        Query.equal("active_payment_key", officeId),
      ]);
      const existing = raced[0];
      if (
        existing?.provedor === "asaas" &&
        existing.status === "aguardando_pagamento" &&
        existing.pix_payload &&
        existing.pix_encoded_image
      ) {
        return json(res, req, {
          ok: true,
          paymentId: existing.$id,
          expiresAt: existing.pix_expira_em,
          duplicate: true,
        });
      }
      fail(409, "open_payment_exists", "Já existe uma cobrança em aberto. Atualize a tela ou contate o suporte antes de tentar novamente.");
    }

    let qrId = null;
    let qrPayload = null;
    let qrEncodedImage = null;
    let expirationDate = null;
    let qrAttempted = false;
    try {
      const keys = await asaasRequest("/pix/addressKeys?offset=0&limit=100", apiKey, {}, fetchImpl, env.ASAAS_API_URL);
      const activeKey = Array.isArray(keys?.data)
        ? keys.data.find((item) => item?.status === "ACTIVE" && typeof item?.key === "string")
        : null;
      if (!activeKey?.key) {
        fail(503, "asaas_pix_key_missing", "Não foi encontrada uma chave PIX ativa na conta Asaas.");
      }
      qrAttempted = true;
      const qr = await asaasRequest("/pix/qrCodes/static", apiKey, {
        method: "POST",
        body: JSON.stringify({
          addressKey: activeKey.key,
          description: "Ofício do Motor - Plano " + (plan === "completo" ? "Completo" : "Básico"),
          value: amountCents / 100,
          format: "ALL",
          expirationSeconds: 10800,
          allowsMultiplePayments: false,
          externalReference: paymentId,
        }),
      }, fetchImpl, env.ASAAS_API_URL);
      qrId = typeof qr?.id === "string" ? qr.id : null;
      qrPayload = typeof qr?.payload === "string" ? qr.payload : null;
      qrEncodedImage = typeof qr?.encodedImage === "string" ? qr.encodedImage : null;
      expirationDate = typeof qr?.expirationDate === "string"
        ? qr.expirationDate
        : new Date(Date.now() + 10800000).toISOString();
      if (!qrId || !qrPayload || !qrEncodedImage) {
        fail(502, "asaas_qr_incomplete", "O Asaas não retornou o QR Code PIX completo.");
      }
      const saved = await tables.updateRow({
        databaseId: DATABASE_ID,
        tableId: TABLES.pagamentos,
        rowId: paymentId,
        data: {
          asaas_pix_qrcode_id: qrId,
          asaas_status: "PENDING",
          pix_payload: qrPayload,
          pix_encoded_image: qrEncodedImage,
          pix_expira_em: expirationDate,
        },
      });
      await createEventAndNotification(tables, officeId, paymentId, profile.user.id, now);
      return json(res, req, { ok: true, paymentId, expiresAt: saved.pix_expira_em });
    } catch (error) {
      if (!qrAttempted) {
        await tables.updateRow({
          databaseId: DATABASE_ID,
          tableId: TABLES.pagamentos,
          rowId: paymentId,
          data: {
            status: "cancelado",
            asaas_status: "CANCELLED",
            active_payment_key: null,
          },
        }).catch(() => null);
      } else if (qrId) {
        await tables.updateRow({
          databaseId: DATABASE_ID,
          tableId: TABLES.pagamentos,
          rowId: paymentId,
          data: {
            asaas_pix_qrcode_id: qrId,
            asaas_status: "PENDING",
            pix_payload: qrPayload,
            pix_encoded_image: qrEncodedImage,
            pix_expira_em: expirationDate,
          },
        }).catch(() => null);
      }
      throw error;
    }
  }

  return null;
}
