# Migração para Appwrite + Google Drive

Atualizado em 06/12/2026. Este arquivo registra o estado da migração sem alterar o backend Supabase nem o site já publicado.

## Objetivo e regras

- Migrar gradualmente o Ofício do Motor de Supabase para Appwrite Cloud Free e Google Drive, mantendo o orçamento total pretendido em até R$ 50/mês.
- Não migrar dados reais nem desligar o Supabase enquanto a nova versão não estiver auditada e testada.
- Não alterar o site Netlify de produção durante esta fase.
- Fotos e arquivos grandes das ordens de serviço ficam no Google Drive; Appwrite guarda metadados e permissões.
- O cliente apenas consulta o orçamento, as fotos e aprova/recusa. O cliente não envia fotos.
- Nunca expor chaves, tokens OAuth, links privados do Drive ou IDs sensíveis no frontend.
- O backend valida o token público da cotação e entrega as fotos sem exigir login do Google pelo cliente.
- Uploads do mecânico devem tolerar rede instável, tentativas repetidas e retomada, sem duplicar ou perder arquivos.
- Backups do banco e dos arquivos devem ser planejados separadamente. Sincronização em tempo real não é backup.

## Appwrite atual

- Projeto: `OficioMotor`
- Project ID: `6b15f1490026afaa0c2c`
- Região: `nyc`
- Endpoint: `https://nyc.cloud.appwrite.io/v1`
- Database ID: `6b15f77b001bcdeef805`
- Health table ID: `6b15f7d10010177bc5f2`
- Function: `OficioMotor Health`
- Function ID: `6b1606ad001a04e06e14`
- Deployment ativo: `6b1606b1d17a051b1f19`

A base foi criada com 12 tabelas: `oficinas`, `usuarios`, `clientes`, `motos`, `ordens_servico`, `os_itens`, `os_fotos`, `servicos_catalogo`, `pecas`, `lembretes`, `financeiro` e `testes_usados`. RLS está habilitado; permissões gerais não foram abertas. Ainda falta auditar tipos de coluna, relacionamentos e índices. Várias colunas foram inicialmente criadas como texto, por isso datas, números, decimais e booleanos precisam de revisão antes de produção.

## Função de saúde

- Runtime Node.js 22; entrypoint `index.js`; deployment `ready`.
- Função habilitada, mas sem permissões de execução do cliente (`execute=[]`).
- Escopo da chave efêmera da função: somente `rows.read`.
- Variáveis customizadas presentes: `BACKEND_DATABASE_ID` e `BACKEND_HEALTH_TABLE_ID`.
- Método GET; consulta até uma linha; nenhum conteúdo da linha é devolvido ou registrado nos logs.
- A URL de domínio da função responde 403 sem autenticação. Isso é esperado para a função privada e não deve ser corrigido ativando acesso público.

### Teste pendente

No Console do Appwrite: Functions → OficioMotor Health → Overview → Execute. Executar GET, caminho `/`, corpo `{}`, modo assíncrono desligado. Esperado: HTTP 200 e `ok: true`.

Também é possível executar pela REST API, mas a chave administrativa usada nesse caminho precisa de escopo de execução (`executions.write` / `execution.write`, conforme a API). A chave temporária atual não tem esse escopo. Não ampliar permissões da chave permanente só para fazer esse teste. Não habilitar execução pública.

## Chaves e higiene

- `.env` existe localmente e está ignorado pelo Git; não copiar seu conteúdo para conversas, commits ou logs.
- A chave permanente `APPWRITE_API_KEY` foi criada com permissões limitadas para uso backend; não a usar no frontend.
- `APPWRITE_FUNCTIONS_ADMIN_KEY` é uma chave temporária local para administração da função. Ela não deve permanecer em uso após concluir as tarefas administrativas.
- Há chaves temporárias antigas com prefixo `TEMP-OficioMotor-Scopes` no Console. Confirmar e remover todas as chaves temporárias quando o teste de saúde estiver encerrado; conservar somente a chave permanente necessária.
- Não adicionar `keys.write` à chave de produção: esse escopo permite criar outras chaves com permissões amplas.

## Código e validações locais

- Código da função: `functions/oficiomotor-health/index.js`.
- Dependência isolada da função: `node-appwrite` 32.6.0.
- `node --check functions/oficiomotor-health/index.js`: aprovado.
- `npm run build` na raiz: aprovado. Existe somente o aviso Vite sobre bundle principal acima de 500 KB.
- `git diff --check`: aprovado.
- `.env` está ignorado e não está versionado.
- A aplicação frontend ainda usa Supabase e a dependência `@supabase/supabase-js`; não houve migração do frontend nem de dados.
- Estado local observado: diretório `functions/` ainda não versionado.
- O remote Git configurado localmente difere da URL de repositório registrada em `PROJETO.md`. Não fazer push até confirmar o repositório correto.

