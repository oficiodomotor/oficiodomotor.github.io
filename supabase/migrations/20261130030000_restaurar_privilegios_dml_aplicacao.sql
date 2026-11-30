-- Restore only the column-level DML privileges required by the current UI.
-- RLS policies remain the row-level authorization boundary. Column-level grants
-- prevent owners from editing subscription, billing, token, stock-balance or
-- audit-controlled fields directly through the Data API.

-- Configuracoes.tsx edits only these workshop profile/preferences fields.
grant update (nome, telefone, endereco, logo_url, msg_orcamento, msg_pronta, msg_lembrete, tipo_atendimento)
  on table public.oficinas to authenticated;

-- NovaOS.tsx inserts only these fields; oficina_id, number, status, token and
-- timestamps are supplied by defaults/triggers. OSDetalhe.tsx changes status.
grant insert (cliente_id, moto_id, defeito_relatado, km_entrada)
  on table public.ordens_servico to authenticated;
grant update (status)
  on table public.ordens_servico to authenticated;

-- CatalogoPecas.tsx edits descriptive/pricing fields only. Stock quantity
-- changes continue through ajustar_estoque_peca() so movement history is kept.
grant update (nome, codigo, preco_venda, estoque_minimo, tipo_veiculo)
  on table public.pecas to authenticated;
