# Ativação final — Ofício do Motor

Atualizado em 07/12/2026. Este roteiro descreve as dependências externas que ainda impedem a migração e o corte de produção. Não envie segredos pelo chat nem os versione no Git.

## Estado validado

- Código local do frontend e das duas Functions: build e testes passaram.
- Testes: frontend 56/56; API privada 99/99; Function pública 18/18.
- TypeScript/Vite build: aprovado.
- Extensão do esquema: dry-run aprovado; ainda não aplicada.
- Credenciais OAuth do Google Drive e IDs das pastas existem no .env local, usando os nomes GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, GOOGLE_DRIVE_REFRESH_TOKEN, GOOGLE_DRIVE_FILES_FOLDER_ID e GOOGLE_DRIVE_BACKUPS_FOLDER_ID.
- Não há chaves temporárias de implantação/migração nem credenciais Supabase de exportação no .env.
- A variável APPWRITE_API_KEY antiga existe, mas os escopos não estão documentados; não reutilizar sem inspecionar a chave no Console.

## 1. Chave temporária para aplicar o esquema

Crie no Appwrite Console uma API key temporária e curta, somente para esta operação. Guarde localmente no .env como APPWRITE_SCHEMA_MIGRATION_KEY.

Escopos requeridos pelo script:
- tables.read
- tables.write
- columns.read
- columns.write
- indexes.read
- indexes.write
- rows.read

O script é aditivo: cria 14 tabelas e colunas/índices adicionais em quatro tabelas existentes. Não apaga tabelas, colunas, índices ou linhas. Ainda assim, as permissões de escrita estrutural são amplas; revogue a chave imediatamente depois da aplicação e da verificação.

Importante: antes de executar --apply, a modelagem manual das 14 tabelas ainda precisa ser comparada coluna por coluna com as migrations SQL originais do Supabase. Não aplique até essa revisão terminar.

## 2. Chave temporária para implantar as Functions

Crie outra API key temporária no Appwrite Console e salve localmente como APPWRITE_BACKEND_ADMIN_KEY.

Escopos:
- functions.read
- functions.write
- executions.write

Essa chave é usada pelos scripts de implantação das Functions privada e pública. Revogue-a depois da implantação e dos testes.

A Function privada precisa dos seguintes escopos efêmeros na configuração da própria Function:
- rows.read
- rows.write
- teams.read
- teams.write
- users.read
- users.write

A Function privada deve continuar executável somente por usuários autenticados (users), nunca por any.

## 3. Team administrativa

No Appwrite Console:
1. Crie uma Team dedicada à administração do Ofício do Motor.
2. Adicione a conta Appwrite responsável e atribua papel admin ou owner.
3. Configure APPWRITE_ADMIN_TEAM_ID como variável secreta da Function privada.

A API verifica membership confirmada nessa Team usando credencial de servidor. Não confia em permissões ou flags enviadas pelo navegador.

## 4. Asaas — iniciar no Sandbox

Configurar nas duas Functions (privada e pública), como variáveis secretas:
- ASAAS_API_KEY
- ASAAS_API_URL=https://api-sandbox.asaas.com/v3
- ASAAS_WEBHOOK_TOKEN (valor aleatório forte, igual nas duas Functions e no cadastro do webhook)

No painel Asaas Sandbox, configurar o webhook para a URL/domínio atual da Function pública, caminho /asaas/webhook, autenticação pelo mesmo token e evento PAYMENT_RECEIVED. Confirmar o domínio exato no Console Appwrite antes de cadastrar.

Testar geração de QR PIX, pagamento Sandbox, webhook repetido, valor divergente e referências divergentes. Só após esses testes substituir por credenciais de produção e URL oficial https://api.asaas.com/v3.

## 5. Google Drive

As variáveis esperadas pelo backend (e presentes no .env local) são:
- GOOGLE_DRIVE_CLIENT_ID
- GOOGLE_DRIVE_CLIENT_SECRET
- GOOGLE_DRIVE_REFRESH_TOKEN
- GOOGLE_DRIVE_FILES_FOLDER_ID
- GOOGLE_DRIVE_BACKUPS_FOLDER_ID

Confirmar as mesmas variáveis secretas nas duas Functions. Não recriar credenciais já existentes. Pastas devem permanecer privadas. IDs de arquivos, OAuth tokens e URIs de upload nunca podem ser enviados ao navegador.

## 6. Exportação e migração dos dados Supabase

Ainda faltam SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no .env local. Antes de importar:
- Criar backup restaurável do banco Supabase e dos buckets os-fotos e logos.
- Obter acesso temporário de leitura/exportação com privilégio suficiente para todas as oficinas e guardar somente no .env.
- Manter Supabase intacto durante exportação, ensaio e reconciliação.

A importação deve validar contagens e IDs, preservar vínculos de oficina/cliente/moto/OS/funcionário, converter valores monetários em centavos, recriar contas Appwrite e memberships, forçar redefinição de senha e migrar fotos/logos ao Drive privado com validação de integridade. Comparar também saldos de estoque, totais financeiros, assinaturas e links públicos.

Não desative nem apague Supabase. A migração de dados reais ainda não ocorreu.

## 7. GitHub Pages

Configurar no repositório GitHub, como variáveis públicas de build:
- VITE_APPWRITE_ENDPOINT
- VITE_APPWRITE_PROJECT_ID
- VITE_APPWRITE_FUNCTION_ID
- VITE_APPWRITE_PUBLIC_FUNCTION_ID
- VITE_APPWRITE_PUBLIC_FUNCTION_URL

Preservar o workflow Pages existente; não criar workflow concorrente com Android/APK. Depois do build e dos testes das Functions, validar o site e os fluxos autenticados antes de publicar.

## 8. Estado do Git

A branch local de trabalho é appwrite-pages-integration, baseada no origin/main atual. Não foi criado commit, push ou publicação. Os relatórios JSON de auditoria e contagens são arquivos locais e não devem ser adicionados ao commit sem sanitização e revisão. .env, .env.production e .env.test nunca devem ser versionados.

## Próximos bloqueios objetivos

1. Revisar a modelagem de schema com as migrations SQL reais.
2. Criar as duas chaves temporárias Appwrite e configurar APPWRITE_ADMIN_TEAM_ID.
3. Configurar Asaas Sandbox nas duas Functions e registrar webhook.
4. Confirmar Google Drive secrets nas Functions.
5. Obter acesso de exportação Supabase e backup.
6. Aplicar esquema, implantar Functions, migrar dados, testar e só então publicar.
