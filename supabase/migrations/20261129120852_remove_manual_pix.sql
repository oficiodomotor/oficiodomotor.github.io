-- Remove definitivamente o fluxo legado de Pix manual.
-- A cobrança de assinaturas passa a ser exclusiva do Asaas.

drop function if exists public.solicitar_pagamento_assinatura(text);
drop function if exists public.registrar_comprovante_assinatura(uuid, text);
drop function if exists public.admin_confirmar_comprovante(uuid);
drop function if exists public.admin_rejeitar_comprovante(uuid, text);

drop table if exists public.configuracao_pix cascade;

-- O bucket legado foi verificado sem arquivos. Removemos suas permissões de acesso.
drop policy if exists "Comprovantes Pix envio pela propria oficina" on storage.objects;
drop policy if exists "Comprovantes Pix leitura propria oficina ou admin" on storage.objects;

alter table public.pagamentos_assinatura
  alter column provedor set default 'asaas';

alter table public.pagamentos_assinatura
  drop constraint if exists pagamentos_assinatura_provedor_check;
alter table public.pagamentos_assinatura
  add constraint pagamentos_assinatura_provedor_check
  check (provedor = 'asaas');

alter table public.pagamentos_assinatura
  drop constraint if exists pagamentos_assinatura_status_check;
alter table public.pagamentos_assinatura
  add constraint pagamentos_assinatura_status_check
  check (status in ('aguardando_pagamento', 'confirmado', 'cancelado', 'expirado'));

drop index if exists public.pagamentos_assinatura_um_pendente_por_oficina;
create unique index pagamentos_assinatura_um_pendente_por_oficina
  on public.pagamentos_assinatura(oficina_id)
  where status = 'aguardando_pagamento';
