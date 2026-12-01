import type { CameraPhoto } from '@capacitor/camera'

type ResultadoPendente = { foto: CameraPhoto | null; erro: string | null }

let resultadoPendente: ResultadoPendente | null = null
const ouvintes = new Set<() => void>()

export function guardarResultadoCamera(foto: CameraPhoto | null, erro: string | null = null) {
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
