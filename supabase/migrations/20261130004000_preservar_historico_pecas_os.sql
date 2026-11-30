-- Preserve os vínculos históricos entre peças e itens de ordens de serviço.
-- A exclusão de uma peça referenciada deve falhar em vez de definir os_itens.peca_id como NULL.
ALTER TABLE public.os_itens
  DROP CONSTRAINT IF EXISTS os_itens_peca_id_fkey;

ALTER TABLE public.os_itens
  ADD CONSTRAINT os_itens_peca_id_fkey
  FOREIGN KEY (peca_id)
  REFERENCES public.pecas(id)
  ON DELETE RESTRICT;
