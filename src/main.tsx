import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import { App as CapacitorApp } from '@capacitor/app'
import { guardarResultadoCamera, type ResultadoFotoCamera } from './lib/cameraRestaurada'
import './index.css'
import './oficina.css'
import './cinema.css'
import './premium-polish.css'
import './premium-motion.css'
import App from './App'
import { instalarCapturaErros } from './lib/telemetria'

async function iniciarAplicacao() {
  instalarCapturaErros()
  if (Capacitor.isNativePlatform()) {
    // O Android pode recriar o processo enquanto a câmera está aberta.
    // Registra e aguarda o ouvinte ANTES de montar o React para não perder
    // o appRestoredResult durante a inicialização da WebView.
    try {
      await CapacitorApp.addListener('appRestoredResult', (resultado) => {
        if (resultado.pluginId !== 'Camera' || (resultado.methodName !== 'getPhoto' && resultado.methodName !== 'takePhoto')) return
        const foto = resultado.data as ResultadoFotoCamera | null | undefined
        if (resultado.success && foto) {
          guardarResultadoCamera(foto)
        } else {
          guardarResultadoCamera(null, resultado.error?.message || 'O Android retornou a captura sem os dados da imagem.')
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