## Próximas etapas, em ordem

1. Concluir o teste interno da função de saúde e remover as chaves temporárias no Console.
2. Criar uma chave administrativa temporária, com validade curta e escopos somente de leitura, para auditar tabelas, colunas, índices e permissões. Não usar a chave permanente para essa auditoria.
3. Corrigir o esquema Appwrite com migrações aditivas e revisadas; criar índices únicos e relacionamentos necessários. Não apagar nem recriar as 12 tabelas sem uma análise de dados.
4. Implementar autenticação e autorização no backend Appwrite, com isolamento por oficina e distinção entre dono, mecânico e cliente público.
5. Reimplementar as regras de negócio que hoje existem no Supabase: OS, aprovação pública de orçamento, estoque, financeiro, lembretes e assinatura.
6. Integrar Google Drive por backend, com pastas separadas `OFICIO_MOTOR_ARQUIVOS` e `OFICIO_MOTOR_BACKUPS_APP`. Manter os arquivos privados.
7. Implementar upload resiliente e entrega segura das fotos na página pública de orçamento.
8. Implementar backups automáticos do banco e dos arquivos, verificar restauração e registrar espaço livre do Drive antes de definir retenção.
9. Criar testes automatizados e teste ponta a ponta em ambiente de homologação.
10. Só então planejar a migração dos dados reais e a troca de produção. Manter o Supabase e o Netlify atuais funcionando até aprovação explícita dos testes.

## Não feito ainda

- Nenhum dado real foi migrado.
- O Supabase de produção não foi alterado.
- O site Netlify publicado não foi alterado.
- Google Drive ainda não foi integrado.
- A função de saúde não foi confirmada com execução HTTP 200.
- A auditoria detalhada das 12 tabelas aguarda permissão de leitura de estrutura (por exemplo, `tables.read` e `columns.read`).

## Regras do esquema a preservar (derivadas das migrações SQL 0001–0012)

Esta é a lista de validação para comparar com as tabelas Appwrite antes de qualquer correção estrutural:

- **oficinas**: nome obrigatório; telefone normalizado em dígitos; plano em `basico|completo`; status em `teste|ativo|bloqueado`; `teste_ate` como data; código de convite único; mensagens com limite de 1.000 caracteres.
- **usuarios**: ID corresponde ao usuário autenticado; oficina obrigatória; papel em `dono|mecanico`; índice por oficina.
- **clientes**: nome obrigatório; telefone normalizado; índice por oficina e nome.
- **motos**: oficina e cliente obrigatórios; placa normalizada em maiúsculas sem separadores; ano e km como inteiros; unicidade de placa dentro da oficina; índices por oficina e cliente.
- **servicos_catalogo**: nome obrigatório; valor não negativo; índice por oficina e nome.
- **pecas**: nome obrigatório; preço não negativo; quantidades e estoque mínimo inteiros; código vazio normalizado para nulo; código único por oficina quando preenchido.
- **ordens_servico**: número sequencial único por oficina; cliente e moto obrigatórios; mecânico opcional; status limitado ao fluxo de OS; valor total não negativo; token público único e imprevisível; datas de aprovação/entrega; baixa de estoque executada no máximo uma vez.
- **os_itens**: OS obrigatória; tipo em `servico|peca`; quantidade inteira maior que zero; valor unitário não negativo; recalcular o total da OS quando itens mudarem.
- **os_fotos**: vínculo com OS/oficina e legenda; substituir caminho de Storage por metadados de Drive (ID privado, MIME, tamanho, checksum, estado do upload e legenda). Não guardar link público do Drive.
- **lembretes**: moto obrigatória; tipo em `oleo|revisao|pneu|outro`; data ou km obrigatório; km não negativo; enviado booleano.
- **financeiro**: tipo em `entrada|saida`; descrição obrigatória; valor não negativo; data; pago booleano; uma única entrada automática por OS entregue; apenas dono acessa.
- **testes_usados**: chave canônica única para e-mail ou telefone; somente backend pode ler/escrever; registros não são apagados com usuário/oficina.

### Lógica que não pode depender de triggers do banco

