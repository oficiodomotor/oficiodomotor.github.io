-- Funcionarios só avançam OS aprovadas até "pronto".
-- Entrega, cancelamento e correções de etapas ficam sob responsabilidade do dono.
create or replace function public.funcionario_atualizar_status_os(p_os uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_os public.ordens_servico%rowtype;
begin
  if not app_private.usuario_e_funcionario() then
    raise exception 'Acesso exclusivo de funcionário'
      using errcode = '42501';
  end if;

  if not public.assinatura_ok() then
    raise exception 'Assinatura inativa: não é possível alterar atendimentos'
      using errcode = '42501';
  end if;

  -- Trava a OS e confirma que ela pertence à oficina e ao funcionário autenticado.
  select o.*
    into v_os
    from public.ordens_servico as o
   where o.id = p_os
     and o.oficina_id = public.minha_oficina_id()
     and o.mecanico_id = (select auth.uid())
   for update;

  if not found then
    raise exception 'Atendimento não atribuído a este funcionário'
      using errcode = '42501';
  end if;

  -- Fluxo permitido ao funcionário:
  -- Aprovado -> Em andamento -> Pronto.
  -- "Entregue", cancelamento e retornos de etapa são exclusivos do dono.
  if v_os.status = 'aprovado' and p_status = 'em_andamento' then
    update public.ordens_servico
       set status = 'em_andamento',
           aprovado_em = coalesce(aprovado_em, now())
     where id = v_os.id;
    return;
  end if;

  if v_os.status = 'em_andamento' and p_status = 'pronto' then
    update public.ordens_servico
       set status = 'pronto'
     where id = v_os.id;
    return;
  end if;

  raise exception 'Etapa não permitida. O funcionário só pode iniciar uma OS aprovada ou marcar como pronta uma OS em andamento.'
    using errcode = '42501';
end;
$function$;

-- Mantém a função disponível somente para sessões autenticadas.
revoke all on function public.funcionario_atualizar_status_os(uuid, text) from public, anon;
grant execute on function public.funcionario_atualizar_status_os(uuid, text) to authenticated;
