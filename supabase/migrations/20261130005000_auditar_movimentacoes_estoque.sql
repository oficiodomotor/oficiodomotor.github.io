-- Trilha auditavel para todos os movimentos de estoque.
-- A quantidade deixa de ser editavel pelo UPDATE direto do cliente; ajustes passam por RPC.
CREATE TABLE public.movimentacoes_estoque (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  oficina_id uuid NOT NULL REFERENCES public.oficinas(id) ON DELETE RESTRICT,
  peca_id uuid NOT NULL REFERENCES public.pecas(id) ON DELETE RESTRICT,
  os_id uuid NULL REFERENCES public.ordens_servico(id) ON DELETE RESTRICT,
  responsavel_id uuid NULL REFERENCES public.usuarios(id) ON DELETE SET NULL,
  origem text NOT NULL CHECK (origem IN ('cadastro_inicial','ajuste_manual','os_inicio','os_finalizacao','os_item')),
  quantidade_delta integer NOT NULL CHECK (quantidade_delta <> 0),
  saldo_anterior integer NOT NULL CHECK (saldo_anterior >= 0),
  saldo_posterior integer NOT NULL CHECK (saldo_posterior >= 0),
  motivo text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT movimentacoes_estoque_saldo_consistente
    CHECK (saldo_posterior = saldo_anterior + quantidade_delta)
);

CREATE INDEX movimentacoes_estoque_peca_data_idx
  ON public.movimentacoes_estoque (oficina_id, peca_id, criado_em DESC);
CREATE INDEX movimentacoes_estoque_os_idx
  ON public.movimentacoes_estoque (os_id) WHERE os_id IS NOT NULL;

ALTER TABLE public.movimentacoes_estoque ENABLE ROW LEVEL SECURITY;
CREATE POLICY movimentacoes_estoque_dono_leitura
  ON public.movimentacoes_estoque
  FOR SELECT TO authenticated
  USING (oficina_id = public.minha_oficina_id() AND public.sou_dono());
REVOKE ALL ON TABLE public.movimentacoes_estoque FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.movimentacoes_estoque TO authenticated;

CREATE OR REPLACE FUNCTION public.registrar_movimentacao_estoque()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_origem text;
  v_motivo text;
  v_os_id uuid;
  v_anterior integer;
  v_posterior integer;
  v_delta integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_origem := 'cadastro_inicial';
    v_motivo := 'Saldo inicial no cadastro da peça';
    v_anterior := 0;
    v_posterior := NEW.quantidade_estoque;
    v_delta := NEW.quantidade_estoque;
  ELSE
    IF NEW.quantidade_estoque IS NOT DISTINCT FROM OLD.quantidade_estoque THEN
      RETURN NEW;
    END IF;
    v_origem := nullif(current_setting('app.stock_source', true), '');
    v_motivo := nullif(current_setting('app.stock_reason', true), '');
    v_os_id := nullif(current_setting('app.stock_os_id', true), '')::uuid;
    IF v_origem IS NULL OR v_origem NOT IN ('ajuste_manual','os_inicio','os_finalizacao','os_item') THEN
      RAISE EXCEPTION 'Alterações de estoque devem passar por uma operação identificada.'
        USING ERRCODE = '42501';
    END IF;
    IF v_motivo IS NULL THEN
      RAISE EXCEPTION 'O motivo da movimentação de estoque é obrigatório.'
        USING ERRCODE = '23514';
    END IF;
    v_anterior := OLD.quantidade_estoque;
    v_posterior := NEW.quantidade_estoque;
    v_delta := v_posterior - v_anterior;
  END IF;

  IF v_delta <> 0 THEN
    INSERT INTO public.movimentacoes_estoque (
      oficina_id, peca_id, os_id, responsavel_id, origem,
      quantidade_delta, saldo_anterior, saldo_posterior, motivo
    ) VALUES (
      NEW.oficina_id, NEW.id, v_os_id, auth.uid(), v_origem,
      v_delta, v_anterior, v_posterior, v_motivo
    );
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.registrar_movimentacao_estoque() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER pecas_registrar_movimentacao_estoque_trg
AFTER INSERT OR UPDATE OF quantidade_estoque ON public.pecas
FOR EACH ROW EXECUTE FUNCTION public.registrar_movimentacao_estoque();

