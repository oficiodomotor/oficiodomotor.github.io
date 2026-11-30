-- Central administrativa para diagnosticar e recuperar cadastros inconsistentes.
-- Não apaga oficinas, clientes, OS, estoque, pagamentos nem histórico.

create table if not exists public.admin_auditoria_cadastros (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references auth.users(id) on delete restrict,
  email text not null,
  oficina_id uuid references public.oficinas(id) on delete set null,
  acao text not null check (acao in ('reassociar_dono', 'liberar_reserva_trial')),
  motivo text not null,
  detalhes jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now()
);

alter table public.admin_auditoria_cadastros enable row level security;
revoke all on public.admin_auditoria_cadastros from public, anon, authenticated;

create or replace function public.admin_diagnosticar_cadastro(p_email text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_canonico text;
  v_user auth.users%rowtype;
  v_user_found boolean := false;
  v_telefone text := '';
  v_profile jsonb := null;
  v_orfas jsonb := '[]'::jsonb;
  v_alertas jsonb := '[]'::jsonb;
  v_auditoria jsonb := '[]'::jsonb;
begin
  if not public.admin_eh_admin() then
    raise exception 'Acesso administrativo não autorizado' using errcode = '42501';
  end if;
  if v_email = '' or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Informe um e-mail válido.';
  end if;

  v_canonico := public.email_canonico(v_email);
  select * into v_user from auth.users u where lower(u.email) = v_email limit 1;
  v_user_found := found;
  if v_user_found then
    v_telefone := regexp_replace(coalesce(v_user.raw_user_meta_data->>'telefone',''), '[^0-9]', '', 'g');
    if left(v_telefone, 2) = '55' and length(v_telefone) in (12,13) then
      v_telefone := substr(v_telefone, 3);
    end if;
    select jsonb_build_object(
      'id', u.id, 'papel', u.papel, 'oficina_id', u.oficina_id,
      'oficina_nome', o.nome, 'oficina_telefone', o.telefone,
      'oficina_status', o.status_assinatura
    ) into v_profile
    from public.usuarios u
    join public.oficinas o on o.id = u.oficina_id
    where u.id = v_user.id;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id, 'nome', o.nome, 'telefone', o.telefone,
    'plano', o.plano, 'status_assinatura', o.status_assinatura,
    'criado_em', o.criado_em,
    'telefone_compativel', v_telefone <> '' and
      regexp_replace(coalesce(o.telefone,''), '[^0-9]', '', 'g') = v_telefone
  ) order by o.criado_em desc), '[]'::jsonb)
  into v_orfas
  from public.oficinas o
  where not exists (
    select 1 from public.usuarios u
    where u.oficina_id = o.id and u.papel = 'dono'
  );

  select coalesce(jsonb_agg(jsonb_build_object(
    'motivo', x.motivo, 'criado_em', x.criado_em, 'revisado_em', x.revisado_em
  ) order by x.criado_em desc), '[]'::jsonb)
  into v_alertas
  from (
    select a.motivo,a.criado_em,a.revisado_em
    from public.alertas_seguranca a
    where lower(a.email) = v_email
    order by a.criado_em desc limit 20
  ) x;

  select coalesce(jsonb_agg(jsonb_build_object(
    'acao', x.acao, 'motivo', x.motivo, 'criado_em', x.criado_em,
    'oficina_id', x.oficina_id, 'detalhes', x.detalhes
  ) order by x.criado_em desc), '[]'::jsonb)
  into v_auditoria
  from (
    select a.acao,a.motivo,a.criado_em,a.oficina_id,a.detalhes
    from public.admin_auditoria_cadastros a
    where lower(a.email) = v_email
    order by a.criado_em desc limit 20
  ) x;

  return jsonb_build_object(
    'email', v_email,
    'auth_existe', v_user_found,
    'auth_user_id', case when v_user_found then v_user.id else null end,
    'email_confirmado', case when v_user_found then v_user.email_confirmed_at is not null else false end,
    'auth_criado_em', case when v_user_found then v_user.created_at else null end,
    'ultimo_login', case when v_user_found then v_user.last_sign_in_at else null end,
    'telefone', nullif(v_telefone, ''),
    'nome_metadata', case when v_user_found then v_user.raw_user_meta_data->>'nome' else null end,
    'perfil', v_profile,
    'reserva_email_usada', exists(select 1 from public.testes_usados t where t.chave = 'email:' || v_canonico),
    'reserva_telefone_usada', case when v_telefone <> '' then exists(
      select 1 from public.testes_usados t where t.chave = 'tel:' || v_telefone
    ) else false end,
    'oficinas_sem_dono', v_orfas,
    'alertas', v_alertas,
    'auditoria', v_auditoria
  );
end;
$$;

