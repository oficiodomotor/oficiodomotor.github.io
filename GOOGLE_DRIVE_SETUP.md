# Configuração do Google Drive — Ofício do Motor

## O que já está preparado localmente

- Módulo functions/oficiomotor-api/src/google-drive.js para OAuth offline, quota, pastas privadas, upload retomável, consulta de progresso, download e exclusão.
- Rotas privadas de início de upload, blocos, retomada, leitura e remoção, com validação da oficina e da OS.
- Proxy público da foto pelo token da cotação; não cria link público no Drive e não devolve IDs nem URI de sessão do Drive.
- O navegador nunca recebe Client Secret, refresh token ou URI de sessão retomável.
- O aplicativo pede somente o escopo https://www.googleapis.com/auth/drive.file.

## Configurar o Google uma única vez

1. Abra https://console.cloud.google.com/ e crie ou selecione um projeto.
2. Ative a Google Drive API: https://console.cloud.google.com/apis/library/drive.googleapis.com
3. Configure a tela de consentimento OAuth como aplicativo externo e adicione a conta que será dona dos 400 GB como usuário de teste.
4. Adicione o escopo https://www.googleapis.com/auth/drive.file.
5. Crie credenciais OAuth do tipo Aplicativo da Web.
6. Cadastre exatamente este URI de redirecionamento autorizado:
   http://127.0.0.1:53682/oauth2callback
7. Salve Client ID e Client Secret somente no .env local do notebook:

   GOOGLE_DRIVE_CLIENT_ID=...
   GOOGLE_DRIVE_CLIENT_SECRET=...

## Autorizar a conta e criar as pastas

No PowerShell, dentro de C:\Users\iaras\oficina-moto, execute:

    node scripts\connect-google-drive.mjs

O navegador abrirá para autorizar a conta. O assistente local consulta o espaço usado/livre e cria ou localiza duas pastas novas na raiz do Drive:

- OFICIO_MOTOR_ARQUIVOS
- OFICIO_MOTOR_BACKUPS_APP

Ele não move, apaga ou altera pastas antigas e grava refresh token e IDs das pastas apenas no .env, que está ignorado pelo Git. Nenhum valor secreto é mostrado.

## Publicar o consentimento OAuth

Não deixe o projeto OAuth em modo Testing para operação contínua: refresh tokens emitidos para projetos externos nesse modo expiram após 7 dias. Depois de testar a conexão, publique o consentimento como In production e conclua as verificações que o Google solicitar. Fonte oficial: https://developers.google.com/identity/protocols/oauth2

## Aplicar o backend de fotos

Depois da autorização do Google, ainda é preciso fazer uma única ativação no Appwrite:

1. Criar uma chave temporária APPWRITE_BACKEND_ADMIN_KEY com functions.read, functions.write e executions.write.
2. Criar outra chave temporária APPWRITE_SCHEMA_MIGRATION_KEY com estes escopos exatos: tables.read, columns.read, columns.write, indexes.read, indexes.write e rows.read. O script não cria nem exclui tabelas, por isso tables.write não é necessário.
3. Salvar as duas chaves somente no .env local, sem enviá-las por chat.
4. Executar no PowerShell: .\scripts\finalize-drive-activation.ps1

Esse script cria as três colunas internas e o índice de fotos, grava as cinco variáveis do Google Drive como segredos nas duas Functions, executa os testes, publica os novos deployments e remove as duas chaves temporárias do arquivo .env quando tudo termina sem erro. Depois, exclua também essas duas chaves na tela API Keys do Appwrite Console; o script não as revoga no Console. Se alguma etapa falhar, ele interrompe e preserva as chaves locais para diagnóstico.

As cinco variáveis do Google Drive são mantidas como variáveis secretas do Appwrite Function; nunca usar prefixo VITE_ para elas. O site Netlify não é publicado pelo script.

A fila de fotos pendentes usa IndexedDB do navegador e guarda o arquivo e o token temporário de upload para permitir retomada mesmo após fechar a página. Ela é local a esse aparelho e navegador; não limpe os dados do site até os envios terminarem. Nenhum arquivo vai para o Drive antes da ativação descrita acima.
