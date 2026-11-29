-- Permissões mínimas para a Edge Function gerenciar perfis de funcionários.
-- O service_role só pode inserir os campos usados no cadastro e atualizar
-- usuário/flag de troca obrigatória; não recebe DELETE nem acesso amplo de escrita.

GRANT INSERT (id, oficina_id, nome, papel, usuario_login, precisa_trocar_senha)
  ON TABLE public.usuarios TO service_role;

GRANT UPDATE (usuario_login, precisa_trocar_senha)
  ON TABLE public.usuarios TO service_role;
