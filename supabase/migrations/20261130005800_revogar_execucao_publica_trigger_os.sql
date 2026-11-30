-- This SECURITY DEFINER function is invoked only by its DELETE trigger, not by API clients.
-- Trigger execution does not require callers to retain direct EXECUTE privileges.
REVOKE EXECUTE ON FUNCTION public.os_bloquear_exclusao_com_pecas_baixadas()
FROM PUBLIC, anon, authenticated, service_role;
