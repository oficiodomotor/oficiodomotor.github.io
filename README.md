# Ofício do Motor

Sistema de gestão para **oficinas de moto e carro**: ordens de serviço, orçamento por link para aprovação do cliente, clientes e veículos, histórico pela placa, catálogo de serviços, peças/estoque, financeiro e lembretes (conforme o plano).

Este `README.md` é a **fonte de verdade operacional** do repositório. Documentos antigos que citam Supabase como backend principal ou Netlify/Vercel como hospedagem são históricos e estão marcados como tal.

## Produto e cobrança

- Site atual: <https://oficiodomotor.pages.dev>
- Teste grátis de **7 dias**, sem cartão.
- Plano Básico: **R$ 49,90/mês**.
- Plano Completo: **R$ 79,90/mês** (inclui peças/estoque, financeiro e lembretes; o gate é aplicado também no servidor).
- Cobrança mensal via **Pix pelo Asaas**, sem débito automático. A troca de plano é feita gerando uma cobrança Pix do plano desejado e passa a valer após a confirmação do pagamento.
- O cancelamento pode ser solicitado na área de assinatura/configurações; o acesso permanece até o fim do período já pago.

Os preços vigentes são lidos da tabela de planos no servidor; os valores acima são os preços comerciais atuais e devem ser atualizados aqui se mudarem.

## Arquitetura atual

- **Frontend:** React + Vite + TypeScript, com PWA, Android/Capacitor e desktop/Electron.
- **Deploy web:** Cloudflare Pages (projeto `oficiodomotor`), a partir da branch `main` do repositório.
- **Backend/banco:** Appwrite (Auth, tabelas e Functions). As regras de negócio ficam principalmente em `functions/oficiomotor-api/`; fluxos públicos em `functions/oficiomotor-public/`.
- **Fotos/arquivos:** Google Drive da conta do projeto, acessado somente pelas Functions no servidor.
- **Painel administrativo:** rota `/admin`, protegida no servidor por membership administrativa confirmada. Ações administrativas relevantes geram trilha em `om_admin_auditoria` com autor, ação, motivo e antes/depois.
- **Supabase:** apenas fachada de compatibilidade/contingência legada (`src/lib/supabase.ts` e afins). Não é o backend ativo do frontend e não deve receber funcionalidades novas sem decisão explícita de arquitetura.
- **Netlify/Vercel:** não são usados. Arquivos de configuração dessas plataformas são resíduo legado e devem ser removidos em mudança revisada, sem reativar deploy nelas.

## Desenvolvimento e testes

Requer Node.js 22.

```bash
npm ci
npm test
npm run build
```

Testes das Functions:

```bash
npm ci --prefix functions/oficiomotor-api
npm test --prefix functions/oficiomotor-api
npm ci --prefix functions/oficiomotor-public
npm test --prefix functions/oficiomotor-public
```

O workflow `Ambiente de testes` roda em pull requests para `main` e executa testes do frontend, da Function pública, E2E isolados e o build de testes. Os testes da Function da API devem ser rodados localmente até o workflow ser atualizado por quem tiver permissão de workflows no GitHub. Merge na `main` pode disparar publicação; portanto, mudanças devem entrar por pull request revisado.

## Segredos e ambientes

- Nunca commitar segredos, tokens, chaves ou senhas.
- O `.gitignore` cobre `.env*`, exceto `.env.example`.
- Arquivos de ambiente já rastreados historicamente não são removidos automaticamente pelo `.gitignore`; qualquer remoção do versionamento/histórico e rotação de valores deve ser tratada em mudança própria e revisada, sem expor valores.
- Credenciais de Appwrite, Asaas e Google Drive ficam somente nas variáveis secretas das Functions/ambiente aprovado, nunca no frontend.

## Limites administrativos conhecidos

- As listas administrativas sem parâmetros mantêm o teto explícito de 5.000 registros por consulta (erro `admin_list_limit_exceeded` acima disso, sem truncar silenciosamente). Com `?pagina=&por_pagina=&busca=` as listas de oficinas, usuários, auditoria, alertas, pagamentos, solicitações e recursos são paginadas e buscadas no servidor, sem esbarrar no teto; a resposta traz `meta` com `pagina`, `por_pagina`, `retornados`, `tem_mais` e `busca`. A lista de recursos também aceita `oficina_id` validado, a de oficinas aceita `status` (`ativas`/`testes`/`bloqueadas`, com a mesma semântica derivada de vencimento/tolerância da interface) e `plano` (`basico`/`completo`), e a de solicitações aceita `status` validado; todos combináveis com paginação/busca ou com a lista legada filtrada, com erro 422 para valor inválido. Sem nenhum parâmetro, o comportamento legado é preservado. Métricas e diagnósticos internos continuam agregando a base completa e respeitam o teto.
- A interface administrativa usa a paginação do servidor em oficinas, usuários, auditoria, alertas, pagamentos, solicitações e recursos exclusivos (busca com debounce, limpar busca, anterior/próxima e tamanho de página). A busca cobre apenas os campos textuais principais de cada lista: oficinas por nome/telefone (não e-mail do responsável), usuários por nome/login (não e-mail/oficina/perfil), auditoria por ação/e-mail do administrador, alertas por e-mail/telefone, pagamentos por plano/status (não nome da oficina), solicitações por título/descrição e recursos por nome/chave dentro da oficina selecionada. Os filtros de status/plano das telas de oficinas e o de status das solicitações também são aplicados no servidor antes da paginação; os indicadores gerais vêm das métricas agregadas e os contadores de alertas consideram a página atual.
- O token público de orçamento ainda é armazenado em texto claro para permitir reabrir/copiar o link ativo na tela da OS. A migração para hash em repouso exige nova coluna de hash, leitura dupla temporária, parada de retorno do token em texto claro e limpeza posterior — ver pendências da Fase 1 no pull request correspondente.
- O código temporário de funcionário ainda não tem expiração própria porque não há campo de expiração no esquema atual; implementar exige migração de esquema e decisão de prazo/fluxo de primeiro acesso.

## Documentos relacionados

- `APPWRITE_BACKEND_MAP.md` e `GOOGLE_DRIVE_SETUP.md`: detalhes de integração.
- `BACKUP_RESTORE_RUNBOOK.md`: procedimento de backup/restauração em modo seguro (ainda não executado) e `scripts/backup-manifest.mjs` para checksums.
- `FASE3_PENDENCIAS.md`: desenho de migração do hash do token público e da expiração de senha temporária, e checklist de ativação de domínio/e-mail, Termos/Privacidade, telemetria e lembretes.
- `ANDROID.md` e `DESKTOP.md`: aplicativos nativos/desktop.
- `PROJETO.md`, `DEPLOY.md` e `CONTINUAR.md`: **históricos**; não seguir como instrução operacional atual.

## Fase 2 (base segura)

Métricas administrativas agregadas (`GET /admin/metrics`), base de telemetria
de funil/erros desligada por padrão e elegibilidade de lembretes sem envio
estão documentadas em `FASE2_ATIVACAO.md`, incluindo definições, limites e
os dados/decisões necessários para ativar cada item.

## Publicação do site

O site é publicado no Cloudflare Pages (projeto `oficiodomotor`, https://oficiodomotor.pages.dev) a partir da branch `main`. Em caso de indisponibilidade, verifique a execução mais recente do deploy no Cloudflare Pages antes de alterar código.
