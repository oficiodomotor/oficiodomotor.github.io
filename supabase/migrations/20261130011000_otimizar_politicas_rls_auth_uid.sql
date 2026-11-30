-- Avaliacao de desempenho: avalia auth.uid() uma vez por consulta
-- em vez de reavaliar a funcao para cada linha candidata.
-- A regra de autorizacao permanece identica.

alter policy "Usuarios dono ou proprio perfil"
  on public.usuarios
  using (
    oficina_id = public.minha_oficina_id()
    and (public.sou_dono() or id = (select auth.uid()))
  );

alter policy "OS leitura dono ou atribuido"
  on public.ordens_servico
  using (
    oficina_id = public.minha_oficina_id()
    and (public.sou_dono() or mecanico_id = (select auth.uid()))
  );

alter policy "Clientes dono ou vinculados a OS"
  on public.clientes
  using (
    oficina_id = public.minha_oficina_id()
    and (
      public.sou_dono()
      or exists (
        select 1
        from public.ordens_servico o
        where o.cliente_id = clientes.id
          and o.mecanico_id = (select auth.uid())
      )
    )
  );

alter policy "Veiculos dono ou vinculados a OS"
  on public.motos
  using (
    oficina_id = public.minha_oficina_id()
    and (
      public.sou_dono()
      or exists (
        select 1
        from public.ordens_servico o
        where o.moto_id = motos.id
          and o.mecanico_id = (select auth.uid())
      )
    )
  );

alter policy "Observacoes OS inserir"
  on public.os_observacoes
  with check (
    oficina_id = public.minha_oficina_id()
    and autor_id = (select auth.uid())
    and app_private.pode_ver_os(os_id)
    and public.assinatura_ok()
  );
