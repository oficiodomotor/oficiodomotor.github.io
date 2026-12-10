import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { supabase } from '../lib/supabase'
import {
  chaveDispensaOnboarding,
  onboardingConcluido,
  passosOnboarding,
  type EstadoOnboarding,
} from '../lib/dadosOficina'

/**
 * Primeiros passos da oficina nova. Derivado do que já existe (perfil +
 * contagens de clientes/veículos/OS); dispensa fica no aparelho
 * (localStorage por oficina). Não bloqueia o uso de nenhuma tela.
 */
export default function ChecklistOnboarding() {
  const { perfil } = useAuth()
  const [estado, setEstado] = useState<EstadoOnboarding | null>(null)
  const [dispensado, setDispensado] = useState(false)

  const oficinaId = perfil?.oficina.id
  const ehDono = perfil?.papel === 'dono'

  useEffect(() => {
    if (!oficinaId || !ehDono || !perfil) return
    try {
      if (localStorage.getItem(chaveDispensaOnboarding(oficinaId))) {
        setDispensado(true)
        return
      }
    } catch { /* armazenamento indisponível: mostra o checklist */ }
    let ativo = true
    ;(async () => {
      try {
        const [clientes, veiculos, ordens] = await Promise.all([
          supabase.from('clientes').select('id'),
          supabase.from('motos').select('id'),
          supabase.from('ordens_servico').select('status'),
        ])
        if (!ativo) return
        if (clientes.error || veiculos.error || ordens.error) return
        const statusOrdens = ((ordens.data ?? []) as { status: string }[]).map((o) => o.status)
        setEstado({
          dadosOficinaCompletos: Boolean(perfil.oficina.telefone?.trim() && perfil.oficina.endereco?.trim()),
          temCliente: (clientes.data ?? []).length > 0,
          temVeiculo: (veiculos.data ?? []).length > 0,
          temOrdemServico: statusOrdens.length > 0,
          // OS que saiu do rascunho de orçamento já passou pelo link de aprovação.
          enviouOrcamento: statusOrdens.some((s) => s !== 'orcamento'),
        })
      } catch { /* checklist é opcional: falha silenciosa, sem bloquear o painel */ }
    })()
    return () => { ativo = false }
  }, [oficinaId, ehDono, perfil])

  if (!ehDono || dispensado || !estado || onboardingConcluido(estado)) return null

  const passos = passosOnboarding(estado)
  const feitos = passos.filter((p) => p.concluido).length

  function dispensar() {
    if (oficinaId) {
      try { localStorage.setItem(chaveDispensaOnboarding(oficinaId), '1') } catch { /* ok */ }
    }
    setDispensado(true)
  }

  return (
    <section aria-label="Primeiros passos" className="rounded-xl bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-gray-800">Primeiros passos</h2>
          <p className="mt-1 text-sm text-gray-600">
            {feitos} de {passos.length} concluídos. Faça no seu ritmo — nada fica bloqueado.
          </p>
        </div>
        <button
          type="button"
          onClick={dispensar}
          className="rounded-lg bg-gray-200 px-3 py-2 text-sm font-medium text-gray-800"
        >
          Dispensar
        </button>
      </div>
      <ol className="mt-3 space-y-2">
        {passos.map((passo) => (
          <li key={passo.id} className="flex items-start gap-3 rounded-lg border border-gray-200 p-3">
            <span aria-hidden="true" className={passo.concluido ? 'text-green-600' : 'text-gray-400'}>
              {passo.concluido ? '✓' : '○'}
            </span>
            <div className="flex-1">
              <p className={`font-medium ${passo.concluido ? 'text-gray-500 line-through' : 'text-gray-800'}`}>
                {passo.titulo}
              </p>
              {!passo.concluido && <p className="text-sm text-gray-600">{passo.descricao}</p>}
            </div>
            {!passo.concluido && (
              <Link to={passo.destino} className="rounded-lg bg-orange-500 px-3 py-2 text-sm font-semibold text-white hover:bg-orange-600">
                Fazer
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