Reimplementar no backend Appwrite com transações/idempotência: criação de oficina e usuário dono; ingresso por código de convite; renovação do convite pelo dono; normalização de telefone/placa/código de peça; número sequencial por oficina sem colisões; recálculo de total da OS; baixa de estoque uma única vez; aprovação/recusa pública uma única vez; geração de entrada financeira ao entregar OS; bloqueio de gravações por assinatura; prevenção de teste grátis repetido por e-mail canônico/telefone.

**Atenção:** Appwrite não deve receber uma cópia ingênua das policies RLS como texto. O isolamento por oficina e os papéis dono/mecânico/cliente precisam ser aplicados e testados nas Functions e nas permissões das tabelas/linhas.


## Atualização de continuidade — 06/12/2026

- Verificado remotamente com a chave temporária (sem expor seu valor): GET da Function retornou 200; enabled=true; execute vazio; scopes=rows.read; deployment ativo 6b1606b1d17a051b1f19.
- O domínio sem autenticação retornou HTTP 403, preservando a função privada.
- Tentativa de listar tabelas pelo endpoint TablesDB com a chave temporária retornou HTTP 401; essa chave não tem leitura de metadados. A auditoria real das colunas/índices não foi iniciada.
- Build da aplicação, TypeScript e git diff --check executados com código de saída 0. Aviso Vite: bundle JS principal com 562 KB (acima do limite de alerta de 500 KB).
- .env segue ignorado pelo Git; ambas as variáveis de chave esperadas estão presentes localmente. Nenhuma chave foi exibida.
- Criado APPWRITE_SCHEMA_PLAN.md com o modelo-alvo, tipos seguros, índices e regras de negócio para revisão antes de aplicar.
- Pendente: teste interno HTTP 200 da Function pelo Console; remover chaves temporárias somente após concluir esse teste. Não alterar produção.
- Próxima ação assim que o teste e a chave temporária de leitura estiverem disponíveis: mapear IDs e auditar as 12 tabelas, colunas, índices e permissões; só então preparar migração aditiva.


### Ferramentas locais preparadas — 06/12/2026

- scripts/test-appwrite-health.mjs: executa GET / na Function de saúde de forma síncrona e informa o status HTTP, sem mostrar a chave.
- scripts/audit-appwrite-schema.mjs: lista apenas metadados de tabelas, colunas e índices; não lê linhas de clientes nem modifica o banco.
- Os dois scripts passaram em node --check.
- Com a chave temporária atual, os scripts retornaram general_unauthorized_scope: executions.write para iniciar o teste e tables.read / columns.read / indexes.read para auditar metadados.
- Para destravar as duas tarefas com uma única chave temporária de curta validade, criar uma chave chamada TEMP-OficioMotor-Auditoria com somente: executions.write, tables.read, columns.read e indexes.read. Guardar localmente no .env como APPWRITE_SCHEMA_AUDIT_KEY. **Não enviar a chave pelo chat.**
- Depois de inserir essa variável localmente, posso executar os dois scripts remotamente, concluir a auditoria e orientar a remoção das chaves temporárias. Não dar keys.write, project:all, tables.write, columns.write ou indexes.write nesta fase.


- Segurança do repositório: origin atualmente aponta para oficiodomotor/oficiodomotor.github.io, enquanto a documentação antiga cita cluanpower19/oficina-motos. Não fazer push nem configurar deploy automático até confirmar qual repositório é o correto.


## Resultado da execução automática — 07/12/2026

- A chave temporária APPWRITE_SCHEMA_AUDIT_KEY foi usada localmente; seu valor não foi exibido.
- O script scripts/test-appwrite-health.mjs executou com sucesso: execução criada, HTTP 200, HEALTH_OK=true, TablesDB reachable, tableRead=ok e sampleCount=0 na tabela de saúde.
- O script scripts/audit-appwrite-schema.mjs concluiu com 0 erros e criou APPWRITE_SCHEMA_AUDIT.json. Foram listadas 12 tabelas, 93 colunas, Row Security true em todas, permissões gerais vazias e 0 índices.
- Criado APPWRITE_SCHEMA_DIFF.md com inventário fiel do esquema atual. APPWRITE_SCHEMA_PLAN.md recebeu complemento para preservar nomes reais: os_fotos.tamanho_bytes/checksum e testes_usados.identificador_hash, bem como campos team_id/owner_user_id/membership_id.
- Nenhuma linha de negócio foi consultada, criada, alterada ou apagada. Nenhum índice, coluna, permissão ou configuração de produção foi alterado.
- Os arquivos novos continuam locais e sem commit/push, pois origin aponta para oficiodomotor/oficiodomotor.github.io, diferente do repositório documentado anteriormente.
- Próxima etapa: plano de migração aditiva baseado nas colunas reais, seguido de backup e verificações de duplicidade antes de criar índices. A autorização de leitura atual não inclui rows.read para inspeção agregada de dados; não usar a chave permanente de produção para contornar isso.


