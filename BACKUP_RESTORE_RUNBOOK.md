# Backup e restauração — runbook (modo seguro)

Estado: **procedimento documentado, ainda não executado**. Nenhum backup ou
restauração real foi feito a partir deste documento. A execução exige acesso
aprovado ao Appwrite e ao Google Drive do projeto e deve ser agendada por
Carlos, fora de mudança de código.

Regra de ouro: backup só existe depois de uma restauração de ensaio em
ambiente isolado passar no checklist abaixo. Cópia sem ensaio é hipótese.

## O que precisa ser copiado

### Appwrite (banco e autenticação)

- [ ] Todas as tabelas do banco de produção, incluindo as de negócio
      (oficinas, usuários/perfis, clientes, veículos, ordens de serviço e
      itens, peças/estoque, financeiro, lembretes) e as administrativas
      (`om_admin_auditoria`, `om_alertas_seguranca`, `om_pagamentos`,
      `om_planos_cobranca`, `om_solicitacoes`, `om_funcionalidades`,
      reservas de teste usado).
- [ ] Esquema completo: tabelas, colunas, índices, permissões de linha/tabela
      e configurações de segurança (Row Security), para recriar o banco do zero.
- [ ] Auth: usuários (sem senhas em texto claro — exportação oficial do
      provedor), Teams e memberships (inclui a Team administrativa e as
      Teams de cada oficina, com papéis).
- [ ] Functions: código já está no GitHub; registrar quais versões estão
      implantadas e a lista de **nomes** das variáveis de ambiente de cada
      Function (nunca os valores neste repositório).
- [ ] Buckets/storage do Appwrite, se algum passar a ser usado.

### Google Drive (arquivos)

- [ ] Pasta raiz do projeto e subpastas por oficina, com os arquivos de
      fotos/documentos e seus metadados (nome, tipo, tamanho, data).
- [ ] Mapa arquivo ↔ registro: os IDs de arquivo do Drive referenciados nas
      tabelas precisam continuar resolvendo após a restauração; exportar a
      correspondência ID antigo → ID novo se a cópia gerar IDs diferentes.
- [ ] Estado do consentimento OAuth do aplicativo (publicado, não em modo
      Testing) registrado como item de verificação, sem credenciais aqui.

### Fora dos dois

- [ ] Repositório GitHub (já versionado) e configurações de Pages/workflows.
- [ ] Conta Asaas: registrar como os pagamentos/webhooks são reconfigurados
      em um ambiente novo (chaves ficam no cofre do provedor, nunca aqui).

## Procedimento de cópia (quando autorizado)

1. Escolher janela de baixo uso e registrar data/hora e responsável.
2. Exportar Appwrite e Drive para uma pasta local temporária, fora do
   repositório, com nome contendo a data (`backup-AAAA-MM-DD/`).
3. Gerar o manifesto de integridade:
   `node scripts/backup-manifest.mjs --dir <pasta> --out <pasta>/manifesto.json`
   (script somente leitura; recusa flags de aplicação/produção).
4. Criptografar a pasta antes de qualquer envio para armazenamento externo;
   guardar a chave separada do backup.
5. Guardar pelo menos duas cópias em lugares diferentes (regra 3-2-1 como
   meta) e definir retenção (ex.: diários por 14 dias, semanais por 8
   semanas, mensais por 12 meses — **decisão de Carlos**).
6. Nunca commitar backup, manifesto com dados reais ou segredos neste
   repositório.

## Ensaio de restauração (ambiente isolado)

1. Criar projeto Appwrite e pasta de Drive **de teste**, sem tocar produção.
2. Recriar esquema, importar tabelas, Auth/Teams e arquivos; aplicar o mapa
   de IDs do Drive se necessário.
3. Conferir o manifesto: recalcular checksums e comparar com o original.
4. Apontar uma cópia local do frontend/Functions para o ambiente de teste.
5. Checklist de aceite do ensaio:
   - [ ] Login de dono e de funcionário funcionam.
   - [ ] Oficina enxerga apenas os próprios dados (isolamento entre oficinas).
   - [ ] OS com fotos abre e as fotos carregam pelo proxy.
   - [ ] Link público de orçamento válido responde; expirado retorna 404.
   - [ ] Admin acessa `/admin` e a auditoria histórica está presente.
   - [ ] Contagens de oficinas/usuários/OS batem com o manifesto/origem.
   - [ ] Nenhum e-mail, cobrança ou webhook real é disparado pelo ensaio.
6. Registrar duração do ensaio (base para RTO) e a idade do backup usado
   (base para RPO); destruir o ambiente de teste ao final.

## Decisões pendentes de Carlos

- Frequência do backup e retenção (define o RPO aceitável).
- Onde guardar as cópias e quem tem acesso à chave de criptografia.
- Quem executa e quem é o substituto; calendário do ensaio de restauração
  (sugestão: trimestral).
- Tempo máximo aceitável de indisponibilidade em desastre (RTO).
