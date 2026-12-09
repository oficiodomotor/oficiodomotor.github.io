# Fase 3 — pendências, migrações desenhadas e checklist de ativação

Este documento registra o que foi avaliado e **não** aplicado por exigir
migração de esquema, dados/decisões de Carlos ou acesso a provedores.
Nada aqui foi executado em produção.

## 1. Hash do token público de orçamento (somente desenho)

Situação atual: `token_publico` guarda o token em texto claro (32 bytes
aleatórios, validade de 30 dias). A tela da OS relê o valor gravado para
copiar/abrir/enviar o link ativo, por isso trocar a coluna para hash de uma
vez quebraria links e o fluxo do dono. Não é implementável sem migração.

Desenho de migração compatível:

1. **Esquema:** adicionar coluna `token_publico_hash` (string, índice único)
   mantendo `token_publico` durante a transição.
2. **Escrita dupla:** criação e renovação do link gravam o hash SHA-256 do
   token novo; o token em texto claro é devolvido uma única vez na resposta
   da criação/renovação e não volta a ser lido do banco.
3. **Leitura dupla temporária:** a Function pública procura primeiro por
   `token_publico_hash = sha256(token)`; se não achar, procura pelo valor
   legado em texto claro apenas para links emitidos antes da migração.
4. **Interface:** a tela da OS deixa de exibir/copiar o link a partir do
   banco; oferece "gerar novo link" (que invalida o anterior) quando o dono
   precisar reenviar. Comunicar a mudança antes de ativar.
5. **Limpeza:** após a janela de validade máxima dos links legados (30 dias
   da última emissão), apagar `token_publico` em texto claro e remover a
   leitura legada. Conferir por consulta que não restam valores.
6. **Rollback:** antes da limpeza, basta voltar a Function pública para a
   leitura legada; depois da limpeza, links antigos não são recuperáveis e
   precisam ser regenerados (aceitável: já estariam expirados).

Pré-requisitos: janela de implantação combinada, teste em ambiente isolado
com links novos e legados, e decisão de Carlos sobre o novo fluxo de reenvio.

## 2. Expiração da senha temporária de funcionário (somente desenho)

Situação atual: funcionário nasce com `precisa_trocar_senha = true` e troca
obrigatória no primeiro acesso; o dono pode resetar gerando novo código
temporário. Não há campo de expiração no esquema, e o reset não registra
quando o código foi emitido — sem isso, expiração não é calculável com
segurança (usar `criado_em` puniria resets recentes de contas antigas).

Desenho de migração compatível:

1. **Esquema:** adicionar `senha_temporaria_expira_em` (datetime, anulável)
   na tabela de usuários/perfis.
2. **Emissão:** criação e reset gravam a expiração (prazo a decidir, ex.:
   72 horas) junto de `precisa_trocar_senha = true`.
3. **Verificação:** no login/troca obrigatória, código expirado bloqueia o
   acesso com mensagem clara e orienta pedir novo código ao dono; contas
   legadas com expiração nula seguem o fluxo atual até o próximo reset.
4. **Interface:** dono vê o prazo ao gerar o código; funcionário vê o aviso
   de expiração na tela de troca.
5. **Rollback:** ignorar a coluna nova restaura o comportamento atual; nenhum
   dado é destruído.

Decisões de Carlos: prazo de expiração, mensagem ao funcionário e se contas
legadas devem receber prazo retroativo.

## 3. Checklist de ativação (domínio, e-mail, legal, telemetria, lembretes)

### Domínio e e-mail profissionais

- [ ] Escolher e registrar o domínio (custo e titularidade de Carlos).
- [ ] Apontar DNS do site e dos links de orçamento; manter redirecionamento
      do endereço atual durante a transição.
- [ ] Criar e-mails oficiais (contato, suporte, privacidade) no domínio.
- [ ] Configurar SPF, DKIM e DMARC e migrar o envio transacional do Gmail
      pessoal para provedor com domínio autenticado; testar entrega de
      confirmação de cadastro e recuperação de senha.
- [ ] Atualizar canonical/OG/sitemap e materiais de divulgação.

### Termos de Uso e Política de Privacidade

- [ ] Razão social e CNPJ aplicável (ou declaração de pessoa física).
- [ ] Cidade/endereço a publicar e e-mails oficiais/privacidade.
- [ ] Regras comerciais finais: planos, trial, cancelamento, reembolso.
- [ ] Retenção e exclusão de dados por tipo (conta, OS, fotos, alertas,
      auditoria) e subprocessadores reais (Appwrite, Google Drive, Asaas,
      provedor de e-mail).
- [ ] Revisão jurídica antes de publicar; links no cadastro e no rodapé.
      (Base já listada em `FASE2_ATIVACAO.md`.)

### Telemetria (analytics de funil e captura de erros)

- [ ] Escolher provedor ou endpoint próprio e quem acessa os dados.
- [ ] Base legal/consentimento e retenção dos eventos.
- [ ] Ativar com as variáveis públicas documentadas em `FASE2_ATIVACAO.md`
      somente após o item anterior; conferir que nenhum dado pessoal é
      enviado (a base já redige e-mail/telefone/token).

### Lembretes de cobrança

- [ ] Canal e provedor de envio (e-mail/WhatsApp) e custos aceitos.
- [ ] Textos aprovados por janela (teste e assinatura), opt-out e horário
      de envio.
- [ ] Registro anti-duplicação e job agendado; a elegibilidade já existe no
      código sem envio (Fase 2).

### Backup

- [ ] Executar a primeira cópia e o ensaio de restauração conforme
      `BACKUP_RESTORE_RUNBOOK.md`, com as decisões lá listadas.
