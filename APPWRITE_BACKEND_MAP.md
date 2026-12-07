# Mapa real da migração Appwrite — Ofício do Motor

Atualizado em 07/12/2026. Compara o frontend mais recente do GitHub (origin/main, commit cef4046) com o backend Appwrite implantado. Não representa migração concluída.

## Estado da arquitetura

- O frontend do main continua usando Supabase Auth, PostgREST, RPC e Storage diretamente.
- As Functions Appwrite cobrem onboarding/sessão, parte do CRUD do domínio da oficina, orçamento público e integração planejada com Google Drive.
- O frontend ainda não foi conectado ao Appwrite. Não remover @supabase/supabase-js nem trocar o cliente global antes de implementar e testar todos os contratos listados abaixo.
- A base Appwrite tem 12 tabelas core e estava vazia conforme a última auditoria registrada. A estrutura atual não cobre os módulos adicionados ao main.

## Inventário confirmado no frontend atual

### Tabelas consultadas diretamente

clientes, financeiro, lembretes, motos, oficinas, ordens_servico, os_fotos, os_itens, pecas, servicos_catalogo, usuarios, movimentacoes_estoque, notificacoes_cobranca, oficina_funcionalidades, os_historico_atribuicao, pagamentos_assinatura, planos_cobranca e solicitacoes_melhorias.

### Buckets Supabase ainda referenciados

- os-fotos
- logos

Esses nomes são buckets de Storage, não tabelas Appwrite. A substituição deve continuar pelo backend/Google Drive, nunca por credenciais privadas no navegador.

### Tabelas adicionais definidas nas migrations Supabase

Além das 12 tabelas core existentes no esquema Appwrite, as migrations atuais definem estruturas adicionais que precisam ser modeladas ou explicitamente substituídas:

- admin_auditoria_cadastros
- alertas_seguranca
- asaas_webhook_eventos
- comprovantes_assinatura
- configuracao_pix
- eventos_cobranca
- movimentacoes_estoque
- notificacoes_cobranca
- oficina_funcionalidades
- os_historico_atribuicao
- os_observacoes
- pagamentos_assinatura
- planos_cobranca
- solicitacoes_melhorias

A lista inclui tabelas internas usadas por auditoria, webhook e operações do servidor, mesmo quando não há consulta direta no browser. admin_users e funções em schema privado também precisam de um modelo de identidade administrativa equivalente; não podem ser ignoradas.

## RPCs chamadas pelo frontend atual

admin_atualizar_oficina, admin_diagnosticar_cadastro, admin_eh_admin, admin_liberar_reserva_trial, admin_listar_alertas_seguranca, admin_listar_oficinas, admin_marcar_alerta_seguranca_revisado, admin_reassociar_dono_oficina, ajustar_estoque_peca, atribuir_funcionario_os, funcionario_atualizar_status_os, iniciar_trial_oficina, orcamento_publico, registrar_alerta_trial_repetido, renovar_link_orcamento, responder_orcamento e solicitar_cancelamento_assinatura.

A Function pública cobre somente a consulta/resposta de orçamento, e a Function privada tem operações do domínio base. A maior parte das RPCs administrativas, cobrança, trial, estoque e atribuição ainda precisa de implementação e testes equivalentes. Não substituir chamadas por sucesso fictício nem por retorno vazio.

## Extensão de esquema preparada

O arquivo scripts/extend-appwrite-schema.mjs define uma extensão aditiva para 14 tabelas e cinco colunas de cobrança em oficinas. A simulação local foi validada. O script:
- mantém as 12 tabelas existentes;
- cria tabelas adicionais com Row Security ligado e permissões gerais vazias;
- só acrescenta colunas/índices;
- interrompe se encontrar coluna existente com tipo incompatível;
- não apaga tabelas, colunas, índices ou linhas;
- exige APPWRITE_SCHEMA_MIGRATION_KEY temporária somente para --apply.

A simulação não aplicou alterações no Appwrite. A aplicação aguarda o contrato da API e os testes dos novos módulos, além de uma chave temporária com os scopes estruturais estritamente necessários. Não reutilizar nem expor chaves antigas.

## Contratos e regras que precisam ser preservados

