-- Impede apagar uma OS quando ainda existem peças cuja baixa já foi registrada.
-- A exclusão em cascata apaga os_itens depois da remoção da OS; nesse momento,
-- o gatilho de os_itens_ajustar_estoque não consegue mais ler estoque_baixado
-- na OS pai e, portanto, não consegue devolver as quantidades ao estoque.
create or replace function public.os_bloquear_exclusao_com_pecas_baixadas()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if old.estoque_baixado
     and exists (
       select 1
         from public.os_itens as i
        where i.os_id = old.id
          and i.oficina_id = old.oficina_id
          and i.peca_id is not null
     )
  then
    raise exception 'Não é possível excluir uma OS com peças já baixadas do estoque. Remova os itens para estornar o estoque ou preserve o atendimento.'
      using errcode = '23514';
  end if;

  return old;
end;
$function$;

drop trigger if exists os_bloquear_exclusao_com_pecas_baixadas_trg
  on public.ordens_servico;

create trigger os_bloquear_exclusao_com_pecas_baixadas_trg
before delete on public.ordens_servico
for each row
execute function public.os_bloquear_exclusao_com_pecas_baixadas();
