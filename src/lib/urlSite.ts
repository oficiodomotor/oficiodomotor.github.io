import { Capacitor } from '@capacitor/core'

// Endereço público do sistema, usado nos links de orçamento enviados ao cliente.
// No site (http/https) usa o próprio endereço. No app instalado (app://) usa o site publicado.
const SITE_PUBLICO = (import.meta.env.VITE_URL_PUBLICA as string | undefined) ?? 'https://oficiodomotor.pages.dev'

export function urlRedirecionamentoAuth(): string {
  return SITE_PUBLICO.replace(/\/$/, '') + '/'
}

export function urlSite(): string {
  if (window.location.protocol.startsWith('http')) return `${window.location.origin}${import.meta.env.BASE_URL}`
  return SITE_PUBLICO.replace(/\/$/, '') + '/'
}

// Página de downloads do app desktop (instaladores anexados nas Releases do GitHub).
export const URL_DOWNLOAD = 'https://github.com/oficiodomotor/oficiodomotor.github.io/releases/latest'

// Detecta o app nativo pelo runtime do Capacitor. O WebView Android também pode usar HTTPS.
export const noSite = !Capacitor.isNativePlatform()

// Link direto do instalador da Release mais recente (baixa na hora, sem abrir a página do GitHub).
// Procura o arquivo pelo final do nome, então continua valendo quando a versão muda.
const API_RELEASE = 'https://api.github.com/repos/oficiodomotor/oficiodomotor.github.io/releases/latest'

export function escolherAssetInstalador(
  assets: { name: string; browser_download_url: string }[] | undefined,
  sufixo: string
): string | null {
  return assets?.find((a) => a.name.endsWith(sufixo))?.browser_download_url ?? null
}

// Uma única consulta por sessão: a tela resolve o link ao abrir e o clique
// reaproveita a mesma promessa, então o download começa direto no arquivo.
const cacheInstalador = new Map<string, Promise<string | null>>()

export function urlInstalador(sufixo: string): Promise<string | null> {
  let pendente = cacheInstalador.get(sufixo)
  if (!pendente) {
    pendente = (async () => {
      try {
        const r = await fetch(API_RELEASE, { headers: { Accept: 'application/vnd.github+json' } })
        if (!r.ok) return null
        const dados = (await r.json()) as { assets?: { name: string; browser_download_url: string }[] }
        return escolherAssetInstalador(dados.assets, sufixo)
      } catch {
        return null
      }
    })()
    cacheInstalador.set(sufixo, pendente)
  }
  return pendente
}

// Download público do APK. Por padrão fica em /downloads do site publicado;
// VITE_URL_APK_ANDROID permite apontar para outro hospedeiro público quando o
// site mudar de domínio (o APK passa do limite de arquivo do Cloudflare Pages
// e a release do repositório privado não é baixável anonimamente).
export const URL_APK_ANDROID =
  (import.meta.env.VITE_URL_APK_ANDROID as string | undefined) ??
  `${SITE_PUBLICO.replace(/\/$/, '')}/downloads/OficioDoMotor.apk`
