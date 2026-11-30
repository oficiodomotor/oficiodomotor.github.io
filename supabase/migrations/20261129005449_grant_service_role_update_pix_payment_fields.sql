-- RECONSTRUCAO DE HISTORICO
-- O ACL de producao confirma UPDATE em nivel de tabela para service_role.
-- O nome original sugere campos PIX, mas o catalogo atual registra o privilegio
-- em nivel de tabela, nao como grant por coluna. Recompomos o estado efetivo.

grant update on table public.pagamentos_assinatura to service_role;