create or replace function public.admin_reassociar_dono_oficina(
  p_email text, p_oficina_id uuid, p_nome text, p_motivo text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user auth.users%rowtype;
  v_telefone text;
  v_telefone_oficina text;
  v_nome text := nullif(btrim(coalesce(p_nome,'')), '');
  v_email text := lower(btrim(coalesce(p_email,'')));
  v_oficina_nome text;
begin
  if not public.admin_eh_admin() then
    raise exception 'Acesso administrativo não autorizado' using errcode = '42501';
  end if;
  if v_email = '' or p_oficina_id is null then
    raise exception 'Informe o e-mail e a oficina.';
  end if;
  if length(btrim(coalesce(p_motivo,''))) < 15 or length(btrim(p_motivo)) > 500 then
    raise exception 'Justificativa obrigatória (15 a 500 caracteres).';
  end if;

  select * into v_user from auth.users u
  where lower(u.email) = v_email and u.email_confirmed_at is not null
  limit 1;
  if not found then
    raise exception 'Não existe conta Auth confirmada com esse e-mail.';
  end if;
  if exists(select 1 from public.usuarios u where u.id = v_user.id) then
    raise exception 'Esta conta já possui vínculo com uma oficina.';
  end if;

  v_telefone := regexp_replace(coalesce(v_user.raw_user_meta_data->>'telefone',''), '[^0-9]', '', 'g');
  if left(v_telefone,2) = '55' and length(v_telefone) in (12,13) then
    v_telefone := substr(v_telefone,3);
  end if;
  if v_telefone !~ '^[1-9][1-9]9?[0-9]{8}$' then
    raise exception 'A conta não possui telefone válido para conferir a oficina.';
  end if;

  select o.nome, regexp_replace(coalesce(o.telefone,''), '[^0-9]', '', 'g')
    into v_oficina_nome, v_telefone_oficina
  from public.oficinas o
  where o.id = p_oficina_id
  for update;
  if not found then
    raise exception 'Oficina não encontrada.';
  end if;
  if exists (select 1 from public.usuarios u where u.oficina_id = p_oficina_id and u.papel = 'dono') then
    raise exception 'A oficina já possui responsável.';
  end if;
  if v_telefone_oficina <> v_telefone then
    raise exception 'O telefone da conta não corresponde ao telefone da oficina. Não foi feito nenhum vínculo.';
  end if;

  insert into public.usuarios (id, oficina_id, nome, papel)
  values (
    v_user.id, p_oficina_id,
    coalesce(v_nome, nullif(btrim(v_user.raw_user_meta_data->>'nome'), ''), split_part(v_email,'@',1)),
    'dono'
  );

  insert into public.admin_auditoria_cadastros(admin_id,email,oficina_id,acao,motivo,detalhes)
  values (auth.uid(),v_email,p_oficina_id,'reassociar_dono',btrim(p_motivo),
    jsonb_build_object('auth_user_id',v_user.id,'oficina_nome',v_oficina_nome,'telefone',v_telefone));

  return p_oficina_id;
end;
$$;

create or replace function public.admin_liberar_reserva_trial(
  p_email text, p_liberar_email boolean, p_liberar_telefone boolean, p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email,'')));
  v_canonico text;
  v_user auth.users%rowtype;
  v_user_found boolean := false;
  v_telefone text := '';
  v_email_removido integer := 0;
  v_telefone_removido integer := 0;