CREATE OR REPLACE FUNCTION public.ajustar_estoque_peca(
  p_peca_id uuid,
  p_nova_quantidade integer,
  p_motivo text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_oficina_id uuid;
  v_saldo integer;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_anterior text;
BEGIN
  IF auth.uid() IS NULL
     OR NOT public.sou_dono()
     OR NOT public.assinatura_ok()
  THEN
    RAISE EXCEPTION 'Somente o dono da oficina com assinatura válida pode ajustar o estoque.'
      USING ERRCODE = '42501';
  END IF;
  IF p_nova_quantidade IS NULL OR p_nova_quantidade < 0 THEN
    RAISE EXCEPTION 'A quantidade deve ser um número inteiro igual ou maior que zero.'
      USING ERRCODE = '23514';
  END IF;
  IF length(v_motivo) < 5 OR length(v_motivo) > 500 THEN
    RAISE EXCEPTION 'Informe um motivo com pelo menos 5 e no máximo 500 caracteres.'
      USING ERRCODE = '23514';
  END IF;

  v_oficina_id := public.minha_oficina_id();
  SELECT p.quantidade_estoque INTO v_saldo
    FROM public.pecas AS p
   WHERE p.id = p_peca_id AND p.oficina_id = v_oficina_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Peça não encontrada nesta oficina.'
      USING ERRCODE = 'P0002';
  END IF;

  v_anterior := coalesce(current_setting('app.stock_source', true), '');
  PERFORM set_config('app.stock_source', 'ajuste_manual', true);
  PERFORM set_config('app.stock_reason', v_motivo, true);
  PERFORM set_config('app.stock_os_id', '', true);
  UPDATE public.pecas
     SET quantidade_estoque = p_nova_quantidade
   WHERE id = p_peca_id AND oficina_id = v_oficina_id;
  PERFORM set_config('app.stock_source', v_anterior, true);
  RETURN p_nova_quantidade;
END;
$function$;

REVOKE ALL ON FUNCTION public.ajustar_estoque_peca(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ajustar_estoque_peca(uuid, integer, text) TO authenticated;

-- A tela pode editar dados cadastrais, mas nunca sobrescrever o saldo diretamente.
REVOKE UPDATE ON TABLE public.pecas FROM authenticated;
REVOKE UPDATE (quantidade_estoque) ON TABLE public.pecas FROM authenticated;
GRANT UPDATE (nome, codigo, preco_venda, estoque_minimo, tipo_veiculo)
  ON TABLE public.pecas TO authenticated;

-- Identifica as baixas automáticas da transição para Em andamento.
CREATE OR REPLACE FUNCTION public.os_antes_atualizar()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v record;
  v_source text := coalesce(current_setting('app.stock_source', true), '');
BEGIN
  IF NEW.estoque_baixado IS DISTINCT FROM OLD.estoque_baixado THEN
    RAISE EXCEPTION 'O controle de baixa do estoque é interno.' USING ERRCODE = '42501';
  END IF;
  IF NEW.status = 'aprovado' AND NEW.aprovado_em IS NULL THEN NEW.aprovado_em := now(); END IF;
  IF NEW.status = 'entregue' AND NEW.entregue_em IS NULL THEN NEW.entregue_em := now(); END IF;

  IF NEW.status = 'em_andamento'
     AND OLD.status IS DISTINCT FROM 'em_andamento'
     AND NOT OLD.estoque_baixado THEN
    FOR v IN
      SELECT i.peca_id, sum(i.quantidade)::integer AS quantidade
        FROM public.os_itens AS i
       WHERE i.os_id = NEW.id AND i.oficina_id = NEW.oficina_id AND i.peca_id IS NOT NULL
       GROUP BY i.peca_id ORDER BY i.peca_id
    LOOP
      PERFORM set_config('app.stock_source', 'os_inicio', true);
      PERFORM set_config('app.stock_reason', 'Baixa automática ao iniciar a OS', true);
      PERFORM set_config('app.stock_os_id', NEW.id::text, true);
      UPDATE public.pecas AS p
         SET quantidade_estoque = p.quantidade_estoque - v.quantidade
       WHERE p.id = v.peca_id AND p.oficina_id = NEW.oficina_id
         AND p.quantidade_estoque >= v.quantidade;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Estoque insuficiente para iniciar esta ordem de serviço.' USING ERRCODE = '23514';
      END IF;
    END LOOP;
    PERFORM set_config('app.stock_source', v_source, true);
    PERFORM set_config('app.stock_os_id', '', true);
    NEW.estoque_baixado := true;
  END IF;
  RETURN NEW;
END;
$function$;

-- Identifica baixas quando a OS vai diretamente para Pronto ou Entregue.
CREATE OR REPLACE FUNCTION public.os_baixar_estoque_ao_finalizar()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v record;
  v_source text := coalesce(current_setting('app.stock_source', true), '');
BEGIN
  IF NEW.status IN ('pronto','entregue')
     AND OLD.status IS DISTINCT FROM NEW.status
     AND NOT NEW.estoque_baixado THEN
    FOR v IN
      SELECT i.peca_id, sum(i.quantidade)::integer AS quantidade
        FROM public.os_itens AS i
       WHERE i.os_id = NEW.id AND i.oficina_id = NEW.oficina_id AND i.peca_id IS NOT NULL
       GROUP BY i.peca_id ORDER BY i.peca_id
    LOOP
      PERFORM set_config('app.stock_source', 'os_finalizacao', true);
      PERFORM set_config('app.stock_reason', 'Baixa automática ao finalizar a OS', true);
      PERFORM set_config('app.stock_os_id', NEW.id::text, true);
      UPDATE public.pecas AS p
         SET quantidade_estoque = p.quantidade_estoque - v.quantidade
       WHERE p.id = v.peca_id AND p.oficina_id = NEW.oficina_id
         AND p.quantidade_estoque >= v.quantidade;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Estoque insuficiente para finalizar esta ordem de servico.' USING ERRCODE = '23514';
      END IF;
    END LOOP;
    PERFORM set_config('app.stock_source', v_source, true);
    PERFORM set_config('app.stock_os_id', '', true);
    NEW.estoque_baixado := true;
  END IF;
  RETURN NEW;
END;
$function$;

-- Identifica inclusões, alterações, exclusões e transferências de itens em OS baixadas.
CREATE OR REPLACE FUNCTION public.os_itens_ajustar_estoque()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_old_baixado boolean := false;
  v_new_baixado boolean := false;
  v record;
  v_source text := coalesce(current_setting('app.stock_source', true), '');
BEGIN
  IF TG_OP = 'UPDATE' THEN
    PERFORM o.id FROM public.ordens_servico AS o
     WHERE o.id IN (OLD.os_id, NEW.os_id) ORDER BY o.id FOR UPDATE;
    SELECT coalesce(o.estoque_baixado,false) INTO v_old_baixado
      FROM public.ordens_servico AS o WHERE o.id=OLD.os_id FOR UPDATE;
    SELECT coalesce(o.estoque_baixado,false) INTO v_new_baixado
      FROM public.ordens_servico AS o WHERE o.id=NEW.os_id FOR UPDATE;
  ELSIF TG_OP = 'INSERT' THEN
    PERFORM o.id FROM public.ordens_servico AS o WHERE o.id=NEW.os_id FOR UPDATE;
    SELECT coalesce(o.estoque_baixado,false) INTO v_new_baixado
      FROM public.ordens_servico AS o WHERE o.id=NEW.os_id FOR UPDATE;
  ELSE
    PERFORM o.id FROM public.ordens_servico AS o WHERE o.id=OLD.os_id FOR UPDATE;
    SELECT coalesce(o.estoque_baixado,false) INTO v_old_baixado
      FROM public.ordens_servico AS o WHERE o.id=OLD.os_id FOR UPDATE;
  END IF;

  FOR v IN
    SELECT movimento.peca_id, movimento.oficina_id, movimento.os_id,
           sum(movimento.delta)::integer AS delta
      FROM (
        SELECT OLD.peca_id, OLD.oficina_id, OLD.os_id, OLD.quantidade::bigint AS delta
         WHERE TG_OP IN ('UPDATE','DELETE') AND v_old_baixado AND OLD.peca_id IS NOT NULL
        UNION ALL
        SELECT NEW.peca_id, NEW.oficina_id, NEW.os_id, -NEW.quantidade::bigint AS delta
         WHERE TG_OP IN ('UPDATE','INSERT') AND v_new_baixado AND NEW.peca_id IS NOT NULL
      ) AS movimento
     GROUP BY movimento.peca_id,movimento.oficina_id,movimento.os_id
    HAVING sum(movimento.delta) <> 0
     ORDER BY movimento.oficina_id,movimento.peca_id,movimento.os_id
  LOOP
    PERFORM set_config('app.stock_source','os_item',true);
    PERFORM set_config('app.stock_reason','Ajuste automático por alteração de item da OS',true);
    PERFORM set_config('app.stock_os_id',v.os_id::text,true);
    UPDATE public.pecas AS p
       SET quantidade_estoque = p.quantidade_estoque + v.delta
     WHERE p.id=v.peca_id AND p.oficina_id=v.oficina_id
       AND (v.delta > 0 OR p.quantidade_estoque >= -v.delta);
    IF NOT FOUND THEN
      IF v.delta > 0 AND NOT EXISTS (
        SELECT 1 FROM public.pecas AS p WHERE p.id=v.peca_id AND p.oficina_id=v.oficina_id
      ) THEN CONTINUE; END IF;
      RAISE EXCEPTION 'Estoque insuficiente ou peça inválida para esta alteração.' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  PERFORM set_config('app.stock_source',v_source,true);
  PERFORM set_config('app.stock_os_id','',true);
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.os_antes_atualizar() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.os_baixar_estoque_ao_finalizar() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.os_itens_ajustar_estoque() FROM PUBLIC, anon, authenticated;