## Planejamento tipado e verificação de dados — 07/12/2026

- Auditoria agregada de linhas executada com sucesso: 0 registros nas 12 tabelas. Nenhum conteúdo de linha foi impresso, exportado ou exibido.
- Criado APPWRITE_TYPED_SCHEMA.json com esquema pretendido, incluindo enums, inteiros, BigInt para valores em centavos, booleanos, datetimes, strings com limites e índices de consulta/unicidade.
- Criado scripts/migrate-appwrite-schema.mjs. O script exige modo explícito --apply, verifica novamente que todas as tabelas estão vazias, confere IDs das tabelas, espera colunas/índices ficarem disponíveis e salva relatório final. Sem --apply, apenas simula.
- Simulação executada com sucesso: 86 colunas precisariam ser recriadas com tipo/validação corretos, 6 colunas novas e 24 índices planejados. Nenhuma alteração remota foi aplicada.
- Os 5 novos campos planejados são valor_total_centavos, valor_unitario_centavos, valor_padrao_centavos, preco_venda_centavos e valor_centavos; proximo_numero_os completa os 6 campos novos.
- Verificação node --check aprovada nos quatro scripts locais.
- Próximo passo: criar chave temporária de migração com tables.read, columns.read, columns.write, indexes.read, indexes.write e rows.read. Salvar somente localmente como APPWRITE_SCHEMA_MIGRATION_KEY no .env. Não incluir rows.write, tables.write, functions.write, keys.write ou permissões de execução.
- A migração do esquema ainda não foi aplicada; nenhuma coluna/índice foi alterado.


- Criado APPWRITE_BACKEND_MAP.md com o inventário de 11 tabelas usadas no frontend, 5 RPCs e 2 buckets antigos, além do contrato de endpoints, regras transacionais e abordagem de Teams/Drive. É um plano de implementação; nenhuma função de negócio foi publicada ainda.


- Criado scripts/validate-appwrite-plan.mjs e executado com sucesso: 12 tabelas, 99 colunas-alvo (93 atuais + 6 novas), 24 índices; todos os tipos, enums e referências de índice passaram na validação local.


## Migração estrutural concluída — 07/12/2026

- Schema tipado aplicado com sucesso nas 12 tabelas.
- Colunas: 77 recriadas, 5 novas criadas, 17 mantidas.
- Índices: 23 criados durante a aplicação + 1 criado no teste isolado = 24.
- Validação final: 12 tabelas, 99 colunas, 24 índices, todos os recursos em estado available.
- Row Security continua ligado nas 12 tabelas; permissões gerais continuam vazias.
- Contagem final: 0 linhas em todas as 12 tabelas. Nenhum dado de negócio foi criado ou migrado.
- Function de saúde executada novamente: HTTP 200, ok=true, TablesDB reachable, tableRead=ok.
- Build final do frontend: código de saída 0; permanece o aviso de bundle JavaScript de 562 KB.
- Arquivos de evidência: APPWRITE_SCHEMA_AUDIT.json, APPWRITE_ROW_COUNTS.json, APPWRITE_SCHEMA_MIGRATION_RESULT.json, APPWRITE_SCHEMA_MIGRATION_DRY_RUN.json e cópias pré-migração.
- Script de verificação scripts/verify-appwrite-schema.mjs passou: compara cada coluna, tipo, regra required, enum, índices, status e permissões.
- A migração não mudou frontend, Supabase ou Netlify. O Supabase continua sendo a produção antiga.
- Próxima etapa: backend Functions de identidade e isolamento por oficina (Appwrite Teams), com JWT obrigatório; depois CRUD transacional, cotação pública, Google Drive privado e backups.


## Backend Appwrite — primeira versão local pronta (07/12/2026)

