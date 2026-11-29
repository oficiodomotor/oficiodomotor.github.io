-- Login de funcionários com usuário e senha temporária.
-- A senha nunca é armazenada nesta tabela: somente o Supabase Auth guarda o hash.

alter table public.usuarios
  add column if not exists usuario_login text,
  add column if not exists precisa_trocar_senha boolean not null default false;

alter table public.usuarios
  drop constraint if exists usuarios_usuario_login_formato_chk;

alter table public.usuarios
  add constraint usuarios_usuario_login_formato_chk
  check (
    usuario_login is null
    or usuario_login ~ '^[a-z0-9][a-z0-9._-]{1,22}[a-z0-9]$'
  );

create unique index if not exists usuarios_usuario_login_uidx
  on public.usuarios (usuario_login)
  where usuario_login is not null;

comment on column public.usuarios.usuario_login is
  'Identificador de acesso do funcionário, único globalmente e normalizado em minúsculas.';
comment on column public.usuarios.precisa_trocar_senha is
  'Bloqueia o acesso funcional do funcionário até cadastrar sua primeira senha ou uma nova senha após redefinição pelo dono.';

-- Funcionários com credencial temporária não podem usar as rotinas de OS.
create or replace function app_private.usuario_e_funcionario()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.usuarios u
    where u.id = (select auth.uid())
      and u.papel = 'funcionario'
      and u.precisa_trocar_senha = false
  )
$$;

-- A validação de acesso às OS também respeita a troca obrigatória de senha.
create or replace function app_private.pode_ver_os(p_os uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.ordens_servico o
    where o.id = p_os
      and o.oficina_id = public.minha_oficina_id()
      and (
        public.sou_dono()
        or (
          o.mecanico_id = (select auth.uid())
          and app_private.usuario_e_funcionario()
        )
      )
  )
$$;

-- Camada restritiva: mesmo uma sessão antiga não lê registros operacionais
-- enquanto a credencial temporária estiver pendente de troca.
drop policy if exists "Funcionario precisa trocar senha - OS" on public.ordens_servico;
create policy "Funcionario precisa trocar senha - OS"
  on public.ordens_servico as restrictive
  for select to authenticated
  using (
    not exists (
      select 1 from public.usuarios u
      where u.id = (select auth.uid())
        and u.papel = 'funcionario'
        and u.precisa_trocar_senha = true
    )
  );

drop policy if exists "Funcionario precisa trocar senha - clientes" on public.clientes;
create policy "Funcionario precisa trocar senha - clientes"
  on public.clientes as restrictive
  for select to authenticated
  using (
    not exists (
      select 1 from public.usuarios u
      where u.id = (select auth.uid())
        and u.papel = 'funcionario'
        and u.precisa_trocar_senha = true
    )
  );

drop policy if exists "Funcionario precisa trocar senha - veiculos" on public.motos;
create policy "Funcionario precisa trocar senha - veiculos"
  on public.motos as restrictive
  for select to authenticated
  using (
    not exists (
      select 1 from public.usuarios u
      where u.id = (select auth.uid())
        and u.papel = 'funcionario'
        and u.precisa_trocar_senha = true
    )
  );

drop policy if exists "Funcionario precisa trocar senha - itens OS" on public.os_itens;
create policy "Funcionario precisa trocar senha - itens OS"
  on public.os_itens as restrictive
  for select to authenticated
  using (
    not exists (
      select 1 from public.usuarios u
      where u.id = (select auth.uid())
        and u.papel = 'funcionario'
        and u.precisa_trocar_senha = true
    )
  );

drop policy if exists "Funcionario precisa trocar senha - fotos OS" on public.os_fotos;
create policy "Funcionario precisa trocar senha - fotos OS"
  on public.os_fotos as restrictive
  for select to authenticated
  using (
    not exists (
      select 1 from public.usuarios u
      where u.id = (select auth.uid())
        and u.papel = 'funcionario'
        and u.precisa_trocar_senha = true
    )
  );

drop policy if exists "Funcionario precisa trocar senha - observacoes OS" on public.os_observacoes;
create policy "Funcionario precisa trocar senha - observacoes OS"
  on public.os_observacoes as restrictive
  for select to authenticated
  using (
    not exists (
      select 1 from public.usuarios u
      where u.id = (select auth.uid())
        and u.papel = 'funcionario'
        and u.precisa_trocar_senha = true
    )
  );

-- A política de fotos no Storage também bloqueia sessões que ainda estejam abertas.
drop policy if exists "Funcionario precisa trocar senha - storage OS" on storage.objects;
create policy "Funcionario precisa trocar senha - storage OS"
  on storage.objects as restrictive
  for select to authenticated
  using (
    bucket_id <> 'os-fotos'
    or not exists (
      select 1 from public.usuarios u
      where u.id = (select auth.uid())
        and u.papel = 'funcionario'
        and u.precisa_trocar_senha = true
    )
  );

-- Somente a Edge Function autenticada do servidor altera a flag após verificar
-- a troca da senha no Supabase Auth. Não conceder UPDATE direto ao cliente.
revoke all on function app_private.usuario_e_funcionario() from public, anon;
revoke all on function app_private.pode_ver_os(uuid) from public, anon;
grant execute on function app_private.pode_ver_os(uuid) to authenticated;
