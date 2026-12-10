# Régua de cobrança — prévia sem envio

Estado atual: **nenhum lembrete é enviado**. Não há job agendado, provedor novo
nem custo. O que existe é a prévia somente leitura no admin
(Cobranças → "Régua de cobrança — prévia de lembretes"), alimentada por
`GET /admin/billing-reminders/preview` (somente admin), que usa a elegibilidade
pura de `src/billing-reminders.js`:

- Teste grátis: 3 e 1 dia antes do fim, no último dia e 1 dia após encerrar.
- Assinatura ativa: 5 e 2 dias antes do vencimento, no vencimento, 1 dia após
  (tolerância) e no último dia de tolerância (5 dias após).
- Cancelamento agendado, oficina bloqueada e datas ausentes não são elegíveis.

Cada item da prévia traz oficina, e-mail/telefone já visíveis ao admin, assunto
e texto sugerido (com plano/preço quando conhecidos) e a
`chave_antiduplicacao` determinística
`lembrete:{oficina_id}:{tipo}:{data_referencia}:{janela}`.

## Trava de disparo

`POST /admin/billing-reminders/dispatch` é fail-closed e sempre responde 409
nesta versão:

- Sem a variável `BILLING_REMINDERS_SEND_ENABLED=true` na Function API:
  `envio_desabilitado_por_flag` (padrão desligado).
- Com a flag ligada: `provedor_de_envio_nao_configurado`, porque esta Function
  não tem provedor de envio nem tabela de antiduplicação.

A infraestrutura de e-mail existente (Gmail SMTP via nodemailer, variáveis
`GMAIL_USER`/`GMAIL_APP_PASSWORD`) fica **somente na Function pública** e só
envia confirmação/recuperação de conta. Ela não foi reaproveitada aqui: reusar
o mesmo remetente/limites para cobrança é uma decisão à parte (ver abaixo).

## Desenho para ativar o envio real (não aplicado)

1. **Schema novo (não criado):** tabela privada `om_lembretes_cobranca` com
   índice único em `chave_antiduplicacao` e colunas `oficina_id`, `tipo`,
   `janela`, `data_referencia`, `canal`, `destino_mascarado`, `status`
   (`reservado`/`enviado`/`falhou`), `criado_em`, `enviado_em`, `erro`.
   O envio deve **inserir a reserva antes de disparar**; conflito de índice
   único significa "já tratado" e o lembrete não é reenviado. Falha de
   provedor marca `falhou` sem apagar a reserva (retry manual auditado).
2. **Canal/provedor:** e-mail (reusar Gmail da Function pública, mover para a
   API ou contratar provedor transacional) e/ou WhatsApp (API oficial, com
   template aprovado e custo por conversa). Definir remetente, limites e
   tratamento de bounce/descadastro.
3. **Agendamento:** um disparo diário (cron da Function ou externo) chamando a
   mesma elegibilidade/prévia, com auditoria por lote no admin.
4. **Base legal/texto:** confirmar que lembrete de cobrança/teste entra nas
   comunicações transacionais dos Termos/Privacidade e aprovar os textos.
5. Só então ligar `BILLING_REMINDERS_SEND_ENABLED=true` e trocar a trava por
   um remetente real atrás dela, mantendo o fail-closed sem provedor.

## Decisão que falta do Carlos

Autorizar (ou não) o envio real e escolher: **canal** (e-mail e/ou WhatsApp),
**provedor/remetente** (reusar o Gmail atual ou outro, aceitando eventual
custo/limites) e **aprovar os textos** da prévia. Sem isso, a régua permanece
somente como prévia manual no admin.
