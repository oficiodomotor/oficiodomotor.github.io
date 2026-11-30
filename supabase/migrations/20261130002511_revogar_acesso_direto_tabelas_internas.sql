-- Estas tabelas sao acessadas exclusivamente por funcoes SECURITY DEFINER
-- de propriedade do postgres. Os papeis da API nao precisam de TRUNCATE,
-- REFERENCES, TRIGGER nem qualquer outro privilegio direto nelas.

revoke all on table
  public.alertas_seguranca,
  public.asaas_webhook_eventos,
  public.testes_usados
from anon, authenticated, service_role;
