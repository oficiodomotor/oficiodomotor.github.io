-- A versão antiga não valida QR Code nem externalReference.
-- Os consumidores atuais usam exclusivamente a assinatura de seis parâmetros.
-- Mantém a função para inspeção/rollback, mas impede chamadas pela Edge Function.
REVOKE EXECUTE ON FUNCTION public.asaas_confirmar_pagamento(text, text, text, numeric)
FROM service_role, authenticated, anon;
