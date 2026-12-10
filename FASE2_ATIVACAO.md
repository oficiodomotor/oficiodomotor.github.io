# Fase 2 — ativação: métricas, lembretes e telemetria

Este documento registra o estado das três frentes da Fase 2 e, principalmente,
o que **falta decidir** antes de ligar qualquer coleta ou envio novo. Nada
aqui autoriza coleta: ativar telemetria ou lembretes exige decisão expressa
do responsável pelo Ofício do Motor.

## Estado atual

| Frente | Estado | Coleta/envio novo? |
| --- | --- | --- |
| Métricas administrativas | Ativas no painel, derivadas só de dados já existentes (oficinas, pagamentos Pix, preços). Só contagens e somas, sem dados pessoais. | Não |
| Lembretes de cobrança/teste | Só o cálculo de elegibilidade (quem estaria numa janela de aviso). Não envia e-mail/mensagem, não agenda job, não grava nada. | Não |
| Telemetria de funil e erros | Base pronta e **desligada por padrão**, sem provedor externo embutido. O painel administrativo (aba Telemetria) mostra o estado deste build e o que seria coletado. | Não, enquanto desligada |

## Métricas administrativas (definições)

- **MRR estimado:** soma do preço vigente do plano das oficinas com status
  "ativo" e vencimento hoje ou no futuro (ou sem vencimento cadastrado, caso
  legado contado à parte). Não inclui tolerância vencida, teste nem
  bloqueadas. É estimativa de receita recorrente contratada, não caixa: a
  cobrança é Pix mensal avulso, sem débito automático.
- **Conversão trial→pago de coorte não é calculável** com os dados atuais
  (não há registro de quando cada oficina saiu do trial). Em vez disso o
  painel expõe quantas oficinas já tiveram ao menos um pagamento confirmado
  e essa participação sobre o total, sem chamar isso de conversão.
- **Receita Pix recente:** pagamentos com status "confirmado" pela data de
  confirmação, últimos 30 dias e mês corrente (America/Sao_Paulo).

## Lembretes de cobrança/teste

A elegibilidade é calculada em
`functions/oficiomotor-api/src/billing-reminders.js` sem enviar nada. Ligar o
envio exige decidir canal/provedor, base legal/consentimento, frequência e
texto das mensagens — decisão separada, fora deste documento.

## Telemetria e captura de erros

Código: `src/lib/telemetria.ts`. Testes: `tests/telemetria.test.ts`.
Painel somente leitura: aba **Telemetria** do administrativo (sem botão de
ativação, de propósito).

### Como está desligada

- Sem `VITE_TELEMETRIA_ATIVA=true` **e** `VITE_TELEMETRIA_ENDPOINT` https
  válido no build, nenhum evento é enviado e os ouvintes globais de erro
  (`window error` / `unhandledrejection`) nem são instalados.
- Não há provedor externo (nenhum SDK de analytics/erro no bundle).
- Endpoint com credencial embutida é recusado; query/fragmento do endpoint
  são removidos. Variável `VITE_*` é pública: **nunca** colocar segredo nela.

### O que seria coletado se fosse ativada

Somente os eventos fechados abaixo, cada um com: nome do evento,
propriedades permitidas (`plano`, `origem`, `status`, `etapa`, valores
curtos e saneados), rota saneada e data/hora.

| Evento | Quando | Propriedades |
| --- | --- | --- |
| `checkout_visualizado` | Página de contratação visualizada | `plano` |
| `cadastro_iniciado` | Clique para criar conta | `plano`, `origem` |
| `cadastro_concluido` | Cadastro de oficina concluído | `plano` |
| `trial_iniciado` | Teste grátis iniciado no primeiro acesso | `plano` |
| `checkout_pix_iniciado` | Clique para gerar a cobrança Pix da assinatura | `plano`, `status` |
| `assinatura_cancelamento_solicitado` | Cancelamento solicitado | `plano` |
| `erro_frontend` | Erro global do navegador | `etapa`, `status` (mensagem saneada, até 200 caracteres, sem pilha de chamadas) |

Nunca coletado: nome, e-mail, telefone, CPF/CNPJ, placa, token do link de
orçamento, IDs de OS/cliente, query strings, conteúdo operacional/financeiro,
fotos, senhas ou tokens de sessão. A redação é aplicada no cliente antes do
envio, inclusive dentro da mensagem de erro e da rota
(`/orcamento/<token>` vira `/orcamento/[id]`).

### O que o endpoint receptor precisa fazer (quando existir)

O navegador não é confiável. O endpoint aprovado deve, no servidor:

1. Revalidar o payload com as mesmas regras de `validarPayloadTelemetria`
   (chaves/evento/propriedades fechados, limites de tamanho, rota saneada,
   sem padrões sensíveis) e descartar o que não passar;
2. Limitar tamanho do corpo e taxa por origem/IP (rate-limit), responder sem
   ecoar o payload;
3. Aceitar CORS somente da origem pública do site e não exigir segredo no
   navegador (autenticação, se houver, é do servidor para o armazenamento);
4. Gravar só os campos validados, sem IP/user-agent além do estritamente
   necessário e decidido na ativação;
5. Apagar/anonimizar automaticamente ao fim do prazo de retenção aprovado.

### Retenção — proposta, ainda NÃO aprovada

Para decidir na ativação (não é regra vigente, pois nada é coletado hoje):

- Eventos brutos: **90 dias**, depois exclusão automática;
- Agregados sem identificadores (contagens por evento/dia/plano): até
  **12 meses**;
- Acesso restrito ao responsável; sem compartilhamento para publicidade.

### Decisões que faltam para ativar

1. **Provedor/endpoint:** serviço externo ou endpoint próprio? Custo, região
   de armazenamento e quem opera;
2. **Base legal e transparência:** atualizar a Política de Privacidade
   (seção de telemetria) **antes** da coleta, informando eventos, finalidade,
   provedor, retenção e identificadores (hoje: nenhum identificador);
3. **Retenção e acesso:** aprovar ou ajustar a proposta acima e quem acessa;
4. Só então: definir `VITE_TELEMETRIA_ATIVA=true` e
   `VITE_TELEMETRIA_ENDPOINT=https://...` no ambiente de build (Cloudflare
   Pages), publicar novo deploy, conferir a aba Telemetria do admin mostrando
   "ATIVA", e validar com um evento sintético (sem dados reais).

Para desligar: voltar `VITE_TELEMETRIA_ATIVA` para `false` (ou remover as
variáveis) e republicar. Eventos já coletados seguem o prazo de retenção
aprovado ou são apagados a pedido do responsável.
