import type { CameraPhoto, MediaResult } from '@capacitor/camera'

export type ResultadoFotoCamera = CameraPhoto | MediaResult

type ResultadoPendente = { foto: ResultadoFotoCamera | null; erro: string | null }

let resultadoPendente: ResultadoPendente | null = null
const ouvintes = new Set<() => void>()

export function guardarResultadoCamera(foto: ResultadoFotoCamera | null, erro: string | null = null) {
  resultadoPendente = { foto, erro }
  ouvintes.forEach((ouvinte) => ouvinte())
}

export function observarResultadoCamera(ouvinte: () => void) {
  ouvintes.add(ouvinte)
  return () => { ouvintes.delete(ouvinte) }
}

export function existeResultadoCamera() {
  return resultadoPendente !== null
}

export function consumirResultadoCamera() {
  const resultado = resultadoPendente
  resultadoPendente = null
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
