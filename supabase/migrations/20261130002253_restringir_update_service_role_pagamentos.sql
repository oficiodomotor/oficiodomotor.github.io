-- Reduz o UPDATE do service_role na tabela de cobrancas aos campos
-- efetivamente atualizados pelas Edge Functions do Asaas.
-- Leitura e insercao permanecem inalteradas.

revoke update on table public.pagamentos_assinatura from service_role;

grant update (
  status,
  asaas_payment_id,
  asaas_status,
  asaas_pix_qrcode_id,
  pix_payload,
  pix_encoded_image,
  pix_expira_em
) on table public.pagamentos_assinatura to service_role;
