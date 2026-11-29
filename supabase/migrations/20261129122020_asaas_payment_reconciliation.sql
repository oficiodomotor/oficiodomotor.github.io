create extension if not exists pg_net;
do $$
begin
 if not exists(select 1 from vault.secrets where name='asaas_reconcile_token') then
  perform vault.create_secret(encode(gen_random_bytes(32),'hex'),'asaas_reconcile_token','Token interno para autorizar a reconciliação periódica de pagamentos Asaas');
 end if;
end $$;
create or replace function public.asaas_reconcile_authorize(p_token text)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_secret text;
begin
 if coalesce(auth.role(),'')<>'service_role' then return false; end if;
 select decrypted_secret into v_secret from vault.decrypted_secrets where name='asaas_reconcile_token' limit 1;
 return v_secret is not null and p_token is not null and length(p_token)>=32 and p_token=v_secret;
end $$;
revoke all on function public.asaas_reconcile_authorize(text) from public,anon,authenticated;
grant execute on function public.asaas_reconcile_authorize(text) to service_role;
create index if not exists idx_pagamentos_asaas_reconcile on public.pagamentos_assinatura(criado_em)
 where provedor='asaas' and status in ('aguardando_pagamento','expirado','cancelado') and asaas_pix_qrcode_id is not null;
select cron.schedule('asaas-payment-reconciliation','*/2 * * * *',$job$
 select net.http_post(
  url:='https://layuhmhkzqttgfhawpsh.supabase.co/functions/v1/asaas-reconcile',
  headers:=jsonb_build_object('Content-Type','application/json','x-reconcile-token',(select decrypted_secret from vault.decrypted_secrets where name='asaas_reconcile_token' limit 1)),
  body:='{}'::jsonb,timeout_milliseconds:=20000);
$job$);