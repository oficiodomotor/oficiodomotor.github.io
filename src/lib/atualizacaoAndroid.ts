import { Capacitor, registerPlugin } from '@capacitor/core'

type OtaResult = {
  updated: boolean
  path?: string
  version?: string
  message?: string
}

const OtaUpdater = registerPlugin<{ installLatest: () => Promise<OtaResult> }>('OtaUpdater')
const WebView = registerPlugin<{
  setServerBasePath: (options: { path: string }) => Promise<void>
  persistServerBasePath: () => Promise<void>
}>('WebView')

export async function verificarAtualizacaoAndroid(): Promise<OtaResult> {
  if (Capacitor.getPlatform() !== 'android') return { updated: false }
  const result = await OtaUpdater.installLatest()
  if (result.updated && result.path) {
    await WebView.setServerBasePath({ path: result.path })
    await WebView.persistServerBasePath()
    window.location.reload()
  }
  return result
}
