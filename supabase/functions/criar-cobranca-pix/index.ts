import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ success: false, error: "Método não permitido." }, 405);

  let pagamentoId: string | null = null;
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
    // single-use and expires after 24 hours. Asaas creates the payment on receipt.
    const qr = await asaas("/pix/qrCodes/static", apiKey, apiBase, {
      method: "POST",
      body: JSON.stringify({
        addressKey: activeKey.key,
        description: "Ofício do Motor - Plano " + (plano === "completo" ? "Completo" : "Básico"),
        value: Number(planoDb.preco),
        format: "ALL",
        expirationSeconds: 86400,
        allowsMultiplePayments: false,
        externalReference: pagamentoId,
      }),
    });

    if (!qr.id || !qr.payload) throw new Error("O Asaas não retornou o identificador e o código do QR Code Pix.");
    if (!qr.encodedImage) throw new Error("O Asaas não retornou a imagem do QR Code Pix.");

    const expiresAt = qr.expirationDate ?? new Date(Date.now() + 86400 * 1000).toISOString();
    const { data: savedPayment, error: updateError } = await admin.from("pagamentos_assinatura").update({
      asaas_pix_qrcode_id: qr.id,
      asaas_status: "PENDING",
      pix_payload: qr.payload,
      pix_encoded_image: qr.encodedImage,
      pix_expira_em: expiresAt,
    }).eq("id", pagamentoId).eq("status", "aguardando_pagamento").select("id").maybeSingle();

    if (updateError || !savedPayment) throw new Error("O QR Code foi criado, mas não foi possível vinculá-lo ao pagamento local. Não tente pagar; contate o suporte.");
    return json({ success: true, paymentId: pagamentoId, expiresAt });
  } catch (error) {
    if (pagamentoId) {
      // A QR code is not shown to the payer unless its ID and payload were saved.
      await admin.from("pagamentos_assinatura").update({ status: "cancelado" })
        .eq("id", pagamentoId)
        .eq("status", "aguardando_pagamento")
        .is("asaas_pix_qrcode_id", null);
    }
    const message = error instanceof Error ? error.message : "Erro inesperado ao gerar PIX.";
    return json({ success: false, error: message }, 400);
  }
});