1. Autenticação: manter dono/funcionário, primeiro acesso, recuperação de senha, sessão persistente e isolamento por oficina. O frontend atual usa o papel funcionario; o backend Appwrite anterior usa mecanico. A conversão precisa ser centralizada e testada.
2. Cobrança Asaas: preservar criação do Pix, payload, imagem QR, expiração, confirmação por webhook, idempotência, conciliação e ativação da assinatura. Nunca permitir que o navegador confirme pagamento.
3. Administração: manter verificação administrativa no servidor, lista de oficinas, alertas, edição de plano/status e recuperação auditada de cadastros.
4. Estoque: ajuste manual só por operação autorizada; trilha de movimentações; baixa/restauração idempotente ao alterar itens e estados da OS; nunca permitir saldo negativo.
5. Funcionários: atribuição de OS e histórico; funcionário só acessa OS atribuída e não ganha permissões de dono.
6. Suporte/flags: solicitação de melhorias e recursos por oficina com autorização própria.
7. Storage: fotos e logos privados, validados por oficina/plano/assinatura; o browser não recebe tokens Google Drive nem URL privada.
8. Valores: armazenar valores monetários em centavos inteiros no Appwrite e converter para o formato decimal esperado pelo frontend.
9. Datas: datas de calendário como YYYY-MM-DD; instantes como ISO 8601.
10. Tenant isolation: oficina derivada da sessão validada, nunca confiada a partir de oficina_id enviado pelo browser.

## Próxima sequência técnica

1. Implementar os contratos de cobrança e admin no backend privado, incluindo persistência e webhooks.
2. Implementar estoque, histórico/observações e atribuição de funcionários.
3. Adaptar a sessão Appwrite ao contrato atual de AuthProvider e validar papéis.
4. Criar testes de autorização por papel e isolamento entre oficinas para cada endpoint.
5. Adaptar a camada de dados do frontend incrementalmente, sem substituir globalmente o Supabase enquanto houver operações sem equivalente.
6. Validar uploads/proxy de fotos e logos com Google Drive.
7. Só então migrar dados, ensaiar corte e configurar o workflow GitHub Pages existente.

## Limites atuais

- Dados de produção não migrados.
- Frontend permanece no Supabase.
- As 14 tabelas adicionais ainda não foram criadas no Appwrite.
- O script de extensão está em modo de simulação; nenhuma alteração estrutural nova foi aplicada.
- Upload/proxy de fotos e logos não foi validado em produção.
- Nenhum commit, push ou publicação foi realizado.


## Auditoria de compatibilidade SQL das 14 tabelas — 07/12/2026

A extensão foi comparada diretamente com as migrations SQL versionadas, e não apenas com o inventário do frontend. Foram corrigidos no plano local: `configuracao_pix.id` (booleano singleton), `os_historico_atribuicao.atribuido_por` (nullable), `admin_auditoria_cadastros.detalhes` e `eventos_cobranca.detalhes` (JSON serializado), unicidade de `comprovantes_assinatura.caminho_arquivo`, e índices únicos dos identificadores de pagamento/QR Asaas.

A migração de valores monetários exige conversões explícitas para centavos inteiros: `planos_cobranca.preco` → `preco_centavos`; `pagamentos_assinatura.valor` → `valor_centavos`; `solicitacoes_melhorias.valor_estimado` → `valor_estimado_centavos`. Esses campos são modelos Appwrite e precisam de transformação durante a carga; não são cópias literais das colunas SQL.

Restrições PostgreSQL `CHECK`, FKs com ações `ON DELETE`, gatilhos e índices parciais não são reproduzidos automaticamente pelo esquema Appwrite. Devem ser aplicados na API por validação, autorização, transações e idempotência. Em especial: saldo de estoque nunca negativo e consistente; no máximo uma cobrança pendente por oficina; evento Asaas e QR/payment IDs sem duplicidade; revisão de alerta com autor/data coerentes; e histórico de atribuição criado na mesma transação da alteração da OS.

A simulação após as correções passou (`DRY_RUN_OK true`), `node --check` passou e `git diff --check` passou. Nenhuma tabela, coluna ou índice foi criado remotamente. A extensão continua sem autorização para aplicação até terminar os contratos da API e a revisão final dos tipos/índices.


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
