import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const webhookToken = Deno.env.get("ASAAS_WEBHOOK_TOKEN");
  const apiKey = Deno.env.get("ASAAS_API_KEY");
  const apiBase = Deno.env.get("ASAAS_API_URL");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!webhookToken || !apiKey || !apiBase || !supabaseUrl || !serviceKey) {
    return json({ error: "Webhook not configured" }, 503);
  }
  if (apiBase !== "https://api.asaas.com/v3") return json({ error: "This environment accepts only the Asaas production API" }, 503);

  const receivedToken = req.headers.get("asaas-access-token") ?? "";
  if (!safeEqual(receivedToken, webhookToken)) return json({ error: "Unauthorized" }, 401);

  try {
    const event = await req.json();
    const eventId = String(event?.id ?? "");
    const eventType = String(event?.event ?? "");
    const asaasPaymentId = String(event?.payment?.id ?? "");
    if (!eventId || !eventType || !asaasPaymentId) return json({ received: true, ignored: true });
    if (eventType !== "PAYMENT_RECEIVED") return json({ received: true, ignored: true });

    const apiResponse = await fetch(apiBase + "/payments/" + encodeURIComponent(asaasPaymentId), {
      method: "GET",
      headers: { "access_token": apiKey, "Accept": "application/json", "User-Agent": "OficioDoMotor/1.0" },
    });
    const payment = await apiResponse.json().catch(() => ({}));
    if (!apiResponse.ok) return json({ error: "Could not verify payment with Asaas" }, 502);
    if (payment.status !== "RECEIVED" || payment.billingType !== "PIX") {
      return json({ received: true, ignored: true, reason: "Payment not received as PIX" });
    }

    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const pixQrCodeId = typeof payment.pixQrCodeId === "string" ? payment.pixQrCodeId : null;
    let { data: localPayment, error: localError } = await admin
      .from("pagamentos_assinatura")
      .select("id,valor,status,provedor,asaas_pix_qrcode_id")
      .eq("asaas_payment_id", asaasPaymentId)
      .maybeSingle();

    // Static QR payments are created by Asaas only after the payer completes
    // the transfer. Match the received charge to the QR ID saved at generation.
    if (!localPayment && pixQrCodeId) {
      const matched = await admin.from("pagamentos_assinatura")
        .select("id,valor,status,provedor,asaas_pix_qrcode_id")
        .eq("asaas_pix_qrcode_id", pixQrCodeId)
        .maybeSingle();
      localPayment = matched.data;
      localError = matched.error;
      if (localPayment && localPayment.provedor === "asaas") {
        const { error: linkError } = await admin.from("pagamentos_assinatura").update({
          asaas_payment_id: asaasPaymentId,
          asaas_status: payment.status,
        }).eq("id", localPayment.id).is("asaas_payment_id", null);
        if (linkError) return json({ error: "Could not link received Asaas payment" }, 500);
      }
    }

    // Compatibility with older dynamic-QR charges already created by the previous flow.
    if (!localPayment && payment.externalReference) {
      const fallback = await admin.from("pagamentos_assinatura")
        .select("id,valor,status,provedor,asaas_pix_qrcode_id")
        .eq("id", payment.externalReference)
        .maybeSingle();
      localPayment = fallback.data;
      localError = fallback.error;
      if (localPayment && localPayment.provedor === "asaas") {
        await admin.from("pagamentos_assinatura").update({ asaas_payment_id: asaasPaymentId, asaas_status: payment.status }).eq("id", localPayment.id);
      }
    }

    if (localError) return json({ error: "Could not load local payment" }, 500);
    if (!localPayment) return json({ received: true, ignored: true, reason: "Payment not linked" });
    if (localPayment.provedor !== "asaas") return json({ error: "Payment provider mismatch" }, 400);

    // For a static QR, the QR ID is the binding. For legacy dynamic charges,
    // externalReference must match the local payment ID.
    if (pixQrCodeId) {
      if (localPayment.asaas_pix_qrcode_id !== pixQrCodeId) return json({ error: "Static QR reference mismatch" }, 400);
    } else if (payment.externalReference !== localPayment.id) {
      return json({ error: "Payment reference mismatch" }, 400);
    }
    if (Math.abs(Number(payment.value) - Number(localPayment.valor)) > 0.01) {
      return json({ error: "Payment amount mismatch" }, 400);
    }

    // Um pagamento pode ter sido liquidado instantes antes do cancelamento ou
    // da expiração, enquanto o webhook ainda estava a caminho. Como o Asaas já
    // confirmou RECEIVED e o QR/valor foram validados acima, reabrimos somente
    // esse registro para que a RPC aplique a ativação de forma idempotente.
    if (localPayment.status === "cancelado" || localPayment.status === "expirado") {
      const { data: reopened, error: reopenError } = await admin
        .from("pagamentos_assinatura")
        .update({ status: "aguardando_pagamento" })
        .eq("id", localPayment.id)
        .in("status", ["cancelado", "expirado"])
        .select("id")
        .maybeSingle();
      if (reopenError) return json({ error: "Could not reopen received payment" }, 500);
      if (!reopened) {
        const latest = await admin.from("pagamentos_assinatura")
          .select("status").eq("id", localPayment.id).maybeSingle();
        if (latest.data?.status !== "confirmado") {
          return json({ error: "Payment state changed during confirmation" }, 409);
        }
        return json({ received: true, processed: true });
      }
    }

    const { data: vencimento, error: confirmError } = await admin.rpc("asaas_confirmar_pagamento", {
      p_evento_id: eventId,
      p_evento_tipo: eventType,
      p_asaas_payment_id: asaasPaymentId,
      p_valor: Number(payment.value),
    });
    if (confirmError) return json({ error: "Could not activate subscription" }, 500);
    return json({ received: true, processed: true, dueDate: vencimento ?? null });
  } catch {
    return json({ error: "Invalid webhook payload" }, 400);
  }
});
