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

type Props = { somenteInterface?: boolean }

function useAtualizador(somenteInterface: boolean) {
  const ehAndroid = Capacitor.getPlatform() === 'android'
  const ehDesktop = typeof window !== 'undefined' && !!window.oficioUpdater
  const [verificando, setVerificando] = useState(false)
  const [status, setStatus] = useState('')

  useEffect(() => {
    if (ehAndroid) {
      if (somenteInterface) return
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
  }, [ehAndroid, ehDesktop, somenteInterface])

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

  return { ehAndroid, ehDesktop, verificando, status, verificar }
}

export function PainelAtualizacao() {
  const { ehAndroid, ehDesktop, verificando, status, verificar } = useAtualizador(true)
  if (!ehAndroid && !ehDesktop) return null

  return (
    <section className="space-y-3 rounded-xl bg-white p-4 shadow">
      <div>
        <h2 className="text-lg font-semibold text-gray-800">Atualizações</h2>
        <p className="mt-1 text-sm text-gray-600">Mantenha o Ofício do Motor atualizado para receber melhorias e correções.</p>
      </div>
      <button
        type="button"
        onClick={() => void verificar()}
        disabled={verificando}
        className="rounded-lg bg-orange-500 px-5 py-3 font-semibold text-white transition hover:bg-orange-600 disabled:opacity-60"
      >
        {verificando ? 'Verificando...' : 'Verificar atualizações'}
      </button>
      {status && <p role="status" aria-live="polite" className="rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-700">{status}</p>}
    </section>
  )
}

export default function AtualizadorApp({ somenteInterface = false }: Props) {
  useAtualizador(somenteInterface)
  return null
}
