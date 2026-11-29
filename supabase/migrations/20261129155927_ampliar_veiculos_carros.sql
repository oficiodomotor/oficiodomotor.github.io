-- Expande o cadastro de oficinas para atender motos, carros ou ambos.
-- A tabela interna "motos" é preservada para compatibilidade; agora armazena veículos dos dois tipos.
-- Registros existentes permanecem classificados como moto.

alter table public.oficinas
  add column if not exists tipo_atendimento text not null default 'moto';

alter table public.oficinas
  drop constraint if exists oficinas_tipo_atendimento_check;

alter table public.oficinas
  add constraint oficinas_tipo_atendimento_check
  check (tipo_atendimento in ('moto', 'carro', 'ambos'));

alter table public.motos
  add column if not exists tipo_veiculo text not null default 'moto';

alter table public.motos
  drop constraint if exists motos_tipo_veiculo_check;

alter table public.motos
  add constraint motos_tipo_veiculo_check
  check (tipo_veiculo in ('moto', 'carro'));

create index if not exists motos_oficina_tipo_veiculo_idx
  on public.motos (oficina_id, tipo_veiculo);

-- Mantém a alteração do perfil de atendimento sob a mesma autorização de dono e assinatura.
grant update (tipo_atendimento) on table public.oficinas to authenticated;

-- Novo caminho de cadastro: mantém todas as validações da função original e grava o tipo escolhido.
-- O overload antigo de quatro argumentos permanece para clientes já instalados/versões antigas.
create or replace function app_private.iniciar_trial_oficina(
  p_nome text,
  p_telefone text,
  p_usuario_nome text,
  p_plano text,
  p_tipo_atendimento text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_oficina_id uuid;
begin
  if p_tipo_atendimento is null
     or p_tipo_atendimento not in ('moto', 'carro', 'ambos') then
    raise exception 'Escolha se sua oficina atende motos, carros ou os dois.';
  end if;

  v_oficina_id := app_private.iniciar_trial_oficina(
    p_nome, p_telefone, p_usuario_nome, p_plano
  );

  update public.oficinas
     set tipo_atendimento = p_tipo_atendimento
   where id = v_oficina_id;

  return v_oficina_id;
end;
$function$;

revoke all on function app_private.iniciar_trial_oficina(text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function app_private.iniciar_trial_oficina(text, text, text, text, text)
  to authenticated;

create or replace function public.iniciar_trial_oficina(
  p_nome text,
  p_telefone text,
  p_usuario_nome text,
  p_plano text,
  p_tipo_atendimento text
)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select app_private.iniciar_trial_oficina($1, $2, $3, $4, $5);
$function$;

revoke all on function public.iniciar_trial_oficina(text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.iniciar_trial_oficina(text, text, text, text, text)
  to authenticated;

-- Envia o veículo em linguagem genérica no orçamento público, mantendo "moto" para links/clientes antigos.
create or replace function public.orcamento_publico(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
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
  where o.token_publico = p_token;

  return v;
end;
$function$;

revoke all on function public.orcamento_publico(text) from public, anon;
grant execute on function public.orcamento_publico(text) to anon, authenticated;

-- A escolha da oficina também é respeitada no banco, não apenas nos formulários.
create or replace function app_private.validar_tipo_veiculo_oficina()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_tipo_atendimento text;
begin
  -- Uma oficina pode mudar seu perfil sem bloquear a leitura ou a edição
  -- de veículos antigos. A validação ocorre ao cadastrar ou trocar o tipo.
  if tg_op = 'UPDATE'
     and new.oficina_id = old.oficina_id
     and new.tipo_veiculo = old.tipo_veiculo then
    return new;
  end if;

  select o.tipo_atendimento
    into v_tipo_atendimento
    from public.oficinas o
   where o.id = new.oficina_id;

  if v_tipo_atendimento is null then
    raise exception 'Não foi possível identificar o tipo de atendimento da oficina.';
  end if;

  if v_tipo_atendimento <> 'ambos'
     and new.tipo_veiculo <> v_tipo_atendimento then
    raise exception 'Este cadastro não combina com os veículos que sua oficina atende. Confira os ajustes da oficina.';
  end if;

  return new;
end;
$function$;

revoke all on function app_private.validar_tipo_veiculo_oficina()
  from public, anon, authenticated;

drop trigger if exists motos_validar_tipo_atendimento on public.motos;
create trigger motos_validar_tipo_atendimento
before insert or update of oficina_id, tipo_veiculo
on public.motos
for each row
execute function app_private.validar_tipo_veiculo_oficina();

notify pgrst, 'reload schema';