- Criado functions/oficiomotor-api com runtime Node.js 22 e node-appwrite 32.6.0. Dependência instalada; package-lock.json gerado.
- Rotas locais implementadas: GET /health; GET /session; POST /onboarding/workshop; POST /workshop/join; POST /workshop/invite/rotate.
- O backend exige JWT Appwrite nas rotas protegidas, valida o perfil e a associação à Team, verifica papel dono/mecânico, status de assinatura, e mantém CORS limitado a localhost e ao domínio Netlify existente.
- Onboarding cria Team (criador é owner), oficina, usuário dono e hashes canônicos de e-mail/telefone numa transação TablesDB. Bloqueia e-mail descartável e segundo teste grátis.
- Entrada por convite cria membership mecanicamente no servidor após validar convite e oficina; renovação do convite é exclusiva ao dono.
- Nenhuma rota de CRUD de negócio, orçamento público ou Google Drive está implementada ainda; não conectar o frontend nem substituir Supabase neste momento.
- Testes locais da Function: 18 passaram, 0 falharam; node --check passou para index.js e src/domain.js.
- Pacote tar.gz de implantação preparado em %TEMP%\\oficiomotor-api.tar.gz (8.539 bytes), conferido. Script scripts/deploy-appwrite-api.mjs passou no preflight, mas ainda não publicou nada.
- Configuração de implantação planejada: Function ID oficiomotor-api; execute=["users"]; scopes rows.read, rows.write, teams.write; runtime node-22; entrypoint index.js; commands npm install.
- A chave necessária APPWRITE_BACKEND_ADMIN_KEY ainda não existe no .env. Para criar/publicar/testar, criar chave temporária TEMP-OficioMotor-Backend-Deploy com validade curta e somente:
  functions.read
  functions.write
  executions.write
  rows.read
  rows.write
  teams.write
- A chave nunca deve ser colada no chat; salvar no .env do notebook como APPWRITE_BACKEND_ADMIN_KEY. Não conceder keys.write, tables.write, columns.write, indexes.write, users.write, project:* ou outras permissões amplas.
- Script de implantação verifica configuração existente sem sobrescrever settings diferentes, cria a Function apenas se ainda não existir, envia pacote, espera estado active/ready e executa /health (esperado 200) e /session sem JWT (esperado 401).


### Endurecimento final do schema e pacote de implantação — 07/12/2026

- oficinas.team_id e usuarios.membership_id foram marcados como required=true, pois as rotas autenticadas só aceitam usuários ligados a uma Team e membership válida.
- Índice oficinas_owner_user foi convertido de simples para unique. As duas colunas foram recriadas e os índices dependentes foram restaurados.
- Verificação final posterior: 12 tabelas, 99 colunas, 24 índices; tudo available; Row Security ligado em todas; permissões gerais vazias.
- Contagens agregadas: zero linhas em todas as 12 tabelas.
- Health function testada outra vez: HTTP 200.
- Backend atualizado e testado outra vez: 18 testes passaram, 0 falharam; package de implantação atualizado com 8.539 bytes; preflight OK.
- A Function oficiomotor-api ainda não foi criada/publicada no projeto por falta de APPWRITE_BACKEND_ADMIN_KEY no .env.


## API privada e cotações públicas conectadas — 07/12/2026

- O limite do plano gratuito bloqueou a criação de uma terceira Function. Para preservar a separação de acesso, a Function de diagnóstico existente (ID 6b1606ad001a04e06e14) foi reaproveitada como OficioMotor Public Quote; não foi criado novo recurso.
- Function privada principal: ID oficiomotor-api; execute=["users"]; scopes rows.read, rows.write, teams.write; deployment ativo 6b16725f68a8573516af.
- Function pública de cotações: ID 6b1606ad001a04e06e14; execute=["any"]; scopes rows.read, rows.write; deployment ativo 6b16722c5cd8a42c9feb.
- A Function pública expõe somente /health e /quote/{token} GET/POST respond. Não possui onboarding, CRUD, equipe, estoque, financeiro, nem upload. O código é separado e não compartilha rotas administrativas.
- Teste real anônimo com SDK sem chave e sem login: API principal retornou 401; Function pública retornou 200 em /health e 404 em token inválido.
- Teste anônimo de cotações: token desconhecido 404; rota administrativa /onboarding/workshop na Function pública 404.
- Plataformas Web encontradas no Appwrite: localhost e oficina-moto-gestao.netlify.app. CORS da Function pública inclui essas origens.
- O frontend src/lib/appwrite.ts agora usa invokeApi para a API privada e invokePublicApi para cotação pública. RPCs orcamento_publico e responder_orcamento foram direcionadas à Function pública. VITE_APPWRITE_PUBLIC_FUNCTION_ID foi adicionado ao .env local.
- .env.example atualizado para conter endpoint, project ID, Function privada e Function pública (sem chaves secretas).
- Testes finais: 34/34 API privada; 11/11 Function pública. Build React/TypeScript: exit 0; bundle JS 479.84 KB.
- Verificações de implantação da Function privada: /health HTTP 200; /session, /clients e /finance sem JWT HTTP 401. Configuração execute=["users"] confirmada por leitura da API.
- Verificações de implantação da Function pública: HTTP 200 em /health anônimo; 404 em token inválido, token desconhecido e rota administrativa.
- O site Netlify não foi publicado nem alterado. Nenhum dado foi migrado ou criado; as 12 tabelas continuam vazias.
- Ainda não integrado: Google Drive, uploads de fotos, proxy de fotos para cotações e backups automáticos. Até essa integração, upload/remoção de foto retorna 503 explicitamente; nenhum cliente consegue enviar fotos e nenhum link do Drive é exposto.

