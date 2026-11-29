import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "Método não permitido." });

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json(500, { error: "Configuração indisponível." });

  const authorization = req.headers.get("Authorization");
  if (!authorization) return json(401, { error: "Sessão necessária." });
  const caller = createClient(url, anon, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await caller.auth.getUser();
  if (authError || !authData.user) return json(401, { error: "Sessão inválida." });

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: owner, error: ownerError } = await admin
    .from("usuarios").select("oficina_id,papel").eq("id", authData.user.id).maybeSingle();
  if (ownerError || !owner || owner.papel !== "dono") {
    return json(403, { error: "Somente o dono da oficina pode convidar funcionários." });
  }

  let body: { email?: string; nome?: string };
  try { body = await req.json(); } catch { return json(400, { error: "Dados inválidos." }); }
  const email = (body.email ?? "").trim().toLowerCase();
  const nome = (body.nome ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || nome.length < 2 || nome.length > 100) {
    return json(400, { error: "Informe nome e e-mail válidos." });
  }

  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { nome, tipo_cadastro: "funcionario", oficina_id: owner.oficina_id },
    redirectTo: Deno.env.get("SITE_URL") ?? "https://oficiodomotor.github.io/",
  });
  if (inviteError || !invited.user) {
    return json(400, { error: inviteError?.message ?? "Não foi possível enviar o convite." });
  }

  const { error: profileError } = await admin.from("usuarios").insert({
    id: invited.user.id, oficina_id: owner.oficina_id, nome, papel: "funcionario",
  });
  if (profileError) {
    await admin.auth.admin.deleteUser(invited.user.id);
    return json(500, { error: "Não foi possível concluir o vínculo. Nenhum acesso foi liberado." });
  }
  return json(200, { ok: true, email, nome });
});
