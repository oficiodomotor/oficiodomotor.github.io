import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'br.com.oficiodomotor.gestao',
  appName: 'Ofício do Motor',
  webDir: 'dist',
  server: {
    // Origem do WebView Android: precisa ser uma plataforma Web autorizada
    // no Appwrite. O site atual é oficiodomotor.pages.dev; o hostname antigo
    // (github.io) deixou de ser plataforma e o login falhava com
    // general_unknown_origin / Failed to fetch.
    hostname: 'oficiodomotor.pages.dev',
    // Permite que o desafio do Turnstile carregue dentro do WebView do Android.
    allowNavigation: ['challenges.cloudflare.com'],
  },
  android: {
    backgroundColor: '#0b1016',
  },
}

export default config
