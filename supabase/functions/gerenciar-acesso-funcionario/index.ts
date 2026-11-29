import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Payload = {
  acao?: "criar" | "redefinir" | "trocar_senha";
  funcionario_id?: string;
  nome?: string;
  usuario_login?: string;
  senha_nova?: string;
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function normalizarUsuario(value: string) {
  return value.trim().toLowerCase();
}

function usuarioValido(value: string) {
  return /^[a-z0-9][a-z0-9._-]{1,22}[a-z0-9]$/.test(value);
}

function gerarCodigoTemporario() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const result: string[] = [];
  const limite = 256 - (256 % alphabet.length);

  while (result.length < 12) {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte >= limite) continue;
      result.push(alphabet[byte % alphabet.length]);
      if (result.length === 12) break;
    }
  }
  return result.join("");
}

function emailInterno(usuario: string) {
  return usuario + "@login-funcionario.oficiodomotor.invalid";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "Método não permitido." });

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
  if (!url || !anon || !service) return json(500, { error: "Configuração indisponível." });

  const authorization = req.headers.get("Authorization");
  const token = authorization?.replace(/^Bearer\s+/i, "").trim();
  if (!token) return json(401, { error: "Sessão necessária." });

  const caller = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await caller.auth.getUser(token);
  if (authError || !authData.user) return json(401, { error: "Sessão inválida." });

  let body: Payload;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Dados inválidos." });
  }

  const admin = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: perfil, error: perfilError } = await admin
    .from("usuarios")
    .select("id, oficina_id, papel, nome, usuario_login, precisa_trocar_senha")
    .eq("id", authData.user.id)
    .maybeSingle();

  if (perfilError || !perfil) return json(403, { error: "Perfil sem permissão para esta operação." });

  // O funcionário só pode concluir a troca enquanto a credencial temporária estiver pendente.
  if (body.acao === "trocar_senha") {
    if (perfil.papel !== "funcionario" || perfil.precisa_trocar_senha !== true) {
      return json(403, { error: "Não há troca obrigatória pendente para esta conta." });
    }

    const senhaNova = body.senha_nova ?? "";
    if (senhaNova.length < 10 || senhaNova.length > 128) {
      return json(400, { error: "A nova senha deve ter entre 10 e 128 caracteres." });
    }

    const { error: senhaError } = await admin.auth.admin.updateUserById(authData.user.id, {
      password: senhaNova,
    });
    if (senhaError) return json(400, { error: "Não foi possível atualizar a senha. Verifique os requisitos e tente novamente." });

    const { error: perfilUpdateError } = await admin
      .from("usuarios")
      .update({ precisa_trocar_senha: false })
      .eq("id", authData.user.id)
      .eq("oficina_id", perfil.oficina_id)
      .eq("papel", "funcionario")
      .eq("precisa_trocar_senha", true);

    if (perfilUpdateError) {
      return json(500, { error: "A senha foi atualizada, mas não foi possível concluir a liberação. Tente novamente ou peça ao responsável para gerar outro código." });
    }

    return json(200, { ok: true });
  }

  // Cadastro e redefinição de acesso são ações exclusivas do dono da própria oficina.
  if (perfil.papel !== "dono") {
    return json(403, { error: "Somente o dono da oficina pode gerenciar acessos." });
  }

  if (body.acao !== "criar" && body.acao !== "redefinir") {
    return json(400, { error: "Ação inválida." });
  }

  const usuarioLogin = normalizarUsuario(body.usuario_login ?? "");
  if (!usuarioValido(usuarioLogin)) {
    return json(400, { error: "O usuário deve ter de 3 a 24 caracteres: letras sem acento, números, ponto, hífen ou sublinhado. Não pode começar ou terminar com pontuação." });
  }

  const { data: duplicado, error: buscaErro } = await admin
    .from("usuarios")
    .select("id")
    .eq("usuario_login", usuarioLogin)
    .maybeSingle();

  if (buscaErro) return json(500, { error: "Não foi possível validar o nome de usuário." });
  if (duplicado && duplicado.id !== body.funcionario_id) {
    return json(409, { error: "Este nome de usuário já está sendo usado. Escolha outro." });
  }

  const codigoTemporario = gerarCodigoTemporario();
  const loginEmail = emailInterno(usuarioLogin);

  if (body.acao === "criar") {
    const nome = (body.nome ?? "").trim();
    if (nome.length < 2 || nome.length > 100) {
      return json(400, { error: "Informe um nome de funcionário entre 2 e 100 caracteres." });
    }

    const { data: novoAuth, error: criarAuthError } = await admin.auth.admin.createUser({
      email: loginEmail,
      email_confirm: true,
      password: codigoTemporario,
      user_metadata: {
        nome,
        tipo_cadastro: "funcionario",
        oficina_id: perfil.oficina_id,
      },
    });

    if (criarAuthError || !novoAuth.user) {
      return json(409, { error: "Não foi possível criar o acesso. Confira se o usuário já existe e tente outro nome." });
    }

    const { error: inserirPerfilError } = await admin.from("usuarios").insert({
      id: novoAuth.user.id,
      oficina_id: perfil.oficina_id,
      nome,
      papel: "funcionario",
      usuario_login: usuarioLogin,
      precisa_trocar_senha: true,
    });

    if (inserirPerfilError) {
      await admin.auth.admin.deleteUser(novoAuth.user.id);
      return json(500, { error: "O usuário foi criado no Auth, mas o vínculo não foi concluído. Nenhum acesso foi liberado." });
    }

    return json(200, {
      ok: true,
      funcionario_id: novoAuth.user.id,
      nome,
      usuario_login: usuarioLogin,
      codigo_temporario: codigoTemporario,
    });
  }

  const funcionarioId = body.funcionario_id ?? "";
  const { data: funcionario, error: funcionarioError } = await admin
    .from("usuarios")
    .select("id, nome, usuario_login, precisa_trocar_senha, oficina_id")
    .eq("id", funcionarioId)
    .eq("oficina_id", perfil.oficina_id)
    .eq("papel", "funcionario")
    .maybeSingle();

  if (funcionarioError || !funcionario) {
    return json(404, { error: "Funcionário não encontrado nesta oficina." });
  }

  const { data: funcionarioAuth, error: authLookupError } = await admin.auth.admin.getUserById(funcionario.id);
  if (authLookupError || !funcionarioAuth.user) {
    return json(404, { error: "A conta de autenticação deste funcionário não foi encontrada." });
  }

  const { error: perfilUpdateError } = await admin
    .from("usuarios")
    .update({
      usuario_login: usuarioLogin,
      precisa_trocar_senha: true,
    })
    .eq("id", funcionario.id)
    .eq("oficina_id", perfil.oficina_id)
    .eq("papel", "funcionario");

  if (perfilUpdateError) {
    return json(409, { error: "Não foi possível salvar o usuário. Confira se ele já está sendo usado." });
  }

  const { error: senhaResetError } = await admin.auth.admin.updateUserById(funcionario.id, {
    email: loginEmail,
    email_confirm: true,
    password: codigoTemporario,
  });

  if (senhaResetError) {
    await admin.from("usuarios").update({
      usuario_login: funcionario.usuario_login,
      precisa_trocar_senha: funcionario.precisa_trocar_senha,
    }).eq("id", funcionario.id).eq("oficina_id", perfil.oficina_id);

    return json(400, { error: "Não foi possível redefinir a credencial. O cadastro anterior foi preservado." });
  }

  return json(200, {
    ok: true,
    funcionario_id: funcionario.id,
    nome: funcionario.nome,
    usuario_login: usuarioLogin,
    codigo_temporario: codigoTemporario,
  });
});
