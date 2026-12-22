# Ofício do Motor

Sistema de gestão para **oficinas de moto e carro**: ordens de serviço,
orçamento por link para aprovação do cliente, clientes e veículos, histórico
pela placa, catálogo de serviços, peças/estoque, financeiro e lembretes
(conforme o plano).

- Site: <https://oficiodomotor.pages.dev>
- Teste grátis de **14 dias com o sistema completo liberado**, sem cartão. A escolha entre Básico e Completo fica para o fim do teste.
- Plano Básico: **R$ 49,90/mês**.
- Plano Completo: **R$ 79,90/mês** (inclui peças/estoque, financeiro e
  lembretes).
- Cobrança mensal via Pix, sem débito automático.

## Tecnologia

- Frontend em React, Vite e TypeScript, com PWA, Android/Capacitor e
  desktop/Electron.
- Backend em Appwrite (autenticação, banco de dados e Functions).
- Site publicado no Cloudflare Pages a partir da branch `main`.

## Desenvolvimento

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

## Segurança

- Nunca commitar segredos, tokens, chaves ou senhas. O `.gitignore` cobre
  `.env*`, exceto `.env.example`.
- Credenciais de servidor ficam somente nas variáveis secretas das
  Functions/ambiente aprovado, nunca no frontend.
- Mudanças entram por pull request revisado; merge na `main` pode disparar
  publicação.

## Licença

Software proprietário. Todos os direitos reservados; veja [LICENSE](LICENSE).