## Finalização do backend de fotos — 07/12/2026

O módulo local de fotos agora oferece:
- início de sessão de upload retomável (até 20 MB, JPEG/PNG/WebP);
- blocos de 1 MiB e consulta do ponto de retomada no Google Drive;
- token de upload aleatório de uso temporário; somente o hash fica na tabela;
- validação da OS e oficina em cada operação; uma oficina não pode acessar fotos de outra;
- conclusão da foto sem retornar ID do Drive ou URI de sessão ao navegador;
- proxy público da imagem que exige o token da cotação e verifica se a foto pertence àquela mesma OS;
- sem compartilhamento público de arquivos do Drive.

O plano APPWRITE_TYPED_SCHEMA.json agora inclui três colunas adicionais em os_fotos: drive_upload_session_uri, upload_token_hash e upload_bytes_recebidos. A validação do plano local passou com 12 tabelas, 102 colunas e 25 índices. Essas três colunas e o índice composto ainda não foram criados no Appwrite. As chaves temporárias de migração foram removidas; a próxima chave de esquema deve incluir columns.write e indexes.write, além dos escopos de leitura, conforme GOOGLE_DRIVE_SETUP.md. O campo drive_upload_session_uri precisa ficar acessível somente ao backend.

A validação mais recente passou em 55 testes da API principal, 11 testes da Function pública e npm run build (486,22 KB JS; gzip 137,06 KB). A Function pública implantada responde GET /health com HTTP 200; token inválido responde 404; /onboarding/workshop nela responde 404.

Importante: o código mais recente de upload e proxy de fotos está no notebook, mas ainda não foi implantado no Appwrite. A implantação ativa continua a versão anterior, com cotações sem imagens e operações de foto recusadas. O login, as rotas de oficina e as cotações públicas básicas permanecem separados e testados.

O Google Drive ainda não foi autorizado: não há Client ID, Client Secret, refresh token nem IDs de pastas no .env. Nenhuma pasta foi criada no Drive e nenhum arquivo foi enviado. A tela de OS agora tem fila local persistente no IndexedDB, compressão, progresso, retomada e cancelamento de fotos. Como o Google Drive ainda não foi autorizado e os novos endpoints ainda não foram implantados, o servidor ativo não aceita os uploads; os arquivos selecionados ficam guardados apenas no navegador até a ativação ou até serem cancelados.

Para concluir sem reconstruir os passos manualmente:
1. Siga GOOGLE_DRIVE_SETUP.md para criar o OAuth Web Client, ativar a Drive API e executar node scripts\connect-google-drive.mjs no notebook.
2. No Appwrite Console, crie uma chave temporária APPWRITE_BACKEND_ADMIN_KEY com functions.read, functions.write e executions.write, e outra APPWRITE_SCHEMA_MIGRATION_KEY com tables.read, columns.read, columns.write, indexes.read, indexes.write e rows.read. Não é necessário conceder tables.write. Salve os valores somente no .env local. Não envie os valores pelo chat.
3. Execute no PowerShell, dentro da pasta do projeto: .\scripts\finalize-drive-activation.ps1.

O script final aplica apenas as colunas e o índice novos do esquema (com as tabelas verificadas vazias), grava os segredos nas duas Functions, testa, implanta as versões atualizadas e remove as duas chaves temporárias do arquivo .env quando tudo termina sem erro. Depois, exclua também essas duas chaves na tela API Keys do Appwrite Console; o script não as revoga no Console. Se houver erro, ele interrompe e preserva as chaves para permitir diagnóstico e nova tentativa. O site Netlify não é publicado pelo script.

## Fila local de fotos e retomada no navegador — 07/12/2026

