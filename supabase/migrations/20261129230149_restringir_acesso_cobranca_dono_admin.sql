-- Restringe dados de assinatura/cobrança ao dono da oficina e administradores.
-- Não altera valores, cobranças, vencimentos ou dados financeiros.
drop policy if exists "Pagamentos visiveis pela oficina ou admin" on public.pagamentos_assinatura;
create policy "Pagamentos dono ou admin"
  on public.pagamentos_assinatura
  for select to authenticated
  using (
    (oficina_id = (select public.minha_oficina_id()) and (select public.sou_dono()))
    or (select public.admin_eh_admin())
  );

drop policy if exists "Eventos cobrança visiveis pela oficina ou admin" on public.eventos_cobranca;
create policy "Eventos cobranca dono ou admin"
  on public.eventos_cobranca
  for select to authenticated
  using (
    (oficina_id = (select public.minha_oficina_id()) and (select public.sou_dono()))
    or (select public.admin_eh_admin())
  );

drop policy if exists "Notificacoes cobrança leitura propria oficina" on public.notificacoes_cobranca;
create policy "Notificacoes cobranca dono ou admin leitura"
  on public.notificacoes_cobranca
  for select to authenticated
  using (
    (oficina_id = (select public.minha_oficina_id()) and (select public.sou_dono()))
    or (select public.admin_eh_admin())
  );

drop policy if exists "Notificacoes cobrança marcar lida" on public.notificacoes_cobranca;
create policy "Notificacoes cobranca dono ou admin atualizar"
  on public.notificacoes_cobranca
  for update to authenticated
  using (
    (oficina_id = (select public.minha_oficina_id()) and (select public.sou_dono()))
    or (select public.admin_eh_admin())
  )
  with check (
    (oficina_id = (select public.minha_oficina_id()) and (select public.sou_dono()))
    or (select public.admin_eh_admin())
  );

drop policy if exists "Comprovantes visiveis pela oficina ou admin" on public.comprovantes_assinatura;
create policy "Comprovantes dono ou admin"
  on public.comprovantes_assinatura
  for select to authenticated
  using (
    (oficina_id = (select public.minha_oficina_id()) and (select public.sou_dono()))
    or (select public.admin_eh_admin())
  );

-- Bucket legado de comprovantes Pix: somente dono da oficina e administração podem ler arquivos.
drop policy if exists "Comprovantes Pix leitura propria oficina ou admin" on storage.objects;
drop policy if exists "Comprovantes Pix leitura dono ou admin" on storage.objects;
create policy "Comprovantes Pix leitura dono ou admin"
  on storage.objects
  for select to authenticated
  using (
    bucket_id = 'comprovantes-pix'
    and (
      (
        (storage.foldername(name))[1] = (select public.minha_oficina_id())::text
        and (select public.sou_dono())
      )
      or (select public.admin_eh_admin())
    )
  );

notify pgrst, 'reload schema';
