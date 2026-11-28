-- Vincula um QR Code Pix estático individual ao pagamento local.
-- O Asaas só cria a cobrança após o recebimento do Pix.
alter table public.pagamentos_assinatura
  add column if not exists asaas_pix_qrcode_id text;

create unique index if not exists pagamentos_assinatura_asaas_pix_qrcode_id_uidx
  on public.pagamentos_assinatura(asaas_pix_qrcode_id)
  where asaas_pix_qrcode_id is not null;
