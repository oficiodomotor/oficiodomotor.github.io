import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function statusValue(value: unknown): string {
  const allowed = ["APPROVED", "PENDING", "AWAITING_APPROVAL", "REJECTED"];
  return typeof value === "string" && allowed.includes(value) ? value : "UNKNOWN";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ success: false, error: "Método não permitido." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const apiKey = Deno.env.get("ASAAS_API_KEY");
  const apiBase = Deno.env.get("ASAAS_API_URL");
  const authHeader = req.headers.get("Authorization");

  if (!supabaseUrl || !anonKey || !apiKey || !apiBase) {
    return json({ success: false, error: "Integração não configurada." }, 503);
  }
  if (apiBase !== "https://api.asaas.com/v3") {
    return json({ success: false, error: "Ambiente de produção não configurado corretamente." }, 503);
  }
  if (!authHeader) return json({ success: false, error: "Sessão não autenticada." }, 401);

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });

  try {
    const { data: userData, error: authError } = await userClient.auth.getUser();
    if (authError || !userData.user) {
      return json({ success: false, error: "Sessão expirada. Entre novamente." }, 401);
    }

    const { data: dono, error: donoError } = await userClient.rpc("sou_dono");
    if (donoError || dono !== true) {
      return json({ success: false, error: "Somente o responsável pela oficina pode consultar esta informação." }, 403);
    }

    const headers = {
      access_token: apiKey,
      Accept: "application/json",
      "User-Agent": "OficioDoMotor/1.0",
    };
    const [accountResponse, keysResponse] = await Promise.all([
      fetch(apiBase + "/myAccount/status/", { method: "GET", headers }),
      fetch(apiBase + "/pix/addressKeys?offset=0&limit=100", { method: "GET", headers }),
    ]);

    if (!accountResponse.ok || !keysResponse.ok) {
      return json({
        success: false,
        error: accountResponse.status === 401 || keysResponse.status === 401
          ? "O Asaas recusou a chave de API de produção. Verifique se ela está ativa."
          : "Não foi possível consultar o status da conta no Asaas.",
      }, 502);
    }

    const account = await accountResponse.json();
    const keys = await keysResponse.json();
    const keyList = Array.isArray(keys?.data) ? keys.data : [];
    const activeKeys = keyList.filter((key: { status?: string }) => key?.status === "ACTIVE").length;

    return json({
      success: true,
      account: {
        commercialInfo: statusValue(account?.commercialInfo),
        bankAccountInfo: statusValue(account?.bankAccountInfo),
        documentation: statusValue(account?.documentation),
        general: statusValue(account?.general),
      },
      pix: {
        total: Number.isFinite(Number(keys?.totalCount)) ? Number(keys.totalCount) : keyList.length,
        active: activeKeys,
        hasActiveKey: activeKeys > 0,
      },
      checkedAt: new Date().toISOString(),
    });
  } catch {
    return json({ success: false, error: "Falha segura ao consultar o Asaas. Tente novamente." }, 502);
  }
});
