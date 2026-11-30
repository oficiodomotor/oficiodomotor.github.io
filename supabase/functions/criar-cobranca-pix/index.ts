import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { classifyReceivedPixPayments, decideQrFailureAction } from "../_shared/qr-cleanup.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

async function asaas(path: string, apiKey: string, apiBase: string, init?: RequestInit) {
  const response = await fetch(apiBase + path, {
    ...init,
    headers: {
      "access_token": apiKey,
      "Content-Type": "application/json",
      "Accept": "application/json",
      "User-Agent": "OficioDoMotor/1.0",
      ...(init?.headers ?? {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = Array.isArray(data?.errors)
      ? data.errors.map((e: { description?: string }) => e.description).filter(Boolean).join("; ")
      : "Falha ao comunicar com o Asaas.";
    throw new Error(message || "Falha ao comunicar com o Asaas.");
  }
  return data;
}

async function consultarPagamentoRecebidoQr(qrId: string, apiKey: string, apiBase: string): Promise<boolean | null> {
  try {
    const params = new URLSearchParams({
      pixQrCodeId: qrId,
      billingType: "PIX",
      limit: "100",
      offset: "0",
    });
    const response = await fetch(apiBase + "/payments?" + params.toString(), {
      method: "GET",
      headers: {
        "access_token": apiKey,
        "Accept": "application/json",
        "User-Agent": "OficioDoMotor/1.0",
      },
    });
    if (!response.ok) return null;
    const result = await response.json().catch(() => null);
    return classifyReceivedPixPayments(result?.data, qrId);
  } catch {
    return null;
  }
}

async function deletarQrStatic(qrId: string, apiKey: string, apiBase: string): Promise<boolean> {
  try {
    const response = await fetch(apiBase + "/pix/qrCodes/static/" + encodeURIComponent(qrId), {
      method: "DELETE",
      headers: {
        "access_token": apiKey,
        "Accept": "application/json",
        "User-Agent": "OficioDoMotor/1.0",
      },
    });
    if (response.ok || response.status === 404) return true;
    console.error("ASAAS_ORPHAN_QR_DELETE_FAILED", JSON.stringify({ status: response.status }));
    return false;
  } catch {
    console.error("ASAAS_ORPHAN_QR_DELETE_FAILED", JSON.stringify({ reason: "network_error" }));
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ success: false, error: "Método não permitido." }, 405);

  let pagamentoId: string | null = null;
  let qrCreationAttempted = false;
  let qrId: string | null = null;
  let qrPayload: string | null = null;
  let qrEncodedImage: string | null = null;
  let qrExpiresAt: string | null = null;
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const apiKey = Deno.env.get("ASAAS_API_KEY");
  const apiBase = Deno.env.get("ASAAS_API_URL");
  const authHeader = req.headers.get("Authorization");

  if (!apiKey || !apiBase || !serviceKey || !supabaseUrl || !anonKey) {
    return json({ success: false, error: "Integração de pagamentos não configurada." }, 503);
  }
  if (apiBase !== "https://api.asaas.com/v3") {
    return json({ success: false, error: "Este ambiente aceita somente a API de produção do Asaas." }, 503);
  }
  if (!authHeader) return json({ success: false, error: "Sessão não autenticada." }, 401);

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  try {
    const { data: userData, error: authError } = await userClient.auth.getUser();
    const user = userData.user;
    if (authError || !user) return json({ success: false, error: "Sessão expirada. Entre novamente." }, 401);

    const body = await req.json();
    const plano = body?.plano;
    if (!["basico", "completo"].includes(plano)) return json({ success: false, error: "Plano inválido." }, 400);

    const { data: dono, error: donoError } = await userClient.rpc("sou_dono");
    if (donoError || dono !== true) return json({ success: false, error: "Somente o responsável pela oficina pode solicitar a cobrança." }, 403);

    const { data: vinculo, error: vinculoError } = await admin.from("usuarios").select("oficina_id").eq("id", user.id).single();
    if (vinculoError || !vinculo) return json({ success: false, error: "Cadastro da oficina não encontrado." }, 404);

    const { data: oficina, error: oficinaError } = await admin.from("oficinas").select("id,nome").eq("id", vinculo.oficina_id).single();
    if (oficinaError || !oficina) return json({ success: false, error: "Oficina não encontrada." }, 404);

    const { data: planoDb, error: planoError } = await admin.from("planos_cobranca").select("preco").eq("plano", plano).single();
    if (planoError || !planoDb) return json({ success: false, error: "Preço do plano não configurado." }, 400);

    const { data: novoPagamento, error: pagamentoError } = await userClient.rpc("solicitar_pagamento_asaas", { p_plano: plano });
    if (pagamentoError || !novoPagamento) {
      return json({ success: false, error: pagamentoError?.message?.includes("cobrança em aberto") ? pagamentoError.message : "Não foi possível iniciar a cobrança. " + (pagamentoError?.message ?? "") }, 409);
    }
    pagamentoId = novoPagamento;

    // addressKey expects the Pix key value, not the Asaas key-record ID.
    const keys = await asaas("/pix/addressKeys?offset=0&limit=100", apiKey, apiBase);
    const activeKey = Array.isArray(keys?.data)
      ? keys.data.find((key: { key?: string; status?: string }) => key?.status === "ACTIVE" && key?.key)
      : null;
    if (!activeKey?.key) throw new Error("Não encontramos uma chave Pix ativa na conta Asaas. Verifique a chave cadastrada.");

    // Static QR: no payer/customer registration is required. It is fixed-value,
    // single-use and expires after 3 hours. Asaas creates the payment on receipt.
    qrCreationAttempted = true;
    const qr = await asaas("/pix/qrCodes/static", apiKey, apiBase, {
      method: "POST",
      body: JSON.stringify({
        addressKey: activeKey.key,
        description: "Ofício do Motor - Plano " + (plano === "completo" ? "Completo" : "Básico"),
        value: Number(planoDb.preco),
        format: "ALL",
        expirationSeconds: 10800,
        allowsMultiplePayments: false,
        externalReference: pagamentoId,
      }),
    });

    // Capture provider identifiers immediately so any later failure can clean up
    // the QR or preserve a traceable pending payment.
    qrId = typeof qr?.id === "string" && qr.id.length ? qr.id : null;
    qrPayload = typeof qr?.payload === "string" && qr.payload.length ? qr.payload : null;
    qrEncodedImage = typeof qr?.encodedImage === "string" && qr.encodedImage.length ? qr.encodedImage : null;
    qrExpiresAt = typeof qr?.expirationDate === "string"
      ? qr.expirationDate
      : new Date(Date.now() + 10800 * 1000).toISOString();

    if (!qrId || !qrPayload) throw new Error("O Asaas não retornou o identificador e o código do QR Code Pix.");
    if (!qrEncodedImage) throw new Error("O Asaas não retornou a imagem do QR Code Pix.");

    const expiresAt = qrExpiresAt;
    const { data: savedPayment, error: updateError } = await admin.from("pagamentos_assinatura").update({
      asaas_pix_qrcode_id: qrId,
      asaas_status: "PENDING",
      pix_payload: qrPayload,
      pix_encoded_image: qrEncodedImage,
      pix_expira_em: expiresAt,
    }).eq("id", pagamentoId).eq("status", "aguardando_pagamento").select("id").maybeSingle();

    if (updateError || !savedPayment) throw new Error("O QR Code foi criado, mas não foi possível vinculá-lo ao pagamento local. Não tente pagar; contate o suporte.");
    return json({ success: true, paymentId: pagamentoId, expiresAt });
  } catch (error) {
    let responseStatus = 400;
    let recoveryMessage: string | null = null;

    try {
      if (pagamentoId) {
        const { data: currentPayment, error: lookupError } = qrId
          ? await admin.from("pagamentos_assinatura")
              .select("asaas_pix_qrcode_id")
              .eq("id", pagamentoId)
              .maybeSingle()
          : { data: null, error: null };

        const action = decideQrFailureAction({
          creationAttempted: qrCreationAttempted,
          qrId,
          lookupSucceeded: !lookupError,
          persistedQrId: currentPayment?.asaas_pix_qrcode_id ?? null,
        });

        if (action === "cancel-local") {
          const { error: cancelError } = await admin.from("pagamentos_assinatura")
            .update({ status: "cancelado" })
            .eq("id", pagamentoId)
            .eq("status", "aguardando_pagamento")
            .is("asaas_pix_qrcode_id", null);
          if (cancelError) console.error("LOCAL_PIX_PAYMENT_CANCEL_FAILED", JSON.stringify({ pagamentoId }));
        } else if (action === "delete-orphan" && qrId && apiKey && apiBase) {
          // Never delete a QR while Asaas reports a received payment or its
          // payment list cannot be verified. A late webhook must retain its link.
          const received = await consultarPagamentoRecebidoQr(qrId, apiKey, apiBase);
          if (received !== false) {
            responseStatus = 502;
            if (!currentPayment?.asaas_pix_qrcode_id) {
              const { data: recovered, error: recoveryError } = await admin.from("pagamentos_assinatura")
                .update({
                  asaas_pix_qrcode_id: qrId,
                  asaas_status: received ? "RECEIVED" : "PENDING",
                  pix_payload: qrPayload,
                  pix_encoded_image: qrEncodedImage,
                  pix_expira_em: qrExpiresAt,
                })
                .eq("id", pagamentoId)
                .eq("status", "aguardando_pagamento")
                .is("asaas_pix_qrcode_id", null)
                .select("id")
                .maybeSingle();

              if (recoveryError || !recovered) {
                console.error("LOCAL_PIX_QR_RECOVERY_LINK_FAILED", JSON.stringify({ pagamentoId }));
              } else {
                recoveryMessage = received
                  ? "O Asaas já identificou um pagamento para este QR. A referência foi preservada para confirmação. Atualize a tela e contate o suporte."
                  : "Não foi possível confirmar se o QR foi pago. A referência foi preservada para conferência. Não tente novamente; atualize a tela e contate o suporte.";
              }
            }
          } else {
            const qrRemoved = await deletarQrStatic(qrId, apiKey, apiBase);
            responseStatus = qrRemoved ? 400 : 502;
            if (!currentPayment?.asaas_pix_qrcode_id) {
              if (qrRemoved) {
                // Keep the QR ID even after deletion so a payment racing with
                // cleanup can still be matched by a later webhook/reconciliation.
                const { error: cancelError } = await admin.from("pagamentos_assinatura")
                  .update({
                    status: "cancelado",
                    asaas_status: "CANCELLED",
                    asaas_pix_qrcode_id: qrId,
                    pix_payload: qrPayload,
                    pix_encoded_image: qrEncodedImage,
                    pix_expira_em: qrExpiresAt,
                  })
                  .eq("id", pagamentoId)
                  .eq("status", "aguardando_pagamento")
                  .is("asaas_pix_qrcode_id", null);
                if (cancelError) {
                  console.error("LOCAL_PIX_PAYMENT_CANCEL_FAILED", JSON.stringify({ pagamentoId }));
                  responseStatus = 502;
                }
              } else {
                // If the provider could not delete the orphan, attach its ID locally so
                // a later webhook/reconciliation can still identify an eventual payment.
                const { data: recovered, error: recoveryError } = await admin.from("pagamentos_assinatura")
                  .update({
                    asaas_pix_qrcode_id: qrId,
                    asaas_status: "PENDING",
                    pix_payload: qrPayload,
                    pix_encoded_image: qrEncodedImage,
                    pix_expira_em: qrExpiresAt,
                  })
                  .eq("id", pagamentoId)
                  .eq("status", "aguardando_pagamento")
                  .is("asaas_pix_qrcode_id", null)
                  .select("id")
                  .maybeSingle();

                if (recoveryError || !recovered) {
                  console.error("LOCAL_PIX_QR_RECOVERY_LINK_FAILED", JSON.stringify({ pagamentoId }));
                } else {
                  recoveryMessage = "O QR Code foi mantido vinculado ao pagamento para conferência. Atualize a tela antes de tentar novamente ou contate o suporte.";
                }
              }
            }
          }
        } else {
          // Ambiguous provider outcome or database lookup failure: do not cancel
          // the payment and do not delete a QR whose local linkage is uncertain.
          console.error("PIX_QR_FAILURE_PRESERVED", JSON.stringify({
            pagamentoId,
            creationAttempted: qrCreationAttempted,
            hasQrId: Boolean(qrId),
            lookupFailed: Boolean(lookupError),
          }));
          responseStatus = 502;
        }
      }
    } catch {
      console.error("PIX_QR_FAILURE_RECOVERY_FAILED", JSON.stringify({ pagamentoId }));
      responseStatus = 502;
    }

    const message = error instanceof Error ? error.message : "Erro inesperado ao gerar PIX.";
    return json({
      success: false,
      error: recoveryMessage ?? (responseStatus === 502
        ? "Não foi possível confirmar ou limpar o QR Code com segurança. Não faça uma nova tentativa; atualize a tela e contate o suporte."
        : message),
    }, responseStatus);
  }
});
