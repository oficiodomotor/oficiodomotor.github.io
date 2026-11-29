import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
  if (apiBase !== "https://api.asaas.com/v3") {
    return json({ error: "This environment accepts only the Asaas production API" }, 503);
  }

  const receivedToken = req.headers.get("asaas-access-token") ?? "";
  if (!safeEqual(receivedToken, webhookToken)) return json({ error: "Unauthorized" }, 401);

  try {
    const event = await req.json();
    const eventId = typeof event?.id === "string" ? event.id : "";
    const eventType = typeof event?.event === "string" ? event.event : "";
    const asaasPaymentId = typeof event?.payment?.id === "string" ? event.payment.id : "";
    if (!eventId || !eventType || !asaasPaymentId) return json({ received: true, ignored: true });
    if (eventType !== "PAYMENT_RECEIVED") return json({ received: true, ignored: true });

    // Never trust webhook payload fields alone: retrieve the charge from Asaas.
    const apiResponse = await fetch(apiBase + "/payments/" + encodeURIComponent(asaasPaymentId), {
      method: "GET",
      headers: {
        "access_token": apiKey,
        "Accept": "application/json",
        "User-Agent": "OficioDoMotor/1.0",
      },
    });
    const payment = await apiResponse.json().catch(() => ({}));
    if (!apiResponse.ok) return json({ error: "Could not verify payment with Asaas" }, 502);
    if (payment.status !== "RECEIVED" || payment.billingType !== "PIX") {
      return json({ received: true, ignored: true, reason: "Payment not received as PIX" });
    }

    const amount = Number(payment.value);
    if (!Number.isFinite(amount) || amount <= 0) {
      return json({ error: "Invalid payment amount from Asaas" }, 400);
    }

    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const pixQrCodeId = typeof payment.pixQrCodeId === "string" && payment.pixQrCodeId.length
      ? payment.pixQrCodeId
      : null;
    const externalReference = typeof payment.externalReference === "string"
      ? payment.externalReference
      : null;

    const columns = "id,valor,status,provedor,asaas_payment_id,asaas_pix_qrcode_id";
    let localPayment: {
      id: string;
      valor: number;
      status: string;
      provedor: string;
      asaas_payment_id: string | null;
      asaas_pix_qrcode_id: string | null;
    } | null = null;

    // Resolve the local record using exactly one authoritative reference.
    // A static QR must match its saved QR ID. Only legacy dynamic PIX records
    // without a saved QR may use externalReference = local UUID.
    if (pixQrCodeId) {
      const matched = await admin.from("pagamentos_assinatura")
        .select(columns)
        .eq("asaas_pix_qrcode_id", pixQrCodeId)
        .maybeSingle();
      if (matched.error) return json({ error: "Could not load local payment by QR reference" }, 500);
      localPayment = matched.data;
    } else if (externalReference && UUID_RE.test(externalReference)) {
      const matched = await admin.from("pagamentos_assinatura")
        .select(columns)
        .eq("id", externalReference)
        .maybeSingle();
      if (matched.error) return json({ error: "Could not load local payment by external reference" }, 500);
      localPayment = matched.data;
    } else {
      return json({ received: true, ignored: true, reason: "Payment has no supported local reference" });
    }

    if (!localPayment) return json({ received: true, ignored: true, reason: "Payment not linked" });
    if (localPayment.provedor !== "asaas") return json({ error: "Payment provider mismatch" }, 400);
    if (externalReference !== localPayment.id) {
      return json({ error: "External reference mismatch" }, 400);
    }

    // If Asaas already linked this local record to another charge, refuse it.
    if (localPayment.asaas_payment_id && localPayment.asaas_payment_id !== asaasPaymentId) {
      return json({ error: "Local payment is already linked to another Asaas charge" }, 409);
    }
    if (pixQrCodeId) {
      if (localPayment.asaas_pix_qrcode_id !== pixQrCodeId) {
        return json({ error: "Static QR reference mismatch" }, 400);
      }
    } else if (localPayment.asaas_pix_qrcode_id !== null || externalReference !== localPayment.id) {
      return json({ error: "Dynamic PIX reference mismatch" }, 400);
    }

    if (Math.abs(Number(payment.value) - Number(localPayment.valor)) > 0.01) {
      return json({ error: "Payment amount mismatch" }, 400);
    }

    // Associate only after every independent reference and amount check passes.
    // The conditional UPDATE is race-safe; a concurrent conflicting link is rejected.
    if (!localPayment.asaas_payment_id) {
      const linked = await admin.from("pagamentos_assinatura")
        .update({ asaas_payment_id: asaasPaymentId, asaas_status: payment.status })
        .eq("id", localPayment.id)
        .is("asaas_payment_id", null)
        .select("id,asaas_payment_id")
        .maybeSingle();
      if (linked.error) return json({ error: "Could not link verified Asaas payment" }, 500);

      if (!linked.data) {
        const latest = await admin.from("pagamentos_assinatura")
          .select("asaas_payment_id")
          .eq("id", localPayment.id)
          .maybeSingle();
        if (latest.error || latest.data?.asaas_payment_id !== asaasPaymentId) {
          return json({ error: "Local payment link changed during confirmation" }, 409);
        }
      }
    } else {
      const refreshed = await admin.from("pagamentos_assinatura")
        .update({ asaas_status: payment.status })
        .eq("id", localPayment.id)
        .eq("asaas_payment_id", asaasPaymentId);
      if (refreshed.error) return json({ error: "Could not refresh verified Asaas status" }, 500);
    }

    // Confirmation and subscription activation are atomic in the database.
    // Expired/cancelled records are reopened only inside this validated RPC.
    const { data: dueDate, error: confirmError } = await admin.rpc("asaas_confirmar_pagamento", {
      p_evento_id: eventId,
      p_evento_tipo: eventType,
      p_asaas_payment_id: asaasPaymentId,
      p_valor: amount,
      p_asaas_pix_qrcode_id: pixQrCodeId,
      p_external_reference: externalReference,
    });
    if (confirmError) return json({ error: "Could not activate subscription" }, 500);
    return json({ received: true, processed: true, dueDate: dueDate ?? null });
  } catch {
    return json({ error: "Invalid webhook payload" }, 400);
  }
});
