-- RECONSTRUCAO PARCIAL DE HISTORICO
-- O SQL original nao foi localizado. As definicoes abaixo reproduzem indices
-- de auditoria efetivamente presentes no catalogo de producao.
-- Esta reconstrucao nao afirma que estes eram todos os comandos originais.

create index if not exists alertas_seguranca_auth_user_id_idx
  on public.alertas_seguranca (auth_user_id);

create index if not exists alertas_seguranca_revisado_por_idx
  on public.alertas_seguranca (revisado_por);

create index if not exists os_historico_atribuicao_os_idx
  on public.os_historico_atribuicao (os_id, criado_em desc);

create index if not exists os_observacoes_os_idx
  on public.os_observacoes (os_id, criado_em);

create index if not exists solicitacoes_melhorias_criado_por_idx
  on public.solicitacoes_melhorias (criado_por);
