-- RECONSTRUCAO DE HISTORICO
-- Recompõe o privilégio SELECT de service_role confirmado no ACL de produção.
-- O SQL original nao foi encontrado no repositorio.

grant select on table public.planos_cobranca to service_role;
