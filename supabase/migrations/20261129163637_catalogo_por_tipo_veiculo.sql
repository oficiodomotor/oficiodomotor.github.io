-- Classifica serviços e peças pela aplicação, sem alterar os históricos existentes.
-- Itens já cadastrados recebem "ambos" para continuarem disponíveis.

alter table public.servicos_catalogo
  add column if not exists tipo_veiculo text not null default 'ambos';

alter table public.servicos_catalogo
  drop constraint if exists servicos_catalogo_tipo_veiculo_check;

alter table public.servicos_catalogo
  add constraint servicos_catalogo_tipo_veiculo_check
  check (tipo_veiculo in ('moto', 'carro', 'ambos'));

alter table public.pecas
  add column if not exists tipo_veiculo text not null default 'ambos';

alter table public.pecas
  drop constraint if exists pecas_tipo_veiculo_check;

alter table public.pecas
  add constraint pecas_tipo_veiculo_check
  check (tipo_veiculo in ('moto', 'carro', 'ambos'));

create index if not exists servicos_catalogo_oficina_tipo_idx
  on public.servicos_catalogo (oficina_id, tipo_veiculo);

create index if not exists pecas_oficina_tipo_veiculo_idx
  on public.pecas (oficina_id, tipo_veiculo);

-- A regra é aplicada no banco para que chamadas diretas à API também respeitem
-- o tipo de atendimento configurado para a oficina.
create or replace function app_private.validar_aplicacao_catalogo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_tipo_atendimento text;
begin
  -- Edições de nome, preço e estoque não alteram a classificação já guardada.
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

  if new.tipo_veiculo = 'ambos' or v_tipo_atendimento = 'ambos' then
    return new;
  end if;

  if new.tipo_veiculo <> v_tipo_atendimento then
    raise exception 'Este item não combina com os veículos que sua oficina atende.';
  end if;

  return new;
end;
$function$;

revoke all on function app_private.validar_aplicacao_catalogo()
  from public, anon, authenticated;

drop trigger if exists servicos_catalogo_validar_aplicacao on public.servicos_catalogo;
create trigger servicos_catalogo_validar_aplicacao
before insert or update of oficina_id, tipo_veiculo
on public.servicos_catalogo
for each row
execute function app_private.validar_aplicacao_catalogo();

drop trigger if exists pecas_validar_aplicacao on public.pecas;
create trigger pecas_validar_aplicacao
before insert or update of oficina_id, tipo_veiculo
on public.pecas
for each row
execute function app_private.validar_aplicacao_catalogo();

notify pgrst, 'reload schema';