- A página de detalhe da OS agora permite selecionar várias fotos, comprime cada imagem para JPEG e mantém os arquivos na fila IndexedDB do próprio navegador.
- Cada foto é enviada em blocos de 1 MiB; após falha de rede, a retomada consulta a sessão no Drive e continua a partir do byte confirmado pelo servidor.
- O token temporário é guardado somente na fila local do navegador; no Appwrite fica apenas o hash. O backend invalida sessões não concluídas após 24 horas e aceita repetição idempotente de um upload já concluído.
- O cliente público apenas visualiza fotos prontas via proxy do token da cotação. Não recebe links, IDs de arquivo ou URI de sessão do Drive.
- A fila é local a este aparelho e a este navegador. Não limpar os dados do site/navegador até os envios pendentes terminarem. Nenhum arquivo vai para a nuvem enquanto a ativação do Drive não for concluída.
- Validação após a interface: 55 testes da API, 11 testes da Function pública e build TypeScript/Vite aprovado; JS 486,32 KB (gzip 137,09 KB).
- A implantação ativa ainda não foi atualizada com estes endpoints: a função principal e a função pública publicadas continuam nas versões anteriores. Use GOOGLE_DRIVE_SETUP.md e finalize-drive-activation.ps1 antes de esperar uploads remotos.

## Auditoria de integração com o main atual - 07/12/2026

A integração foi retomada sobre o commit `cef4046` do `origin/main`, na branch local `appwrite-pages-integration`. Nenhum commit ou push foi realizado.

### Resultado da comparação funcional
- O frontend atual do `main` ainda usa `@supabase/supabase-js` diretamente em autenticação, RPCs, consultas de dados e Storage. Isso inclui `src/hooks/useAuth.tsx`, `src/lib/supabase.ts`, `src/App.tsx` e várias páginas/componentes.
- O inventário do frontend atual encontrou 22 identificadores de tabelas e 5 RPCs. A camada de compatibilidade Appwrite recuperada da migração anterior cobre apenas 11 tabelas e 3 RPCs (`renovar_convite`, `orcamento_publico`, `responder_orcamento`). As tabelas e RPCs adicionais da versão atual não podem ser substituídas por respostas vazias ou erros genéricos.
- O contrato de autenticação também divergiu: o `main` atual usa papéis `dono`/`funcionario`, login e recuperação de senha Supabase, cadastro e fluxo de primeiro acesso do funcionário. A Function Appwrite existente valida `dono`/`mecanico` e associação a Teams. É necessária uma adaptação explícita, sem perder permissões e fluxos atuais.
- O `main` possui recursos adicionais de cobrança, administração, estoque e histórico. O esquema Appwrite atual de 12 tabelas não contém ainda todos os recursos de dados exigidos por esses módulos.
- O workflow de Pages já existente compartilha publicação com o fluxo do APK. Não adicionar um segundo workflow concorrente. A configuração final de build com variáveis Appwrite deve ser feita no fluxo existente, após a migração frontend estar completa.

### Base local recuperada e verificações
- Fontes das Functions Appwrite, scripts de implantação/auditoria, documentação, SDK frontend e fila local de fotos foram recuperados para esta branch, sem alterar o `main` remoto.
- O SDK `appwrite` foi adicionado como dependência frontend, mas ainda não foi conectado ao AuthProvider nem substituiu o cliente Supabase.
- O script de testes Vitest foi limitado ao diretório `tests`, para não tentar executar arquivos `node:test` das Functions como suítes Vitest.
- Verificações locais: 56/56 testes frontend; 56/56 testes da Function privada; 11/11 testes da Function pública; build TypeScript/Vite concluído; auditoria de dependências de produção sem vulnerabilidades; `git diff --check` sem erros.
- Os testes são unitários/locais. Eles não comprovam migração dos dados de produção nem funcionamento completo do frontend contra Appwrite.

### Próximas etapas obrigatórias antes de trocar o frontend
1. Expandir o esquema Appwrite e a API privada para todos os módulos/tabelas/RPCs ainda usados pelo `main`, incluindo cobranças, administração, estoque e histórico.
2. Adaptar Appwrite Auth ao contrato atual do frontend, incluindo dono, funcionário/mecânico, recuperação de senha, primeiro acesso e verificação administrativa.
3. Criar testes de contrato por operação e por papel, incluindo isolamento entre oficinas e regras de assinatura.
4. Integrar a camada de dados de forma incremental e testar cada tela; não substituir globalmente `src/lib/supabase.ts` enquanto houver operações sem rota Appwrite.
5. Implantar e validar o código atual de upload/proxy de fotos antes de habilitar a interface correspondente.
6. Só depois planejar migração de dados reais, ensaio de corte e publicação do frontend no GitHub Pages.

