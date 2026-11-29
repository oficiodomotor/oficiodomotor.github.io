create or replace function public.impedir_exclusao_financeiro_os()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.os_id is not null then
    raise exception 'Movimentos financeiros gerados por ordem de serviço não podem ser apagados.'
      using errcode = 'P0001';
  end if;
  return old;
end;
$$;

drop trigger if exists trg_impedir_exclusao_financeiro_os on public.financeiro;

create trigger trg_impedir_exclusao_financeiro_os
before delete on public.financeiro
for each row
execute function public.impedir_exclusao_financeiro_os();
