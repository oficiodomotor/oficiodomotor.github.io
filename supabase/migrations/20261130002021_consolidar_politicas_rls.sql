-- Remove sobreposicao de politicas permissivas em SELECT.
-- Mantem a mesma autorizacao de leitura e as mesmas condicoes de escrita.

-- CLIENTES
drop policy if exists "Clientes somente dono grava" on public.clientes;
create policy "Clientes dono insere" on public.clientes
  for insert to public
  with check (oficina_id = public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());
create policy "Clientes dono atualiza" on public.clientes
  for update to public
  using (oficina_id = public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok())
  with check (oficina_id = public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());
create policy "Clientes dono remove" on public.clientes
  for delete to public
  using (oficina_id = public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());

-- VEICULOS
drop policy if exists "Veiculos somente dono grava" on public.motos;
create policy "Veiculos dono insere" on public.motos
  for insert to public
  with check (oficina_id = public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());
create policy "Veiculos dono atualiza" on public.motos
  for update to public
  using (oficina_id = public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok())
  with check (oficina_id = public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());
create policy "Veiculos dono remove" on public.motos
  for delete to public
  using (oficina_id = public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());

-- FOTOS DE OS
drop policy if exists "Fotos OS somente dono grava" on public.os_fotos;
create policy "Fotos OS dono insere" on public.os_fotos
  for insert to public
  with check (oficina_id = public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());
create policy "Fotos OS dono atualiza" on public.os_fotos
  for update to public
  using (oficina_id = public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok())
  with check (oficina_id = public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());
create policy "Fotos OS dono remove" on public.os_fotos
  for delete to public
  using (oficina_id = public.minha_oficina_id() and public.sou_dono() and public.assinatura_ok());

-- ITENS DE OS
drop policy if exists "Itens OS somente dono grava" on public.os_itens;
create policy "Itens OS dono insere" on public.os_itens
  for insert to public
  with check (
    oficina_id = public.minha_oficina_id()
    and public.sou_dono()
    and public.assinatura_ok()
    and (tipo <> 'peca' or public.plano_completo_ok())
  );
create policy "Itens OS dono atualiza" on public.os_itens
  for update to public
  using (
    oficina_id = public.minha_oficina_id()
    and public.sou_dono()
    and public.assinatura_ok()
    and (tipo <> 'peca' or public.plano_completo_ok())
  )
  with check (
    oficina_id = public.minha_oficina_id()
    and public.sou_dono()
    and public.assinatura_ok()
    and (tipo <> 'peca' or public.plano_completo_ok())
  );
create policy "Itens OS dono remove" on public.os_itens
  for delete to public
  using (
    oficina_id = public.minha_oficina_id()
    and public.sou_dono()
    and public.assinatura_ok()
    and (tipo <> 'peca' or public.plano_completo_ok())
  );

-- OFICINAS: combina leitura do administrador e da própria oficina.
drop policy if exists "Admin consulta oficinas" on public.oficinas;
drop policy if exists "oficina: ver a própria" on public.oficinas;
create policy "Admin ou dono consulta oficina" on public.oficinas
  for select to authenticated
  using ((select public.admin_eh_admin()) or id = (select public.minha_oficina_id()));