**Estado atual:** integração parcial em branch local, sem commit, sem push e sem publicação. O Supabase de produção e seus dados permanecem intactos. O upload/proxy de fotos ainda não está confirmado em produção.


## Atualização da auditoria do main atual — 07/12/2026

A comparação do frontend mais recente identificou 18 tabelas consultadas diretamente (além dos buckets os-fotos e logos) e 17 RPCs. O inventário SQL também contém 14 tabelas adicionais, incluindo registros internos de administração, alertas, webhook Asaas, cobrança, estoque, atribuição e observações. A cobertura Appwrite antiga não é suficiente para substituir o backend do main.

Foi criado scripts/extend-appwrite-schema.mjs, uma extensão aditiva preparada para 14 tabelas e cinco campos de cobrança em oficinas. A execução padrão é somente simulação; a simulação local concluiu com DRY_RUN_OK true. O modo --apply exige uma chave estrutural temporária que não está atualmente configurada e não foi executado. O script não remove tabelas/colunas/índices nem converte campos existentes.

A cobertura funcional ainda pendente inclui autenticação de funcionários, recuperação de senha, RPCs de trial, administração e recuperação de cadastro, cobrança Pix Asaas e webhook, notificações, ajustes e auditoria de estoque, atribuição/histórico de OS, observações, suporte e flags por oficina. A implementação precisa manter as regras atuais do Supabase, incluindo papéis dono/funcionario, tenant isolation, idempotência financeira e controles administrativos.

Não foram feitas alterações no Appwrite remoto nesta etapa. Supabase e seus dados permanecem intactos. Nenhum commit, push ou publicação foi realizado.


## Auditoria de compatibilidade SQL das tabelas adicionais — 07/12/2026

A extensão planejada foi comparada com as definições reais nas migrations Supabase. Foram ajustados localmente o campo singleton `configuracao_pix.id`, a nulabilidade de `os_historico_atribuicao.atribuido_por`, os campos JSON `detalhes` das tabelas de auditoria/eventos e índices únicos de caminho de comprovante e identificadores Asaas.

A carga de dados deverá converter os decimais do Supabase para centavos inteiros no Appwrite: preços dos planos, valores dos pagamentos e valor estimado das solicitações. As regras CHECK, chaves estrangeiras, gatilhos e índices parciais do PostgreSQL precisam ser reimplementados na Function privada com transações e testes; não são garantidos apenas pela criação das colunas Appwrite.

Validação local: `node --check scripts/extend-appwrite-schema.mjs`, simulação `npm run appwrite:schema:extend` (`DRY_RUN_OK true`) e `git diff --check` aprovados. Nenhuma alteração estrutural foi aplicada no Appwrite; não houve migração de dados, commit, push ou publicação.


## Implementação local dos módulos complementares — 07/12/2026

A API privada local agora inclui rotas e validações para:
- atribuição de funcionário à OS, histórico e observações;
- ajustes manuais de estoque, movimentos auditáveis e baixa/restauração de itens em transações;
- cobrança Asaas (preços em centavos, PIX estático, idempotência de cobrança, consulta de vencidos e cancelamento agendado);
- gestão de funcionários (criação, código temporário, redefinição e troca obrigatória de senha);
- administração protegida por membership Appwrite Team, auditoria, alertas, recuperação de cadastro, preços, suporte e flags;
- notifications, suporte e recursos por oficina;
- expiração/renovação de links públicos de orçamento;
- upload, leitura e remoção de fotos e logos pelo Google Drive privado.

O webhook público Asaas valida token, reconsulta a API do provedor e confere status, meio de pagamento, QR, referência e valor antes de ativar a assinatura. PIX e webhook permitem Sandbox e produção somente nas URLs oficiais explicitamente permitidas. A confirmação real ainda não foi testada porque as credenciais Asaas não estão configuradas.

A camada compatível do frontend preserva as chamadas antigas enquanto converte Auth, RPC, tabelas e Storage para Appwrite. Cada execução privada envia JWT Appwrite; campos internos (IDs de Team, cliente Asaas e arquivo Drive) são mantidos no servidor e removidos das respostas ao navegador.

Validação mais recente antes da etapa final de conferência: frontend 56 testes, API privada 98 testes, Function pública 18 testes; build TypeScript/Vite aprovado; simulação do esquema passou. A aplicação do esquema, implantação das Functions, migração de dados e publicação continuam pendentes.
