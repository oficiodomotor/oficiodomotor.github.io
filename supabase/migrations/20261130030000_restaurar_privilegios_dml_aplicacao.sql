-- Configuracoes.tsx submits these fields when saving workshop details.
-- The other editable settings (endereco, logo_url and message templates) already
-- have column-level UPDATE grants. Only these three columns were missing.
-- RLS still requires the owner of this workshop and an active subscription.
grant update (nome, telefone, tipo_atendimento)
  on table public.oficinas to authenticated;
