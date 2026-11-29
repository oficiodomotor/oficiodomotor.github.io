-- Harden Asaas webhook payment binding and make late-payment recovery atomic.
-- Keep the previous 4-argument RPC during rollout so the currently deployed webhook remains functional.
-- The new webhook switches to the 6-argument, reference-validating overload.

create function public.asaas_confirmar_pagamento(
  p_evento_id text,
  p_evento_tipo text,
  p_asaas_payment_id text,
  p_valor numeric,
  p_asaas_pix_qrcode_id text,
  p_external_reference text
)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pag public.pagamentos_assinatura%rowtype;
  v_oficina public.oficinas%rowtype;
  v_hoje date := timezone('America/Sao_Paulo', now())::date;
  v_base date;
  v_inicio date;
  v_vencimento date;
  v_dia integer;
  v_ano integer;
  v_mes integer;
  v_ultimo integer;
  v_preservar boolean := false;
  v_evento uuid;
  v_evento_pagamento uuid;
begin
  if coalesce(auth.jwt()->>'role', '') <> 'service_role' then
    raise exception 'Acesso não autorizado' using errcode = '42501';
  end if;

  if p_evento_id is null or length(p_evento_id) < 5
     or p_evento_tipo is null or p_evento_tipo not in ('PAYMENT_RECEIVED', 'PAYMENT_RECEIVED_RECONCILIATION')
     or p_asaas_payment_id is null
     or p_valor is null or p_valor <= 0 then
    raise exception 'Evento ou cobrança inválidos';
  end if;

  select * into v_pag
  from public.pagamentos_assinatura
  where asaas_payment_id = p_asaas_payment_id
  for update;

  if not found then raise exception 'Cobrança não localizada'; end if;
  if v_pag.provedor <> 'asaas' then raise exception 'Provedor da cobrança inválido'; end if;
  if abs(v_pag.valor - p_valor) > 0.01 then
    raise exception 'Valor recebido diferente do valor contratado';
  end if;

  -- Defesa em profundidade: a referência validada pelo webhook também é
  -- conferida dentro da mesma transação que ativa a assinatura.
  if p_external_reference is distinct from v_pag.id::text then
    raise exception 'Referência externa não corresponde à cobrança local';
  end if;
  if v_pag.asaas_pix_qrcode_id is not null then
    if p_asaas_pix_qrcode_id is distinct from v_pag.asaas_pix_qrcode_id then
      raise exception 'Referência do QR Code não corresponde à cobrança local';
    end if;
  elsif p_asaas_pix_qrcode_id is not null then
    raise exception 'QR Code inesperado para cobrança dinâmica';
  end if;

  select pagamento_id into v_evento_pagamento
  from public.asaas_webhook_eventos
  where evento_id = p_evento_id;

  if found then
    if v_evento_pagamento is distinct from v_pag.id then
      raise exception 'Evento Asaas já utilizado por outra cobrança';
    end if;
    if v_pag.status = 'confirmado' then
      return v_pag.novo_vencimento;
    end if;
    raise exception 'Evento já registrado sem confirmação concluída';
  end if;

  if v_pag.status = 'confirmado' then
    insert into public.asaas_webhook_eventos(evento_id, pagamento_id, tipo_evento, processado_em)
    values (p_evento_id, v_pag.id, p_evento_tipo, now());
    return v_pag.novo_vencimento;
  end if;

  -- Pagamentos liquidados antes do cancelamento/expiração podem chegar tarde.
  -- A confirmação passa a ser atômica, sem reabrir o registro em uma etapa separada.
  if v_pag.status not in ('aguardando_pagamento', 'cancelado', 'expirado') then
    raise exception 'Cobrança não pode ser confirmada a partir do estado atual';
  end if;

  insert into public.asaas_webhook_eventos(evento_id, pagamento_id, tipo_evento, processado_em)
  values (p_evento_id, v_pag.id, p_evento_tipo, now())
  on conflict (evento_id) do nothing
  returning id into v_evento;

  if v_evento is null then
    select pagamento_id into v_evento_pagamento
    from public.asaas_webhook_eventos
    where evento_id = p_evento_id;
    if v_evento_pagamento is distinct from v_pag.id then
      raise exception 'Evento Asaas já utilizado por outra cobrança';
    end if;
    raise exception 'Evento já registrado; tente novamente';
  end if;

  select * into v_oficina
  from public.oficinas
  where id = v_pag.oficina_id
  for update;

  if not found then raise exception 'Oficina não encontrada'; end if;

  if v_oficina.status_assinatura = 'ativo'
     and v_oficina.vencimento_assinatura is not null
     and v_hoje <= v_oficina.vencimento_assinatura then
    v_base := v_oficina.vencimento_assinatura;
    v_preservar := true;
    v_dia := coalesce(v_oficina.dia_ciclo, extract(day from v_base)::integer);
  elsif v_oficina.status_assinatura = 'teste' and v_oficina.teste_ate >= v_hoje then
    v_base := v_oficina.teste_ate;
    v_preservar := true;
    v_dia := coalesce(v_oficina.dia_ciclo, extract(day from v_base)::integer);
  else
    v_base := v_hoje;
    v_dia := extract(day from v_hoje)::integer;
  end if;

  v_inicio := case when v_preservar then v_base + 1 else v_hoje end;
  v_ano := extract(year from v_base)::integer;
  v_mes := extract(month from v_base)::integer + 1;
  if v_mes = 13 then v_mes := 1; v_ano := v_ano + 1; end if;
  v_ultimo := extract(day from (make_date(v_ano, v_mes, 1) + interval '1 month - 1 day'))::integer;
  v_vencimento := make_date(v_ano, v_mes, least(v_dia, v_ultimo));

  update public.pagamentos_assinatura
  set status = 'confirmado',
      asaas_status = 'RECEIVED',
      confirmado_em = now(),
      periodo_inicio = v_inicio,
      vencimento_anterior = v_oficina.vencimento_assinatura,
      novo_vencimento = v_vencimento,
      dia_ciclo = v_dia,
      motivo_rejeicao = null
  where id = v_pag.id;

  update public.oficinas
  set plano = v_pag.plano,
      status_assinatura = 'ativo',
      vencimento_assinatura = v_vencimento,
      dia_ciclo = v_dia,
      cancelamento_agendado = false,
      cancelamento_solicitado_em = null
  where id = v_oficina.id;

  insert into public.eventos_cobranca(oficina_id, pagamento_id, evento, detalhes)
  values (v_oficina.id, v_pag.id, 'pagamento_asaas_confirmado',
    jsonb_build_object(
      'valor', v_pag.valor,
      'plano', v_pag.plano,
      'periodo_inicio', v_inicio,
      'vencimento', v_vencimento,
      'asaas_payment_id', p_asaas_payment_id,
      'preservou_tempo_restante', v_preservar
    ));

  insert into public.notificacoes_cobranca(oficina_id, pagamento_id, tipo, titulo, mensagem)
  values (
    v_oficina.id,
    v_pag.id,
    'pagamento_confirmado',
    'Pagamento confirmado',
    'Seu PIX foi confirmado automaticamente. Seu acesso está ativo até ' || to_char(v_vencimento, 'DD/MM/YYYY') || '.'
  );

  return v_vencimento;
end;
$$;

revoke all on function public.asaas_confirmar_pagamento(text, text, text, numeric, text, text) from public, anon, authenticated;
grant execute on function public.asaas_confirmar_pagamento(text, text, text, numeric, text, text) to service_role;
