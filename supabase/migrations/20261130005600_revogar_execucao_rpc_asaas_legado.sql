-- A versão antiga não valida QR Code nem externalReference.
-- Os consumidores atuais usam exclusivamente a assinatura de seis parâmetros.
-- Revoga também PUBLIC, pois funções PostgreSQL recebem EXECUTE para PUBLIC por padrão.
-- Mantém a função para inspeção/rollback, mas impede chamadas pela Edge Function.
REVOKE EXECUTE ON FUNCTION public.asaas_confirmar_pagamento(text, text, text, numeric)
FROM PUBLIC, service_role, authenticated, anon;
