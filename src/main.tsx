import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import { App as CapacitorApp } from '@capacitor/app'
import type { CameraPhoto } from '@capacitor/camera'
import { guardarResultadoCamera } from './lib/cameraRestaurada'
import './index.css'
import './oficina.css'
import './cinema.css'
import App from './App'

if (Capacitor.isNativePlatform()) {
  // Recupera o resultado da câmera quando o Android encerra o app para abrir a câmera.
  void CapacitorApp.addListener('appRestoredResult', (resultado) => {
    if (resultado.pluginId !== 'Camera' || resultado.methodName !== 'getPhoto') return
    if (resultado.success) {
      guardarResultadoCamera(resultado.data as CameraPhoto)
    } else {
      guardarResultadoCamera(null, resultado.error?.message || 'A câmera não conseguiu recuperar a foto capturada.')
    }
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// PWA: registra o service worker só no site publicado (não no `npm run dev`).
if (!Capacitor.isNativePlatform() && import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}