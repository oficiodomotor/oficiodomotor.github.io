import type { CameraPhoto, MediaResult } from '@capacitor/camera'

export type ResultadoFotoCamera = CameraPhoto | MediaResult

type ResultadoPendente = { foto: ResultadoFotoCamera | null; erro: string | null }

const CHAVE_RESULTADO_RESTAURADO = 'oficio:camera:resultado-restaurado'
let resultadoPendente: ResultadoPendente | null = null
const ouvintes = new Set<() => void>()

function lerResultadoPersistido(): ResultadoPendente | null {
  try {
    const valor = localStorage.getItem(CHAVE_RESULTADO_RESTAURADO)
    if (!valor) return null
    const resultado = JSON.parse(valor) as ResultadoPendente
    if (!resultado || (resultado.foto == null && !resultado.erro)) return null
    return resultado
  } catch {
    return null
  }
}

export function guardarResultadoCamera(foto: ResultadoFotoCamera | null, erro: string | null = null) {
  resultadoPendente = { foto, erro }
  try {
    const serializado = JSON.stringify(resultadoPendente)
    // O resultado URI contém apenas caminhos curtos; evita persistir imagens base64 grandes.
    if (serializado.length <= 180_000) localStorage.setItem(CHAVE_RESULTADO_RESTAURADO, serializado)
    else localStorage.removeItem(CHAVE_RESULTADO_RESTAURADO)
  } catch {
    // A recuperação em memória continua disponível se o armazenamento local falhar.
  }
  ouvintes.forEach((ouvinte) => ouvinte())
}

export function observarResultadoCamera(ouvinte: () => void) {
  ouvintes.add(ouvinte)
  return () => { ouvintes.delete(ouvinte) }
}

export function existeResultadoCamera() {
  return resultadoPendente !== null || lerResultadoPersistido() !== null
}

export function consumirResultadoCamera() {
  const resultado = resultadoPendente ?? lerResultadoPersistido()
  resultadoPendente = null
  try {
    localStorage.removeItem(CHAVE_RESULTADO_RESTAURADO)
  } catch {
    // A recuperação já foi entregue à tela; falha ao limpar não deve interrompê-la.
  }
  return resultado
}

// Registra que a captura terminou, mesmo quando foi cancelada ou restaurada.
// O atualizador usa esta marca para não recarregar a WebView logo após a câmera.
export function registrarConclusaoCamera() {
  try {
    const chave = 'oficio:camera:last-activity'
    const anterior = Number(localStorage.getItem(chave)) || 0
    localStorage.setItem(chave, String(Math.max(Date.now(), anterior + 1)))
  } catch {
    // A captura não deve falhar por indisponibilidade do armazenamento local.
  }
}
