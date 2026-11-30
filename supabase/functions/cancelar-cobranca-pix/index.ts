import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { classifyReceivedPixPayments } from "../_shared/qr-cleanup.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
async function asaas(path: string, apiKey: string, apiBase: string, method = "GET") {
  const response = await fetch(apiBase + path, { method, headers: { access_token: apiKey, Accept: "application/json", "Content-Type": "application/json", "User-Agent": "OficioDoMotor/1.0" } });
  const data = await response.json().catch(() => ({}));
  return { response, data };
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ success: false, error: "Método não permitido." }, 405);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const apiKey = Deno.env.get("ASAAS_API_KEY");
  const apiBase = Deno.env.get("ASAAS_API_URL");
  const authHeader = req.headers.get("Authorization");
  if (!supabaseUrl || !anonKey || !serviceKey || !apiKey || !apiBase) return json({ success: false, error: "Integração de pagamentos não configurada." }, 503);
  if (apiBase !== "https://api.asaas.com/v3") return json({ success: false, error: "Este ambiente aceita somente a API de produção do Asaas." }, 503);
  if (!authHeader) return json({ success: false, error: "Sessão não autenticada." }, 401);
  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  try {
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) return json({ success: false, error: "Sessão expirada. Entre novamente." }, 401);
    const { data: isOwner, error: ownerError } = await userClient.rpc("sou_dono");
    const { data: oficinaId, error: oficinaError } = await userClient.rpc("minha_oficina_id");
    if (ownerError || oficinaError || isOwner !== true || !oficinaId) return json({ success: false, error: "Somente o responsável pela oficina pode cancelar a cobrança." }, 403);
    const body = await req.json().catch(() => ({}));
    const paymentId = typeof body?.paymentId === "string" ? body.paymentId : "";
    if (!/^[0-9a-f-]{36}$/i.test(paymentId)) return json({ success: false, error: "Identificador de cobrança inválido." }, 400);
    const { data: payment, error: paymentError } = await admin.from("pagamentos_assinatura")
      .select("id,oficina_id,status,provedor,asaas_pix_qrcode_id,pix_expira_em")
      .eq("id", paymentId).eq("oficina_id", oficinaId).maybeSingle();
    if (paymentError) return json({ success: false, error: "Não foi possível localizar a cobrança." }, 500);
    if (!payment || payment.provedor !== "asaas") return json({ success: false, error: "Cobrança não encontrada." }, 404);
    if (payment.status !== "aguardando_pagamento") return json({ success: false, error: "Esta cobrança não está mais pendente." }, 409);
    if (!payment.asaas_pix_qrcode_id) return json({ success: false, error: "O QR Code não está vinculado à cobrança. Fale com o suporte." }, 409);
    const qrId = encodeURIComponent(payment.asaas_pix_qrcode_id);
    // Check the provider before deleting anything. If the status cannot be
    // verified, preserve the local pending record and leave the QR untouched.
    const beforeDelete = await asaas("/payments?pixQrCodeId=" + qrId + "&billingType=PIX&limit=100&offset=0", apiKey, apiBase);
    if (!beforeDelete.response.ok) {
      return json({ success: false, error: "Não foi possível confirmar se o QR já foi pago. A cobrança foi preservada; tente novamente mais tarde." }, 502);
    }
    const paidBeforeDelete = classifyReceivedPixPayments(beforeDelete.data?.data, payment.asaas_pix_qrcode_id);
    if (paidBeforeDelete === null) {
      return json({ success: false, error: "O Asaas retornou uma resposta inválida. A cobrança e o QR foram preservados." }, 502);
    }
    if (paidBeforeDelete) {
      return json({ success: false, error: "O Asaas já identificou um pagamento. Aguarde a confirmação automática e atualize a tela." }, 409);
    }

    const deletion = await asaas("/pix/qrCodes/static/" + qrId, apiKey, apiBase, "DELETE");
    if (!deletion.response.ok && deletion.response.status !== 404) {
      const message = Array.isArray(deletion.data?.errors) ? deletion.data.errors.map((e: { description?: string }) => e.description).filter(Boolean).join("; ") : "Não foi possível cancelar o QR Code no Asaas.";
      console.error("ASAAS_QR_DELETE_FAILED", JSON.stringify({ paymentId, status: deletion.response.status, message }));
      return json({ success: false, error: message }, 502);
    }
    // Check again to catch a payment racing with QR deletion. Never mark the
    // local payment cancelled when the provider response is unknown or paid.
    const afterDelete = await asaas("/payments?pixQrCodeId=" + qrId + "&billingType=PIX&limit=100&offset=0", apiKey, apiBase);
    if (!afterDelete.response.ok) {
      return json({ success: false, error: "O QR foi removido, mas não foi possível confirmar se houve pagamento. A cobrança local foi preservada; atualize a tela." }, 502);
    }
    const paidAfterDelete = classifyReceivedPixPayments(afterDelete.data?.data, payment.asaas_pix_qrcode_id);
    if (paidAfterDelete === null) {
      return json({ success: false, error: "O QR foi removido, mas o estado do pagamento é desconhecido. A cobrança local foi preservada." }, 502);
    }
    if (paidAfterDelete) {
      return json({ success: false, error: "O Asaas identificou um pagamento durante o cancelamento. Aguarde a confirmação automática e atualize a tela." }, 409);
    }
    const { data: canceled, error: updateError } = await admin.from("pagamentos_assinatura")
      .update({ status: "cancelado", asaas_status: "CANCELLED" })
      .eq("id", paymentId).eq("oficina_id", oficinaId).eq("status", "aguardando_pagamento")
      .select("id").maybeSingle();
    if (updateError) return json({ success: false, error: "O QR foi removido, mas não foi possível atualizar a cobrança. Atualize a tela." }, 500);
    if (!canceled) return json({ success: false, error: "A cobrança mudou de situação durante o cancelamento. Atualize a tela." }, 409);
    return json({ success: true, paymentId });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro inesperado ao cancelar a cobrança.";
    console.error("ASAAS_QR_CANCEL_FAILED", JSON.stringify({ message }));
    return json({ success: false, error: "Não foi possível cancelar a cobrança. Tente novamente." }, 500);
  }
});