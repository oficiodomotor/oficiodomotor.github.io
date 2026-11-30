-- RECONSTRUCAO DE HISTORICO
-- Recompõe o privilégio SELECT de service_role confirmado no ACL de produção.
-- O SQL original nao foi encontrado no repositorio.

grant select on table public.usuarios to service_role;
