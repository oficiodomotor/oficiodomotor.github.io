-- These functions are trigger entry points, not RPC endpoints.
-- Existing triggers keep working; EXECUTE is checked when a trigger is created,
-- while the owner remains able to manage the trigger and its function.
REVOKE EXECUTE ON FUNCTION public.definir_expiracao_token_orcamento()
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.impedir_alteracao_vinculo_financeiro_os()
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.impedir_exclusao_financeiro_os()
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.normalizar_cliente()
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.normalizar_moto()
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.normalizar_peca()
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.os_numerar()
  FROM PUBLIC, anon, authenticated, service_role;
