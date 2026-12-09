# DESKTOP.md: programa para Windows e Mac (Ofício do motor)

Repo: C:\Users\iaras\oficiodomotor.github.io (GitHub: oficiodomotor/oficiodomotor.github.io, branch main).
Sistema atual: web (Vite + React + TypeScript), com Appwrite como backend fonte da verdade e adaptador legado de compatibilidade. Em produção, o Electron abre o site oficial HTTPS dentro da janela para usar a mesma origem autorizada no Appwrite e evitar falhas CORS; o app exige internet. O protocolo local app:// fica reservado ao desenvolvimento.

## Compatibilidade Windows (limite técnico atual)
- O desktop usa Electron 45, portanto requer Windows 10 ou posterior.
- O instalador NSIS é multi-arquitetura: x64 (Intel/AMD 64 bits) e arm64 (Windows em processadores ARM).
- Windows 7, 8 e 8.1 não são suportados pelo Electron moderno.
- Windows de 32 bits não são suportados pelo Electron 44+; não criar uma distribuição legada com Electron sem suporte de segurança.
- Windows 10 ainda pode executar o aplicativo, mas o suporte geral da Microsoft terminou em 14/10/2025. Recomendar Windows 11 ou uma edição Windows 10 coberta por suporte de segurança aplicável.
- Não prometer compatibilidade com “todas as versões”; validar cada versão/arquitetura antes de divulgar.

## Prompt de continuidade (colar numa conversa nova, com o Remote Desktop Commander conectado)

```
Use o Remote Desktop Commander. Leia C:\Users\iaras\oficiodomotor.github.io\DESKTOP.md e continue a próxima etapa pendente da lista, só uma etapa por sessão. Ao terminar: marque a etapa como feita neste arquivo, faça commit e push, e me dê o prompt para a próxima.
```

## Regras para o Claude
1. `list_devices`, escolher o online. Windows/PowerShell: usar `; ` (não `&&`) e caminhos com `\\`.
2. `start_process` remoto espera só 3s. Para comandos lentos, usar `read_process_output` e não repetir o comando.
3. Uma etapa por sessão, só o escopo da etapa. Respostas curtas.
4. Nunca colocar chaves no código. A anon key do Supabase fica em `.env.production` (já existe). Nunca usar service role no frontend.
5. Ao fim de cada etapa: atualizar o checklist abaixo, fazer commit e push.
6. Não quebrar o site web: o build web (`npm run build`) deve continuar passando.
7. Não retroceder a versão do Electron para tentar suportar Windows sem suporte; priorizar segurança e versões atuais.

## Decisões
- Tecnologia: Electron + electron-builder (só precisa de Node; Tauri exigiria Rust).
- Windows: publicar NSIS multi-arquitetura x64 + arm64 num único instalador que seleciona a arquitetura adequada.
- Mac: o instalador (.dmg) só pode ser gerado num Mac ou no GitHub Actions (runner macos). Por isso as builds oficiais saem do GitHub Actions.
- Sem certificado de assinatura, o Windows mostra aviso do SmartScreen e o Mac mostra aviso do Gatekeeper na primeira abertura. Assinar custa (Apple Developer ~US$99/ano; certificado Windows pago). Deixar para a última etapa.
- Alternativa barata e imediata: PWA (instalar pelo navegador no Windows/Mac), respeitando a compatibilidade do navegador/Windows.

## Checklist
- [x] 1. PWA: manifest, ícones, service worker simples. Teste de "Instalar app" no Chrome/Edge.
- [x] 2. Verificar compatibilidade com janela desktop: o roteador (BrowserRouter x HashRouter), `base` do Vite, caminhos `/img/...`. Ajustar sem quebrar o site web.
- [x] 3. Estrutura Electron: pasta `electron/` (main.cjs, preload.cjs), scripts desktop, janela com ícone e menu enxuto.
- [ ] 4. Build local do instalador Windows (.exe NSIS) e teste de abrir, logar e usar.
- [ ] 5. GitHub Actions: build Windows x64+ARM64 + Mac ao criar uma tag `desktop-vX.Y.Z`, anexando os instaladores na Release.
- [ ] 6. Ícone final, nome do app, link do WhatsApp abrindo no navegador padrão, impressão de orçamento.
- [x] 7. Atualização automática Windows pelas Releases: verificação automática na abertura e botão manual na tela de login e em Configurações; manifesto e instalador obtidos pela API de Releases e SHA-256 conferido.
- [ ] 8. (Opcional) Assinatura de código Windows e Mac + notarização.

## Diário
- 23/11/2026, etapa 1 (PWA): criados public/manifest.webmanifest, public/sw.js (cache só do próprio site, rede primeiro nas páginas), public/icons/* (192, 512, maskable, apple-touch), links no index.html e registro do service worker em src/main.tsx (só em produção). Pendência: testar 'Instalar app' no Chrome/Edge com o site publicado e conferir se o deploy serve /sw.js e /manifest.webmanifest (não podem cair no redirect para index.html).
- 23/11/2026, etapas 2 e 3: BrowserRouter mantido; electron/main.cjs serve dist pelo protocolo app://oficio com fallback para index.html (rotas e /img/... funcionam). Service worker só registra em http/https. Links de orçamento usam src/lib/urlSite.ts (site público quando em app://). npm run build web passando.
- 02/12/2026: expandida a configuração do instalador NSIS do Windows para x64 + arm64. O script desktop:win agora respeita as duas arquiteturas configuradas. O workflow nativo valida a compilação Windows multi-arquitetura e guarda o instalador como artefato em cada PR aplicável. Limites documentados: Windows 10+; sem suporte a Windows 7/8/8.1 nem Windows 32 bits. Pendente validar instalação e uso em hardware ARM64 real.
