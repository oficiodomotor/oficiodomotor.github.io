# Aplicativo Android — Ofício do Motor

O APK oficial é compilado, assinado e validado pelo GitHub Actions. A distribuição é feita pelo GitHub Releases; o GitHub Pages hospeda o site e aponta para o canal estável do APK. Não há dependência de VPS.

## Chave de assinatura

A aplicação usa uma chave de assinatura PKCS#12 permanente. No computador autorizado, o backup está em:

`C:\Users\iaras\Documents\OficioDoMotor-Release\`

- `oficio-do-motor-release.p12`: chave privada de assinatura (backup essencial).
- `GITHUB-ACTIONS-SECRETS.txt`: valores para configurar os segredos privados do GitHub.
- `LEIA-ME.txt`: instruções de segurança e impressão digital do certificado.

**Não publique, envie por e-mail/chat nem adicione esses arquivos ao repositório.** Mantenha cópias seguras, incluindo uma offline. Perder a chave pode impedir atualizações compatíveis para quem já instalou o aplicativo.

## Segredos necessários no GitHub

Em **Settings → Secrets and variables → Actions**, configure:

- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

Não cole esses valores em chats, issues ou commits.

## Compilar e publicar

O workflow **Build and publish official Android APK** é executado ao atualizar o aplicativo na branch `main` ou manualmente em **Actions → Run workflow**. Ele:

1. Executa os testes automatizados.
2. Compila o APK de release com a chave oficial.
3. Verifica a assinatura e calcula o SHA-256.
4. Cria uma GitHub Release versionada (tag `android-v1.2.N`) com o APK e seu checksum.
5. Atualiza o canal estável `android-latest`, sem alterar a release mais recente global usada pelo atualizador do aplicativo Windows.
6. Publica o site no GitHub Pages, sem armazenar uma cópia do APK no Pages.

Link estável do APK:

`https://github.com/oficiodomotor/oficiomotor.github.io/releases/download/android-latest/OficioDoMotor.apk`

Histórico de versões:

`https://github.com/oficiodomotor/oficiomotor.github.io/releases`

O botão Android na tela de login abre o link estável do GitHub Releases. Cada versão também permanece disponível na respectiva release versionada.

Antes de divulgar amplamente, teste instalação, login, navegação, fotos, uploads, links do WhatsApp e retorno do Android. A assinatura não elimina necessariamente os avisos do Android para instalações fora da Play Store.

## Versão do aplicativo

O workflow define automaticamente `versionCode` e `versionName` a cada execução. Use sempre a mesma chave de assinatura criada para esta aplicação.

## Atualização OTA do aplicativo instalado

O plugin nativo `OtaUpdaterPlugin` busca o manifesto em
`https://oficiodomotor.pages.dev/ota/android/latest.json` e só aceita o
pacote se ele vier do mesmo host (`oficiodomotor.pages.dev`), com o
SHA-256 conferindo. O `bundle.zip` e o `latest.json` são gerados a cada
`npm run build` por `scripts/gerar-ota-android.mjs` a partir do `dist/`,
então o Cloudflare Pages os publica junto com o site, sem depender do
workflow do GitHub Pages. Os vídeos promocionais da landing
(`*.mp4`) ficam fora do pacote: somam ~25 MB e estourariam o limite de
25 MiB por arquivo do Cloudflare Pages.

Aplicativos instalados de versões anteriores buscam o manifesto no
endereço antigo (`oficiodomotor.github.io`), que saiu do ar: para esses,
só um APK novo corrige o endereço. Depois de instalar o APK novo, as
atualizações seguintes voltam a chegar por OTA a cada publicação do site.
