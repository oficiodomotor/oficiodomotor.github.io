-- Acesso de funcionarios: permissao por OS atribuida, aplicada no banco.
create schema if not exists app_private;

alter table public.usuarios drop constraint if exists usuarios_papel_check;
alter table public.usuarios add constraint usuarios_papel_check check (papel in ('dono','funcionario'));

alter table public.ordens_servico
  add column if not exists mecanico_id uuid references public.usuarios(id) on delete set null;

create index if not exists ordens_servico_mecanico_idx
  on public.ordens_servico (mecanico_id, oficina_id);

create table if not exists public.os_historico_atribuicao (
  id uuid primary key default gen_random_uuid(),
  oficina_id uuid not null references public.oficinas(id) on delete cascade,
  os_id uuid not null references public.ordens_servico(id) on delete cascade,
  funcionario_id uuid references public.usuarios(id) on delete set null,
  atribuido_por uuid references auth.users(id),
  criado_em timestamptz not null default now()
);
create index if not exists os_historico_atribuicao_os_idx
  on public.os_historico_atribuicao(os_id, criado_em desc);

create table if not exists public.os_observacoes (
  id uuid primary key default gen_random_uuid(),
  oficina_id uuid not null references public.oficinas(id) on delete cascade,
  os_id uuid not null references public.ordens_servico(id) on delete cascade,
  autor_id uuid not null references auth.users(id),
  texto text not null check (length(trim(texto)) between 1 and 2000),
  criado_em timestamptz not null default now()
);
create index if not exists os_observacoes_os_idx on public.os_observacoes(os_id, criado_em);

create or replace function app_private.usuario_e_funcionario()
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(select 1 from public.usuarios u where u.id=auth.uid() and u.papel='funcionario')
$$;

create or replace function app_private.pode_ver_os(p_os uuid)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists (
    select 1 from public.ordens_servico o
    where o.id=p_os and o.oficina_id=public.minha_oficina_id()
      and (public.sou_dono() or o.mecanico_id=auth.uid())
  )
$$;

