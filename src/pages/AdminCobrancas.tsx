import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import {
  argumentosPaginacao,
  normalizarMeta,
  type MetaPaginacaoAdmin,
  type ResultadoListaAdmin,
} from '../lib/adminPaginacao'
import AdminPaginacao, { usePaginacaoAdmin } from './AdminPaginacao'

type Pagamento = {
  id: string; oficina_id: string; plano: string; valor: number; status: string; criado_em: string
  confirmado_em: string | null; novo_vencimento: string | null; motivo_rejeicao: string | null
  provedor: string; oficinas: { nome: string } | null
}
type Plano = { plano: string; preco: number }

const dinheiro = (n: number) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export default function AdminCobrancas() {
  const [pagamentos, setPagamentos] = useState<Pagamento[]>([])
  const [precos, setPrecos] = useState<Record<string, string>>({})
  const [precosOriginais, setPrecosOriginais] = useState<Record<string, string>>({})
  const [carregando, setCarregando] = useState(true)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [meta, setMeta] = useState<MetaPaginacaoAdmin | null>(null)
  const paginacao = usePaginacaoAdmin()
  const estadoPaginacao = paginacao.estado
  const sequencia = useRef(0)

  const carregar = useCallback(async () => {
    const atual = ++sequencia.current
    setCarregando(true); setErro('')
    const [h, p] = await Promise.all([
      supabase.rpc('admin_listar_pagamentos', argumentosPaginacao(estadoPaginacao)) as unknown as Promise<ResultadoListaAdmin<Pagamento>>,
      supabase.from('planos_cobranca').select('plano,preco').order('plano'),
    ])
    if (atual !== sequencia.current) return
    if (h.error || p.error) setErro('Não foi possível carregar o painel de cobrança. ' + (h.error?.message || p.error?.message))
    else {
      const lista = h.data ?? []
      setPagamentos(lista)
      setMeta(normalizarMeta(h.meta, estadoPaginacao, lista.length))
      const precosCarregados = Object.fromEntries(((p.data ?? []) as Plano[]).map(v => [v.plano, String(v.preco)]))
      setPrecos(precosCarregados)
      setPrecosOriginais(precosCarregados)
    }
    setCarregando(false)
  }, [estadoPaginacao])

  useEffect(() => { void carregar() }, [carregar])

  async function salvarPrecos() {
    if (!Number.isFinite(Number(precos.basico)) || Number(precos.basico) <= 0 ||
        !Number.isFinite(Number(precos.completo)) || Number(precos.completo) <= 0) {
      setErro('Informe preços válidos e maiores que zero para os dois planos.')
      return
    }
    const alterados = (['basico', 'completo'] as const).filter(
      plano => Number(precos[plano]) !== Number(precosOriginais[plano]),
    )
    if (!alterados.length) {
      setErro('')
      setAviso('Nenhum preço foi alterado.')
      return
    }
    const resumo = alterados.map(plano =>
      `${plano === 'completo' ? 'Completo' : 'Básico'}: ${dinheiro(Number(precosOriginais[plano]))} → ${dinheiro(Number(precos[plano]))}`,
    ).join('\n')
    if (!window.confirm(`Confirmar a alteração de preço?\n\n${resumo}\n\nOs novos valores valem para as próximas cobranças geradas.`)) return
    setOcupado(true); setErro(''); setAviso('')
    for (const plano of alterados) {
      const { error } = await supabase.from('planos_cobranca').update({ preco: Number(precos[plano]) }).eq('plano', plano)
      if (error) {
        setOcupado(false)
        setErro('Não foi possível salvar os preços: ' + error.message)
        await carregar()
        return
      }
    }
    setOcupado(false)
    setAviso('Preços atualizados.')
    await carregar()
  }

  const status = (p: Pagamento) => p.status === 'confirmado' ? 'Confirmado' : p.status === 'aguardando_pagamento' ? 'Aguardando Pix' : p.status === 'expirado' ? 'Expirado' : p.status === 'cancelado' ? 'Cancelado' : p.status

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-white/10 bg-[#101925] p-5">
        <h2 className="text-lg font-bold">Configuração comercial</h2>
        <p className="mt-1 text-sm text-slate-400">Gerencie os valores dos planos. Os pagamentos são processados exclusivamente pelo Asaas.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-slate-300">Plano Básico (R$ / mês)
            <input type="number" min="0.01" step="0.01" value={precos.basico ?? ''} onChange={e => setPrecos(v => ({ ...v, basico: e.target.value }))} className="mt-1 w-full rounded-lg border border-white/10 bg-[#090f17] p-3 text-white" />
          </label>
          <label className="text-sm text-slate-300">Plano Completo (R$ / mês)
            <input type="number" min="0.01" step="0.01" value={precos.completo ?? ''} onChange={e => setPrecos(v => ({ ...v, completo: e.target.value }))} className="mt-1 w-full rounded-lg border border-white/10 bg-[#090f17] p-3 text-white" />
          </label>
        </div>
        <button disabled={ocupado} onClick={() => void salvarPrecos()} className="mt-4 rounded-lg bg-orange-500 px-5 py-3 font-bold text-slate-950 disabled:opacity-50">{ocupado ? 'Salvando...' : 'Salvar preços'}</button>
      </section>

      {erro && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">{erro}</p>}
      {aviso && <p role="status" className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-300">{aviso}</p>}

      <section className="overflow-hidden rounded-2xl border border-white/10 bg-[#101925]">
        <div className="flex items-center justify-between border-b border-white/10 p-5">
          <div><h2 className="text-lg font-bold">Pagamentos Asaas</h2><p className="mt-1 text-sm text-slate-400">A confirmação é recebida automaticamente pelo webhook do Asaas.</p></div>
          <button onClick={() => void carregar()} disabled={carregando} className="rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-300">Atualizar</button>
        </div>
        <div className="border-b border-white/10 p-5">
          <AdminPaginacao id="admin-pagamentos" rotuloBusca="Buscar pagamento" placeholder="Oficina, plano ou status (ex.: completo, confirmado)..." ajuda="A busca no servidor cobre nome da oficina, plano, status e provedor do pagamento." paginacao={paginacao} meta={meta} carregando={carregando} />
        </div>
        {carregando ? <p role="status" aria-live="polite" className="p-8 text-center text-slate-400">Carregando pagamentos...</p> : pagamentos.length === 0 ? <p className="p-8 text-center text-slate-400">{estadoPaginacao.busca ? 'Nenhum pagamento encontrado para esta busca.' : 'Nenhum pagamento registrado.'}</p> : (
          <div className="divide-y divide-white/10">
            {pagamentos.map(p => <article key={p.id} className="space-y-2 p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><h3 className="font-bold text-white">{p.oficinas?.nome ?? 'Oficina'} · {p.plano === 'completo' ? 'Completo' : 'Básico'}</h3><p className="mt-1 text-sm text-slate-400">{dinheiro(Number(p.valor))} · {new Date(p.criado_em).toLocaleString('pt-BR')}</p></div>
                <span className="rounded-full bg-white/10 px-3 py-1 text-xs text-slate-200">{status(p)}</span>
              </div>
              {p.provedor !== 'asaas' && <p className="text-xs text-amber-300">Registro legado de outro fluxo de pagamento.</p>}
              {p.novo_vencimento && <p className="text-sm text-slate-400">Vencimento aplicado: {new Date(p.novo_vencimento + 'T12:00:00').toLocaleDateString('pt-BR')}</p>}
            </article>)}
          </div>
        )}
      </section>
    </div>
  )
}
