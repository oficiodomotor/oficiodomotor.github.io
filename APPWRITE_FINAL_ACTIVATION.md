# Status de migração e ativação — Ofício do Motor

Atualizado em 07/12/2026. Este documento substitui o antigo roteiro de pré-migração, que ficou desatualizado após a migração e publicação. Não armazene chaves, tokens, senhas ou dados pessoais neste arquivo.

## Estado de produção verificado

- Site e aplicativo Android publicados pelo GitHub Actions.
- Commit de produção verificado: `4cfcfb1c3450e5a5b819dbbbcb6d08c745c96c0b`.
- Pipeline oficial Android/APK: sucesso, incluindo testes automatizados, build web, sincronização Capacitor, APK assinado, verificação de assinatura e deploy do GitHub Pages.
- Pipeline Pages: sucesso, incluindo testes, build, preservação do APK publicado e deploy.
- Pipeline de testes/E2E: sucesso, incluindo Playwright com Chromium.
- Identificadores públicos de build Appwrite presentes no `.env.production`; nenhum segredo de servidor foi colocado no frontend.
- Supabase original permanece intacto como contingência. Não remover nem pausar antes de concluir a transição de todos os usuários.

## Appwrite — esquema e dados

Verificação direta do banco concluída sem erros:

- 26 tabelas verificadas.
- 226 colunas e 55 índices, todos disponíveis.
- Zero erros na auditoria de esquema.
- 66 registros de negócio verificados contra o backup, sem erros de relacionamento.
- 7 usuários Appwrite conferidos contra as identidades originais.
- 4 Teams de oficina e 5 memberships de perfil conferidos.
- Membership da Team administrativa confirmada.
- A tabela `configuracao_pix` não existia no Supabase original; a tabela Appwrite existe vazia e pronta para uso.
- O registro da tabela `admin_users` foi representado pela Team/membership administrativa no Appwrite, não importado como registro de negócio. Por isso o manifesto original soma 67 linhas, enquanto a reconciliação de registros de negócio soma 66.

## Storage — reconciliação concluída

- Bucket `os-fotos`: 2 objetos de origem; ambos preservados no Google Drive privado.
- Foto real: upload validado por tamanho e SHA-256, vinculada à linha de foto no banco.
- Placeholder vazio: criado no Drive como arquivo de zero bytes e verificado.
- Bucket `logos`: existe, sem objetos.
- Objetos pendentes ou ignorados: zero.
- Todas as linhas de foto: vinculadas ao arquivo correspondente.

## Functions e autorização

Function privada `oficiomotor-api`:

- Implantação ativa: `6b1737b4b95110693112`.
- `live=true`; rota `/health` retorna HTTP 200.
- Execução permitida somente a usuários autenticados.
- Chamadas sem JWT a sessão, clientes, financeiro e rotas administrativas são recusadas com HTTP 401.
- Teste real de autenticação com conta temporária passou: sessão HTTP 200; usuário comum não é administrador; consulta administrativa recebe 403; acesso a dados sem onboarding recebe 409.
- A conta temporária do teste foi excluída automaticamente.
- O script de deploy foi corrigido no commit `4d3d24d8fa98dc0ba9207cb6910b687191c3a185`: uma implantação `ready` agora precisa ser ativada e confirmada como deployment ativo e `live=true` antes dos testes de fumaça; as rotas administrativas também são testadas.

Function pública e webhook:

- Function pública de orçamentos: `6b1606ad001a04e06e14`.
- URL pública configurada: `https://oficiomotor-health.nyc.appwrite.run`.
- 19 testes da Function pública aprovados.
- Webhook Asaas de produção habilitado para `PAYMENT_RECEIVED`, com autenticação por token.
- Conta Asaas aprovada; chave de produção autenticada; índices de idempotência verificados.
- Um pagamento PIX já existente foi reconciliado com o registro Appwrite, incluindo valor e identificadores. Nenhum pagamento de teste foi criado nem cobrança nova disparada durante a validação.

## Recuperação de contas — única pendência externa

- As 7 contas migradas receberam e-mail de recuperação, com registro de envio e sem falhas.
- Na última verificação, 6 contas estavam com e-mail verificado e 1 permanecia pendente.
- As senhas originais não foram migradas nem armazenadas; as contas usam recuperação de senha.
- O fluxo de login e autorização foi testado em produção com conta temporária descartável. Isso valida o mecanismo, mas não substitui a confirmação pelo titular da única conta ainda pendente.
- **Pendente:** o titular da conta ainda não verificada precisa abrir o e-mail de recuperação, definir sua senha e concluir a verificação. Não é seguro marcar essa identidade como verificada por intervenção administrativa.

## Links de implantação e CI

- Produção Android e site: https://github.com/oficiodomotor/oficiodomotor.github.io/actions/runs/47942909042
- Testes automatizados e E2E: https://github.com/oficiodomotor/oficiodomotor.github.io/actions/runs/47942909034
- Segundo fluxo Pages: https://github.com/oficiodomotor/oficiodomotor.github.io/actions/runs/47942909111

## Encerramento operacional

A migração técnica, a publicação, a reconciliação do Storage, o esquema, os dados e os testes de autenticação/autorização estão concluídos e verificados. O Supabase permanece como rollback até o titular da última conta pendente finalizar a recuperação e um login real dessa conta ser confirmado. Não desative a contingência antes desse último passo.
