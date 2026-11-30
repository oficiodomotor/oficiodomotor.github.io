import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { verificarAtualizacaoAndroid } from '../lib/atualizacaoAndroid'

declare global {
  interface Window {
    oficioUpdater?: {
      checkForUpdates: () => Promise<{ ok: boolean; updated?: boolean; message: string }>
      onStatus: (callback: (status: { message: string; type: string }) => void) => () => void
    }
  }
}

export default function AtualizadorApp() {
  const ehAndroid = Capacitor.getPlatform() === 'android'
  const ehDesktop = typeof window !== 'undefined' && !!window.oficioUpdater
  const [verificando, setVerificando] = useState(false)
  const [status, setStatus] = useState('')

  useEffect(() => {
    if (ehAndroid) {
      let ativo = true
      verificarAtualizacaoAndroid().then((result) => {
        if (ativo) setStatus(result.message || (result.updated ? 'Atualização aplicada.' : 'Aplicativo verificado.'))
      }).catch((error) => {
        if (ativo) setStatus(error instanceof Error ? error.message : 'Não foi possível verificar atualizações.')
      })
      return () => { ativo = false }
    }
    if (ehDesktop && window.oficioUpdater) {
      return window.oficioUpdater.onStatus((update) => setStatus(update.message))
    }
  }, [ehAndroid, ehDesktop])

  async function verificar() {
    setVerificando(true)
    setStatus('Verificando atualizações...')
    try {
      if (ehAndroid) {
        const result = await verificarAtualizacaoAndroid()
        setStatus(result.message || (result.updated ? 'Atualização aplicada.' : 'O aplicativo já está atualizado.'))
      } else if (window.oficioUpdater) {
        const result = await window.oficioUpdater.checkForUpdates()
        setStatus(result.message)
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Não foi possível verificar atualizações.')
    } finally {
      setVerificando(false)
    }
  }

  if (!ehAndroid && !ehDesktop) return null

  return (
    <div className="fixed bottom-24 right-3 z-[60] flex max-w-[calc(100vw-1.5rem)] flex-col items-end gap-2 md:bottom-4">
      {status && <span role="status" className="max-w-full rounded-lg bg-[#17212d] px-3 py-2 text-right text-xs text-gray-200 shadow-lg">{status}</span>}
      <button
        type="button"
        onClick={verificar}
        disabled={verificando}
        className="rounded-lg border border-orange-500/70 bg-[#101820] px-3 py-2 text-xs font-semibold text-orange-300 shadow-lg transition hover:bg-orange-500/10 disabled:opacity-50"
      >
        {verificando ? 'Verificando...' : 'Verificar atualizações'}
      </button>
    </div>
  )
}
