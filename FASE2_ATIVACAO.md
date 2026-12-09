# Fase 2 — base segura e o que falta para ativar

Documento interno de ativação. Nada aqui publica Termos/Privacidade, cria
conta em provedor, envia mensagem ou coleta dado novo por si só.

## 1. Métricas administrativas (ativas no código)

Rota admin-only `GET /admin/metrics`, exibida na aba Oficinas do `/admin`.
Somente agregados, sem nomes, e-mails, telefones ou IDs.

Definições:

- **MRR estimado:** soma do preço vigente do plano das oficinas `ativo` com
  vencimento hoje ou no futuro, mais legadas ativas sem vencimento (contadas
  à parte em `ativo_sem_vencimento`). Não inclui teste, tolerância vencida
  nem bloqueadas. É estimativa de receita contratada; a cobrança continua
  Pix mensal avulso, sem débito automático, então MRR não é caixa garantido.
- **Em tolerância / vencido:** `ativo` com vencimento passado há até 5 dias
  (tolerância já existente) ou há mais de 5 dias. Cancelamento agendado com
  vencimento passado conta como cancelado efetivo.
- **Receita Pix recente:** pagamentos `confirmado` pela data de confirmação,
  últimos 30 dias e mês corrente em America/Sao_Paulo.
- **Vencimentos próximos:** assinaturas vencendo em até 7 dias (sem
  cancelamento agendado) e testes encerrando em até 3 dias.
- **Já pagaram alguma vez:** oficinas distintas com ao menos um pagamento
  confirmado e sua participação sobre o total. **Não é conversão
  trial→pago de coorte**: os dados atuais não registram quando cada oficina
  saiu do trial, então essa conversão não é calculável sem suposição.
  Para calculá-la no futuro é preciso registrar a transição trial→pago
  (data do primeiro pagamento confirmado já existe em `confirmado_em`;
  falta a data de início/fim do trial por oficina de forma histórica).

## 2. Analytics de funil e captura de erros (desligados por padrão)

Base em `src/lib/telemetria.ts`, sem provedor externo embutido e sem envio
enquanto não houver configuração pública explícita de build:

```text
VITE_TELEMETRIA_ATIVA=true
VITE_TELEMETRIA_ENDPOINT=https://<endpoint próprio aprovado>
```

Variáveis `VITE_*` são públicas no navegador: nunca colocar chave secreta.
Eventos nomeados já instrumentados: `checkout_visualizado`,
`cadastro_iniciado`, `cadastro_concluido`, `trial_iniciado`,
`checkout_pix_iniciado`, `assinatura_cancelamento_solicitado` e
`erro_frontend` (erros globais e promises rejeitadas, só com a telemetria
ativa). Propriedades permitidas: `plano`, `origem`, `status`, `etapa`,
saneadas; e-mails, telefones, tokens e query strings são redigidos e a rota
vai sem query. Nenhum identificador de usuário/oficina é enviado.

Para ativar, Carlos precisa decidir/fornecer:

- provedor ou endpoint próprio e quem é o responsável pelos dados;
- base legal/consentimento e texto de privacidade correspondente;
- retenção e quem acessa os eventos/erros;
- se haverá identificador pseudônimo de sessão (hoje: nenhum).

## 3. Lembretes de cobrança (somente elegibilidade, sem envio)

`functions/oficiomotor-api/src/billing-reminders.js` calcula janelas a
partir de `teste_ate`/`vencimento_assinatura`/`cancelamento_agendado`:

- teste: 3 e 1 dia antes do fim, no último dia e 1 dia após;
- assinatura: 5 e 2 dias antes do vencimento, no vencimento, 1 dia após
  (tolerância) e no último dia de tolerância;
- cancelamento agendado, bloqueadas e datas ausentes não são elegíveis.

As métricas admin expõem quantas oficinas estão em cada janela hoje
(`lembretes_elegiveis_hoje`). **Nenhum e-mail/mensagem é enviado e nenhum
job é agendado.** Para ativar o envio, Carlos precisa decidir/fornecer:

- canal (e-mail transacional com domínio próprio, WhatsApp oficial etc.);
- provedor/conta e custos, se houver;
- textos aprovados, frequência máxima e opt-out;
- onde registrar envios para não duplicar (exige esquema/job novos).

## 4. Termos de Uso e Política de Privacidade (não publicados)

Nenhum texto jurídico foi publicado nesta fase. Antes de redigir e publicar,
Carlos precisa fornecer/confirmar, sem invenção:

- razão social ou nome do responsável e CNPJ/CPF conforme aplicável;
- cidade/UF e endereço que será publicado, se houver;
- e-mail oficial de contato e de privacidade/DPO, se houver;
- quais dados são coletados, finalidades e bases legais (LGPD);
- operadores/subprocessadores reais (ex.: Appwrite, Google Drive, Asaas,
  provedor de e-mail) e transferências internacionais, se houver;
- prazos de retenção e exclusão de conta/dados, incluindo fotos e backups;
- regras comerciais finais: trial, preço, cancelamento, reembolso, suporte;
- foro e data de vigência/versão.

Com esses dados, os textos devem ser revisados por profissional jurídico
antes de irem ao cadastro, rodapé e lojas de aplicativo.
