-- Restore only the DML privileges required by the current application UI.
-- Existing RLS policies remain the authorization boundary:
--   oficinas: owner of the same workshop + active subscription
--   ordens_servico: owner of the same workshop + active subscription
--   pecas: owner of the same workshop + active subscription
-- Employees remain restricted by RLS and use the dedicated SECURITY DEFINER
-- RPC for their permitted OS status transitions.

grant update on table public.oficinas to authenticated;
grant insert, update on table public.ordens_servico to authenticated;
grant update on table public.pecas to authenticated;
