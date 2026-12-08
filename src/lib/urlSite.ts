import { Capacitor } from '@capacitor/core'

// Endereço público do sistema, usado nos links de orçamento enviados ao cliente.
// No site (http/https) usa o próprio endereço. No app instalado (app://) usa o site publicado.
const SITE_PUBLICO = (import.meta.env.VITE_URL_PUBLICA as string | undefined) ?? 'https://oficiodomotor.github.io'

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

export async function urlInstalador(sufixo: string): Promise<string | null> {
  try {
    const r = await fetch(API_RELEASE, { headers: { Accept: 'application/vnd.github+json' } })
    if (!r.ok) return null
    const dados = (await r.json()) as { assets?: { name: string; browser_download_url: string }[] }
    return dados.assets?.find((a) => a.name.endsWith(sufixo))?.browser_download_url ?? null
  } catch {
    return null
  }
}

// Resolve the APK from the stable release to avoid stale asset URLs after replacement.
const API_RELEASE_ANDROID = 'https://api.github.com/repositories/1468219536/releases/tags/android-latest'
const URL_APK_ANDROID_FALLBACK = 'https://github.com/oficiodomotor/oficiomotor.github.io/releases/download/android-latest/OficioDoMotor.apk'

export async function urlApkAndroid(): Promise<string> {
  if (import.meta.env.MODE === 'test') return URL_APK_ANDROID_FALLBACK
  try {
    const r = await fetch(API_RELEASE_ANDROID, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' })
    if (!r.ok) return URL_APK_ANDROID_FALLBACK
    const dados = (await r.json()) as { tag_name?: string; assets?: { name: string; state?: string; browser_download_url: string }[] }
    const apk = dados.tag_name === 'android-latest'
      ? dados.assets?.find((asset) => asset.name === 'OficioDoMotor.apk' && asset.state === 'uploaded')
      : undefined
    return apk?.browser_download_url ?? URL_APK_ANDROID_FALLBACK
  } catch {
    return URL_APK_ANDROID_FALLBACK
  }
}
