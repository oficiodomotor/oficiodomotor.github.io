-- RECONSTRUCAO DE HISTORICO
-- O SQL original nao foi encontrado no repositorio. Esta versao idempotente
-- recompõe os indices de chaves estrangeiras de cobranca confirmados no catalogo
-- de producao. Nao executar manualmente em producao; a versao ja consta como aplicada.

create index if not exists pagamentos_assinatura_criado_por_idx
  on public.pagamentos_assinatura (criado_por);

create index if not exists pagamentos_assinatura_confirmado_por_idx
  on public.pagamentos_assinatura (confirmado_por);

create index if not exists pagamentos_assinatura_plano_idx
  on public.pagamentos_assinatura (plano);

create index if not exists pagamentos_assinatura_oficina_criado
  on public.pagamentos_assinatura (oficina_id, criado_em desc);

create index if not exists comprovantes_assinatura_analisado_por_idx
  on public.comprovantes_assinatura (analisado_por);

create index if not exists comprovantes_assinatura_enviado_por_idx
  on public.comprovantes_assinatura (enviado_por);

create index if not exists comprovantes_assinatura_oficina_id_idx
  on public.comprovantes_assinatura (oficina_id);

create index if not exists comprovantes_assinatura_pagamento
  on public.comprovantes_assinatura (pagamento_id, enviado_em desc);

create index if not exists eventos_cobranca_ator_id_idx
  on public.eventos_cobranca (ator_id);

create index if not exists eventos_cobranca_comprovante_id_idx
  on public.eventos_cobranca (comprovante_id);

create index if not exists eventos_cobranca_oficina_criado
  on public.eventos_cobranca (oficina_id, criado_em desc);

create index if not exists eventos_cobranca_pagamento_id_idx
  on public.eventos_cobranca (pagamento_id);

create index if not exists notificacoes_cobranca_oficina
  on public.notificacoes_cobranca (oficina_id, criado_em desc);

create index if not exists notificacoes_cobranca_pagamento_id_idx
  on public.notificacoes_cobranca (pagamento_id);

create index if not exists planos_cobranca_atualizado_por_idx
  on public.planos_cobranca (atualizado_por);