begin
  if not public.admin_eh_admin() then
    raise exception 'Acesso administrativo não autorizado' using errcode = '42501';
  end if;
  if v_email = '' or not coalesce(p_liberar_email,false) and not coalesce(p_liberar_telefone,false) then
    raise exception 'Selecione ao menos uma reserva para liberar.';
  end if;
  if length(btrim(coalesce(p_motivo,''))) < 15 or length(btrim(p_motivo)) > 500 then
    raise exception 'Justificativa obrigatória (15 a 500 caracteres).';
  end if;

  v_canonico := public.email_canonico(v_email);
  select * into v_user from auth.users u where lower(u.email) = v_email limit 1;
  v_user_found := found;
  if v_user_found then
    if v_user.email_confirmed_at is null then
      raise exception 'A conta precisa confirmar o e-mail antes de liberar reservas.';
    end if;
    if exists(select 1 from public.usuarios u where u.id = v_user.id) then
      raise exception 'A conta já está vinculada a uma oficina. Use a recuperação do vínculo, não libere um novo teste.';
    end if;
    v_telefone := regexp_replace(coalesce(v_user.raw_user_meta_data->>'telefone',''), '[^0-9]', '', 'g');
    if left(v_telefone,2) = '55' and length(v_telefone) in (12,13) then
      v_telefone := substr(v_telefone,3);
    end if;
  elsif coalesce(p_liberar_telefone,false) then
    raise exception 'Para liberar o telefone, primeiro localize a conta confirmada correspondente.';
  end if;

  if v_telefone <> '' and exists (
    select 1 from public.oficinas o
    where regexp_replace(coalesce(o.telefone,''), '[^0-9]', '', 'g') = v_telefone
      and not exists(select 1 from public.usuarios u where u.oficina_id=o.id and u.papel='dono')
  ) then
    raise exception 'Existe uma oficina sem responsável com este telefone. Recupere o vínculo antes de liberar reservas.';
  end if;

  if coalesce(p_liberar_telefone,false) then
    if v_telefone !~ '^[1-9][1-9]9?[0-9]{8}
      raise exception 'A conta não possui telefone válido para liberar.';
    end if;
    delete from public.testes_usados where chave = 'tel:' || v_telefone;
    get diagnostics v_telefone_removido = row_count;
  end if;

  if coalesce(p_liberar_email,false) then
    delete from public.testes_usados where chave = 'email:' || v_canonico;
    get diagnostics v_email_removido = row_count;
  end if;

  if v_email_removido + v_telefone_removido = 0 then
    raise exception 'Nenhuma reserva encontrada para este e-mail ou telefone.';
  end if;

  insert into public.admin_auditoria_cadastros(admin_id,email,acao,motivo,detalhes)
  values (auth.uid(),v_email,'liberar_reserva_trial',btrim(p_motivo),
    jsonb_build_object('email_liberado',v_email_removido=1,'telefone_liberado',v_telefone_removido=1,
      'telefone',nullif(v_telefone,''),'auth_user_id',case when v_user_found then v_user.id else null end));

  return jsonb_build_object('email_liberado',v_email_removido=1,'telefone_liberado',v_telefone_removido=1);
end;
$$;

revoke all on function public.admin_diagnosticar_cadastro(text) from public, anon;
revoke all on function public.admin_reassociar_dono_oficina(text,uuid,text,text) from public, anon;
revoke all on function public.admin_liberar_reserva_trial(text,boolean,boolean,text) from public, anon;
grant execute on function public.admin_diagnosticar_cadastro(text) to authenticated;
grant execute on function public.admin_reassociar_dono_oficina(text,uuid,text,text) to authenticated;
grant execute on function public.admin_liberar_reserva_trial(text,boolean,boolean,text) to authenticated;

comment on table public.admin_auditoria_cadastros is
  'Auditoria imutável das ações de recuperação de cadastro executadas por administradores.';
 then
      raise exception 'A conta não possui telefone válido para liberar.';
    end if;
    if exists (
      select 1 from public.oficinas o
      where regexp_replace(coalesce(o.telefone,''), '[^0-9]', '', 'g') = v_telefone
        and not exists(select 1 from public.usuarios u where u.oficina_id=o.id and u.papel='dono')
    ) then
      raise exception 'Existe uma oficina sem responsável com este telefone. Recupere o vínculo antes de liberar o telefone.';
    end if;
    delete from public.testes_usados where chave = 'tel:' || v_telefone;
    get diagnostics v_telefone_removido = row_count;
  end if;

  if coalesce(p_liberar_email,false) then
    delete from public.testes_usados where chave = 'email:' || v_canonico;
    get diagnostics v_email_removido = row_count;
  end if;

  if v_email_removido + v_telefone_removido = 0 then
    raise exception 'Nenhuma reserva encontrada para este e-mail ou telefone.';
  end if;

  insert into public.admin_auditoria_cadastros(admin_id,email,acao,motivo,detalhes)
  values (auth.uid(),v_email,'liberar_reserva_trial',btrim(p_motivo),
    jsonb_build_object('email_liberado',v_email_removido=1,'telefone_liberado',v_telefone_removido=1,
      'telefone',nullif(v_telefone,''),'auth_user_id',case when v_user_found then v_user.id else null end));

  return jsonb_build_object('email_liberado',v_email_removido=1,'telefone_liberado',v_telefone_removido=1);
end;
$$;

revoke all on function public.admin_diagnosticar_cadastro(text) from public, anon;
revoke all on function public.admin_reassociar_dono_oficina(text,uuid,text,text) from public, anon;
revoke all on function public.admin_liberar_reserva_trial(text,boolean,boolean,text) from public, anon;
grant execute on function public.admin_diagnosticar_cadastro(text) to authenticated;
grant execute on function public.admin_reassociar_dono_oficina(text,uuid,text,text) to authenticated;
grant execute on function public.admin_liberar_reserva_trial(text,boolean,boolean,text) to authenticated;

comment on table public.admin_auditoria_cadastros is
  'Auditoria imutável das ações de recuperação de cadastro executadas por administradores.';
