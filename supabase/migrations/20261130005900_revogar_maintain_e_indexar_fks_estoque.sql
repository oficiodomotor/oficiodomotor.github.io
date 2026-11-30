-- API clients do not need PostgreSQL table-maintenance privileges.
-- MAINTAIN permits VACUUM, ANALYZE, CLUSTER, REINDEX, REFRESH MATERIALIZED VIEW and LOCK TABLE.
REVOKE MAINTAIN ON ALL TABLES IN SCHEMA public
FROM anon, authenticated;

-- Keep future tables created by the application migration owner equally restricted.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
REVOKE MAINTAIN ON TABLES FROM anon, authenticated;

-- Cover the two unindexed foreign keys reported on the stock movement ledger.
CREATE INDEX IF NOT EXISTS movimentacoes_estoque_peca_id_idx
  ON public.movimentacoes_estoque (peca_id);

CREATE INDEX IF NOT EXISTS movimentacoes_estoque_responsavel_id_idx
  ON public.movimentacoes_estoque (responsavel_id);
