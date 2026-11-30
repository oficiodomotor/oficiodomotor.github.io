-- Indexa as cinco FKs de tabelas de historico apontadas pelo advisor.
-- As tabelas sao pequenas; IF NOT EXISTS torna a migracao segura para ambientes
-- onde algum indice ja tenha sido criado manualmente.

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