create or replace function public.atribuir_funcionario_os(p_os uuid, p_funcionario uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_oficina uuid;
begin
  if not public.sou_dono() then raise exception 'Somente o dono pode atribuir atendimentos'; end if;
  if not public.assinatura_ok() then raise exception 'Assinatura inativa: não é possível alterar atendimentos'; end if;
  select oficina_id into v_oficina from public.ordens_servico where id=p_os and oficina_id=public.minha_oficina_id() for update;
  if v_oficina is null then raise exception 'Atendimento não encontrado'; end if;
  if p_funcionario is not null and not exists (
    select 1 from public.usuarios where id=p_funcionario and oficina_id=v_oficina and papel='funcionario'
  ) then raise exception 'Funcionário inválido para esta oficina'; end if;
  update public.ordens_servico set mecanico_id=p_funcionario where id=p_os;
end $$;

create or replace function public.funcionario_atualizar_status_os(p_os uuid, p_status text)
returns void language plpgsql security definer set search_path=''
as $$
begin
  if not app_private.usuario_e_funcionario() then raise exception 'Acesso exclusivo de funcionário'; end if;
  if not public.assinatura_ok() then raise exception 'Assinatura inativa: não é possível alterar atendimentos'; end if;
  if p_status not in ('orcamento','aguardando_aprovacao','em_andamento','pronto','entregue','cancelado') then
    raise exception 'Status inválido';
  end if;
  if exists(select 1 from public.ordens_servico where id=p_os and status='entregue') then
    raise exception 'Atendimento entregue não pode ser reaberto pelo funcionário';
  end if;
  update public.ordens_servico
     set status=p_status,
         aprovado_em=case when p_status='em_andamento' then coalesce(aprovado_em,now()) else aprovado_em end,
         entregue_em=case when p_status='entregue' then coalesce(entregue_em,now()) else entregue_em end
   where id=p_os and oficina_id=public.minha_oficina_id() and mecanico_id=auth.uid();
  if not found then raise exception 'Atendimento não atribuído a este funcionário'; end if;
end $$;

-- Remover as políticas amplas que davam acesso a todos os registros da oficina.
drop policy if exists "os: da propria oficina" on public.ordens_servico;
drop policy if exists "clientes: da propria oficina" on public.clientes;
drop policy if exists "motos: da propria oficina" on public.motos;
drop policy if exists "os_itens: da propria oficina" on public.os_itens;
drop policy if exists "os_fotos: da propria oficina" on public.os_fotos;
drop policy if exists "usuarios: ver da mesma oficina" on public.usuarios;

drop policy if exists "assinatura: so grava se ativa (update)" on public.ordens_servico;
drop policy if exists "assinatura: so grava se ativa (insert)" on public.ordens_servico;
drop policy if exists "assinatura: so grava se ativa (delete)" on public.ordens_servico;
drop policy if exists "assinatura: so grava se ativa (update)" on public.clientes;
drop policy if exists "assinatura: so grava se ativa (insert)" on public.clientes;
drop policy if exists "assinatura: so grava se ativa (delete)" on public.clientes;
drop policy if exists "assinatura: so grava se ativa (update)" on public.motos;
drop policy if exists "assinatura: so grava se ativa (insert)" on public.motos;
drop policy if exists "assinatura: so grava se ativa (delete)" on public.motos;
drop policy if exists "assinatura: so grava se ativa (update)" on public.os_itens;
drop policy if exists "assinatura: so grava se ativa (insert)" on public.os_itens;
drop policy if exists "assinatura: so grava se ativa (delete)" on public.os_itens;
drop policy if exists "assinatura: so grava se ativa (update)" on public.os_fotos;
drop policy if exists "assinatura: so grava se ativa (insert)" on public.os_fotos;
drop policy if exists "assinatura: so grava se ativa (delete)" on public.os_fotos;
drop policy if exists "plano completo: financeiro" on public.financeiro;
drop policy if exists "financeiro: so o dono da oficina" on public.financeiro;
create policy "Financeiro somente dono e plano" on public.financeiro
for all using (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok() and public.plano_completo_ok())
with check (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok() and public.plano_completo_ok());

drop policy if exists "lembretes: da propria oficina" on public.lembretes;
drop policy if exists "plano completo: lembretes" on public.lembretes;
drop policy if exists "assinatura: so grava se ativa (update)" on public.lembretes;
drop policy if exists "assinatura: so grava se ativa (insert)" on public.lembretes;
drop policy if exists "assinatura: so grava se ativa (delete)" on public.lembretes;
create policy "Lembretes somente dono e plano" on public.lembretes
for all using (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok() and public.plano_completo_ok())
with check (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok() and public.plano_completo_ok());

create policy "OS leitura dono ou atribuido" on public.ordens_servico
for select using (oficina_id=public.minha_oficina_id() and (public.sou_dono() or mecanico_id=auth.uid()));
create policy "OS dono insere" on public.ordens_servico
for insert with check (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());
create policy "OS dono atualiza" on public.ordens_servico
for update using (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok())
with check (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());
create policy "OS dono exclui" on public.ordens_servico
for delete using (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());

create policy "Clientes dono ou vinculados a OS" on public.clientes
for select using (oficina_id=public.minha_oficina_id() and (
  public.sou_dono() or exists(select 1 from public.ordens_servico o where o.cliente_id=clientes.id and o.mecanico_id=auth.uid())
));
create policy "Clientes somente dono grava" on public.clientes
for all using (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok())
with check (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());

create policy "Veiculos dono ou vinculados a OS" on public.motos
for select using (oficina_id=public.minha_oficina_id() and (
  public.sou_dono() or exists(select 1 from public.ordens_servico o where o.moto_id=motos.id and o.mecanico_id=auth.uid())
));
create policy "Veiculos somente dono grava" on public.motos
for all using (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok())
with check (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());

create policy "Itens OS dono ou atribuido leitura" on public.os_itens
for select using (oficina_id=public.minha_oficina_id() and (public.sou_dono() or app_private.pode_ver_os(os_id)));
create policy "Itens OS somente dono grava" on public.os_itens
for all using (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok())
with check (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());

create policy "Fotos OS dono ou atribuido leitura" on public.os_fotos
for select using (oficina_id=public.minha_oficina_id() and (public.sou_dono() or app_private.pode_ver_os(os_id)));
create policy "Fotos OS somente dono grava" on public.os_fotos
for all using (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok())
with check (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());

create policy "Usuarios dono ou proprio perfil" on public.usuarios
for select using (oficina_id=public.minha_oficina_id() and (public.sou_dono() or id=auth.uid()));

alter table public.os_historico_atribuicao enable row level security;
alter table public.os_observacoes enable row level security;
create policy "Historico atribuicao dono" on public.os_historico_atribuicao
for select using (oficina_id=public.minha_oficina_id() and public.sou_dono());
create policy "Observacoes OS leitura" on public.os_observacoes
for select using (oficina_id=public.minha_oficina_id() and app_private.pode_ver_os(os_id));
create policy "Observacoes OS inserir" on public.os_observacoes
for insert with check (
  oficina_id=public.minha_oficina_id() and autor_id=auth.uid()
  and app_private.pode_ver_os(os_id)
  and public.assinatura_ok()
);

revoke all on function public.atribuir_funcionario_os(uuid,uuid) from public, anon;
grant execute on function public.atribuir_funcionario_os(uuid,uuid) to authenticated;
revoke all on function public.funcionario_atualizar_status_os(uuid,text) from public, anon;
grant execute on function public.funcionario_atualizar_status_os(uuid,text) to authenticated;
revoke all on function app_private.usuario_e_funcionario() from public, anon, authenticated;
revoke all on function app_private.pode_ver_os(uuid) from public, anon, authenticated;

-- Funcionarios nao consultam catalogo/estoque nem podem ver tabelas de gestao.
do $$
declare p record;
begin
  for p in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname='public' and tablename in ('servicos_catalogo','pecas')
  loop
    execute format('drop policy %I on %I.%I',p.policyname,p.schemaname,p.tablename);
  end loop;
end $$;
create policy "Catalogo somente dono servicos" on public.servicos_catalogo
for all using (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok())
with check (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());
create policy "Catalogo somente dono pecas" on public.pecas
for all using (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok())
with check (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());

grant execute on function app_private.pode_ver_os(uuid) to authenticated;
drop policy if exists "assinatura: so grava se ativa (update)" on public.financeiro;
drop policy if exists "assinatura: so grava se ativa (insert)" on public.financeiro;
drop policy if exists "assinatura: so grava se ativa (delete)" on public.financeiro;
drop policy if exists "plano completo: fotos de OS" on public.os_fotos;
drop policy if exists "plano completo: itens de pecas" on public.os_itens;
drop policy if exists "Itens OS somente dono grava" on public.os_itens;
create policy "Itens OS somente dono grava" on public.os_itens
for all using (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok() and (tipo <> 'peca' or public.plano_completo_ok()))
with check (oficina_id=public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok() and (tipo <> 'peca' or public.plano_completo_ok()));
drop policy if exists "os-fotos: atualizacao plano completo assinatura ativa" on storage.objects;
drop policy if exists "os-fotos: envio plano completo assinatura ativa" on storage.objects;
drop policy if exists "os-fotos: exclusao plano completo assinatura ativa" on storage.objects;
drop policy if exists "os-fotos: leitura da propria oficina plano completo" on storage.objects;
create policy "Fotos OS leitura dono ou atribuido" on storage.objects
for select using (
  bucket_id='os-fotos'
  and (storage.foldername(name))[1]=public.minha_oficina_id()::text
  and (public.sou_dono() or app_private.pode_ver_os(((storage.foldername(name))[2])::uuid))
);
create policy "Fotos OS grava somente dono" on storage.objects
for insert with check (
  bucket_id='os-fotos' and public.sou_dono()
  and (storage.foldername(name))[1]=public.minha_oficina_id()::text
  and public.assinatura_ok() and public.plano_completo_ok()
);
create policy "Fotos OS altera somente dono" on storage.objects
for update using (
  bucket_id='os-fotos' and public.sou_dono()
  and (storage.foldername(name))[1]=public.minha_oficina_id()::text
  and public.assinatura_ok() and public.plano_completo_ok()
) with check (
  bucket_id='os-fotos' and public.sou_dono()
  and (storage.foldername(name))[1]=public.minha_oficina_id()::text
  and public.assinatura_ok() and public.plano_completo_ok()
);
create policy "Fotos OS remove somente dono" on storage.objects
for delete using (
  bucket_id='os-fotos' and public.sou_dono()
  and (storage.foldername(name))[1]=public.minha_oficina_id()::text
  and public.assinatura_ok() and public.plano_completo_ok()
);

-- Vinculo composto impede atribuir funcionario de outra oficina, inclusive por SQL direto.
create unique index if not exists usuarios_id_oficina_uidx on public.usuarios(id, oficina_id);
alter table public.ordens_servico drop constraint if exists ordens_servico_mecanico_oficina_fk;
alter table public.ordens_servico
  add constraint ordens_servico_mecanico_oficina_fk
  foreign key (mecanico_id,oficina_id)
  references public.usuarios(id,oficina_id)
  on delete set null (mecanico_id)
  deferrable initially deferred;
alter table public.os_historico_atribuicao alter column atribuido_por drop not null;

create or replace function app_private.registrar_atribuicao_os()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_papel text;
begin
  if new.mecanico_id is not null then
    select papel into v_papel from public.usuarios
     where id=new.mecanico_id and oficina_id=new.oficina_id;
    if v_papel is distinct from 'funcionario' then
      raise exception 'A OS só pode ser atribuída a um funcionário ativo da mesma oficina';
    end if;
  end if;
  if tg_op='INSERT' or new.mecanico_id is distinct from old.mecanico_id then
    insert into public.os_historico_atribuicao(oficina_id,os_id,funcionario_id,atribuido_por)
    values(new.oficina_id,new.id,new.mecanico_id,auth.uid());
  end if;
  return new;
end $$;
drop trigger if exists trg_registrar_atribuicao_os on public.ordens_servico;
create trigger trg_registrar_atribuicao_os
after insert or update of mecanico_id on public.ordens_servico
for each row execute function app_private.registrar_atribuicao_os();

-- Elimina o convite por código antigo: o novo fluxo exige convite de e-mail emitido pelo servidor.
drop function if exists public.entrar_oficina(text,text);
drop function if exists public.renovar_convite();
alter table public.oficinas drop column if exists codigo_convite;

revoke all on public.os_observacoes from public, anon;
grant select, insert on public.os_observacoes to authenticated;
revoke all on public.os_historico_atribuicao from public, anon;
grant select on public.os_historico_atribuicao to authenticated;
