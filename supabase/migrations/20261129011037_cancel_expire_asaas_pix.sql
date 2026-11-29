create extension if not exists pg_cron with schema pg_catalog;

alter table public.pagamentos_assinatura
  drop constraint if exists pagamentos_assinatura_status_check;

alter table public.pagamentos_assinatura
  add constraint pagamentos_assinatura_status_check
  check (status = any (array[
    'aguardando_comprovante'::text,
    'aguardando_pagamento'::text,
    'em_analise'::text,
    'confirmado'::text,
    'cancelado'::text,
    'expirado'::text
  ]));

create or replace function public.expirar_pagamentos_asaas()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total integer;
begin
  update public.pagamentos_assinatura
     set status = 'expirado',
         asaas_status = 'EXPIRED'
   where provedor = 'asaas'
     and status = 'aguardando_pagamento'
     and pix_expira_em is not null
     and pix_expira_em <= now();

  get diagnostics v_total = row_count;
  return v_total;
end;
$$;

revoke all on function public.expirar_pagamentos_asaas() from public, anon, authenticated;

select cron.schedule(
  'expirar-pagamentos-asaas',
  '*/5 * * * *',
  'select public.expirar_pagamentos_asaas();'
);