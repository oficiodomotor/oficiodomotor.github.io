-- Preserva o vínculo entre lançamentos do caixa e suas ordens de serviço.
-- Uma OS com lançamento financeiro não pode ser excluída nem desvinculada.

ALTER TABLE public.financeiro
  DROP CONSTRAINT financeiro_os_id_fkey;

ALTER TABLE public.financeiro
  ADD CONSTRAINT financeiro_os_id_fkey
  FOREIGN KEY (os_id)
  REFERENCES public.ordens_servico(id)
  ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION public.impedir_alteracao_vinculo_financeiro_os()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.os_id IS NOT NULL AND NEW.os_id IS DISTINCT FROM OLD.os_id THEN
    RAISE EXCEPTION 'O vínculo de um lançamento financeiro com a ordem de serviço não pode ser alterado.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_preservar_vinculo_financeiro_os
BEFORE UPDATE OF os_id ON public.financeiro
FOR EACH ROW
EXECUTE FUNCTION public.impedir_alteracao_vinculo_financeiro_os();
