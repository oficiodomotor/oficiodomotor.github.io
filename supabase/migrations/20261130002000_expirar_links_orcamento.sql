-- Links públicos de orçamento expiram após 30 dias.
-- Os links existentes recebem 30 dias a partir desta migração para evitar
-- invalidar imediatamente orçamentos que já foram enviados.

alter table public.ordens_servico
  add column if not exists token_publico_expira_em timestamptz
  not null default (now() + interval '30 days');

create or replace function public.definir_expiracao_token_orcamento()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.token_publico_expira_em := now() + interval '30 days';
  elsif new.token_publico is distinct from old.token_publico then
    new.token_publico_expira_em := now() + interval '30 days';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_expirar_token_orcamento on public.ordens_servico;
create trigger trg_expirar_token_orcamento
before insert or update of token_publico on public.ordens_servico
for each row execute function public.definir_expiracao_token_orcamento();

create or replace function public.orcamento_publico(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  select jsonb_build_object(
    'oficina', jsonb_build_object(
      'nome', ofi.nome,
      'telefone', ofi.telefone,
      'endereco', ofi.endereco,
      'logo', ofi.logo_url
    ),
    'os', jsonb_build_object(
      'numero', o.numero,
      'status', o.status,
      'valor_total', o.valor_total,
      'defeito_relatado', o.defeito_relatado,
      'km_entrada', o.km_entrada,
      'criado_em', o.criado_em,
      'aprovado_em', o.aprovado_em
    ),
    'cliente', c.nome,
    'veiculo', jsonb_build_object(
      'tipo', m.tipo_veiculo,
      'placa', m.placa,
      'marca', m.marca,
      'modelo', m.modelo
    ),
    'moto', jsonb_build_object(
      'placa', m.placa,
      'marca', m.marca,
      'modelo', m.modelo
    ),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
        'tipo', i.tipo,
        'descricao', i.descricao,
        'quantidade', i.quantidade,
        'valor_unitario', i.valor_unitario
      ) order by i.criado_em)
      from public.os_itens i
      where i.os_id = o.id
    ), '[]'::jsonb),
    'fotos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'path', f.path,
        'legenda', f.legenda
      ) order by f.criado_em)
      from public.os_fotos f
      where f.os_id = o.id
    ), '[]'::jsonb)
  ) into v
  from public.ordens_servico o
  join public.oficinas ofi on ofi.id = o.oficina_id
  join public.clientes c on c.id = o.cliente_id
  join public.motos m on m.id = o.moto_id
  where o.token_publico = p_token
    and o.token_publico_expira_em > now();

  return v;
end;
$$;

create or replace function public.responder_orcamento(p_token text, p_aprovar boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ordens_servico;
begin
  select * into o
  from public.ordens_servico
  where token_publico = p_token
    and token_publico_expira_em > now()
  for update;

  if not found then return 'nao_encontrado'; end if;
  if o.status not in ('orcamento', 'aguardando_aprovacao') then return 'ja_respondido'; end if;

  update public.ordens_servico
     set status = case when p_aprovar then 'aprovado' else 'cancelado' end
   where id = o.id;

  return case when p_aprovar then 'aprovado' else 'recusado' end;
end;
$$;

create or replace function public.renovar_link_orcamento(p_os_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text;
begin
  if auth.uid() is null or not public.sou_dono() then
    return 'nao_permitido';
  end if;

  update public.ordens_servico
     set token_publico = replace(gen_random_uuid()::text, '-', '')
                       || replace(gen_random_uuid()::text, '-', '')
   where id = p_os_id
     and oficina_id = public.minha_oficina_id()
     and status in ('orcamento', 'aguardando_aprovacao')
  returning token_publico into v_token;

  if v_token is null then return 'nao_permitido'; end if;
  return v_token;
end;
$$;

revoke all on function public.renovar_link_orcamento(uuid) from public, anon;
grant execute on function public.renovar_link_orcamento(uuid) to authenticated;
