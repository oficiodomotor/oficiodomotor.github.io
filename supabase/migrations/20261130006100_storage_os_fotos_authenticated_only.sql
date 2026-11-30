-- OS photos belong to authenticated workshop users and assigned employees.
-- The bucket is private; anonymous users should not even match these RLS policies.
ALTER POLICY "Fotos OS altera somente dono"
  ON storage.objects TO authenticated;

ALTER POLICY "Fotos OS grava somente dono"
  ON storage.objects TO authenticated;

ALTER POLICY "Fotos OS leitura dono ou atribuido"
  ON storage.objects TO authenticated;

ALTER POLICY "Fotos OS remove somente dono"
  ON storage.objects TO authenticated;
