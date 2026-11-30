-- RECONSTRUCAO DE HISTORICO
-- Indices confirmados como ausentes para FKs de auditoria no catalogo de producao.
-- O SQL original nao foi encontrado no repositorio. Esta versao e idempotente.

create index if not exists os_historico_atribuicao_atribuido_por_idx
  on public.os_historico_atribuicao (atribuido_por);

create index if not exists os_historico_atribuicao_funcionario_id_idx
  on public.os_historico_atribuicao (funcionario_id);

create index if not exists os_historico_atribuicao_oficina_id_idx
  on public.os_historico_atribuicao (oficina_id);

create index if not exists os_observacoes_autor_id_idx
  on public.os_observacoes (autor_id);

create index if not exists os_observacoes_oficina_id_idx
  on public.os_observacoes (oficina_id);
