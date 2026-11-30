-- Indexes for foreign-key lookups and cascading-reference checks on admin audit.
CREATE INDEX IF NOT EXISTS admin_auditoria_cadastros_admin_id_idx
  ON public.admin_auditoria_cadastros (admin_id);

CREATE INDEX IF NOT EXISTS admin_auditoria_cadastros_oficina_id_idx
  ON public.admin_auditoria_cadastros (oficina_id);
