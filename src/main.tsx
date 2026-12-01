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

async function iniciarAplicacao() {
  if (Capacitor.isNativePlatform()) {
    // O Android pode recriar o processo enquanto a câmera está aberta.
    // Registra e aguarda o ouvinte ANTES de montar o React para não perder
    // o appRestoredResult durante a inicialização da WebView.
    try {
      await CapacitorApp.addListener('appRestoredResult', (resultado) => {
        if (resultado.pluginId !== 'Camera' || resultado.methodName !== 'getPhoto') return
        if (resultado.success) {
          guardarResultadoCamera(resultado.data as CameraPhoto)
        } else {
          guardarResultadoCamera(null, resultado.error?.message || 'A câmera não conseguiu recuperar a foto capturada.')
        }
      })
    } catch (erro) {
      // Uma falha ao registrar o evento não deve impedir a abertura do aplicativo.
      console.error('Não foi possível preparar a recuperação da câmera:', erro)
    }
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
}

void iniciarAplicacao()
