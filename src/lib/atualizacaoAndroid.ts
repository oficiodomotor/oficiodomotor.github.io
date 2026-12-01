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

  const atividadeCameraAoIniciar = localStorage.getItem('oficio:camera:last-activity') || ''
  const cameraAtivaOuUsadaDuranteVerificacao = () =>
    Boolean(localStorage.getItem('oficio:camera:os-id'))
    || (localStorage.getItem('oficio:camera:last-activity') || '') !== atividadeCameraAoIniciar

  // O Android pode recriar o processo enquanto a câmera está aberta.
  // Aplicar um pacote OTA nesse momento recarrega o WebView e interrompe
  // a recuperação/envio da foto. Adia a atualização até a captura terminar.
  const osIdCameraPendente = localStorage.getItem('oficio:camera:os-id')
  if (osIdCameraPendente) {
    const agora = Date.now()
    const inicioInformado = Number(localStorage.getItem('oficio:camera:started-at'))
    if (!Number.isFinite(inicioInformado) || inicioInformado <= 0) {
      localStorage.setItem('oficio:camera:started-at', String(agora))
      return { updated: false, message: 'Atualização adiada para concluir a foto.' }
    }
    if (agora - inicioInformado < 15 * 60 * 1000) {
      return { updated: false, message: 'Atualização adiada para concluir a foto.' }
    }
    // Remove um marcador abandonado por uma captura interrompida há mais de 15 minutos.
    localStorage.removeItem('oficio:camera:os-id')
    localStorage.removeItem('oficio:camera:started-at')
  }

  const result = await OtaUpdater.installLatest()
  if (result.updated && result.path) {
    // Além da câmera ainda aberta, detecta uma captura que começou e terminou
    // enquanto o pacote era baixado. Assim o OTA não recarrega a tela logo após a foto.
    if (cameraAtivaOuUsadaDuranteVerificacao()) {
      return { updated: false, message: 'Atualização adiada para não interromper a captura da foto.' }
    }
    await WebView.setServerBasePath({ path: result.path })
    await WebView.persistServerBasePath()
    if (cameraAtivaOuUsadaDuranteVerificacao()) {
      return { updated: false, message: 'Atualização preparada; será aplicada depois da captura.' }
    }
    window.location.reload()
  }
  return result
}
