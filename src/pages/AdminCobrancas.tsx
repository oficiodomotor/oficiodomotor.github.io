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
type LembreteCobranca = {
  oficina_id: string; oficina_nome: string; plano: string | null; tipo: string; janela: string
  dias_para_referencia: number; data_referencia: string; assunto: string; texto: string
  chave_antiduplicacao: string | null; email: string | null; telefone: string | null
}
type MetaLembretes = { hoje: string; envio_habilitado: boolean; oficinas_avaliadas: number; elegiveis: number }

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
  const [lembretes, setLembretes] = useState<LembreteCobranca[]>([])
  const [metaLembretes, setMetaLembretes] = useState<MetaLembretes | null>(null)
  const [erroLembretes, setErroLembretes] = useState('')
  const paginacao = usePaginacaoAdmin()
  const estadoPaginacao = paginacao.estado
  const sequencia = useRef(0)

  const carregar = useCallback(async () => {
    const atual = ++sequencia.current
    setCarregando(true); setErro('')
    const [h, p, l] = await Promise.all([
      supabase.rpc('admin_listar_pagamentos', argumentosPaginacao(estadoPaginacao)) as unknown as Promise<ResultadoListaAdmin<Pagamento>>,
      supabase.from('planos_cobranca').select('plano,preco').order('plano'),
      supabase.rpc('admin_listar_lembretes_cobranca') as unknown as Promise<ResultadoListaAdmin<LembreteCobranca>>,
    ])
    if (atual !== sequencia.current) return
    if (l.error) { setErroLembretes('Não foi possível carregar a prévia de lembretes. ' + l.error.message); setLembretes([]); setMetaLembretes(null) }
    else { setErroLembretes(''); setLembretes(l.data ?? []); setMetaLembretes((l.meta as unknown as MetaLembretes) ?? null) }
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

  async function copiarTexto(texto: string) {
    try { await navigator.clipboard.writeText(texto); setAviso('Texto do lembrete copiado. Nenhum envio foi feito.') }
    catch { setErro('Não foi possível copiar automaticamente; selecione o texto manualmente.') }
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

      <section className="rounded-2xl border border-white/10 bg-[#101925] p-5">
        <h2 className="text-lg font-bold">Régua de cobrança — prévia de lembretes</h2>
        <p className="mt-1 text-sm text-slate-400">
          Somente leitura: nenhum lembrete é enviado automaticamente
          {metaLembretes ? ` (envio ${metaLembretes.envio_habilitado ? 'sinalizado, mas ainda sem provedor configurado' : 'desabilitado'}; ${metaLembretes.elegiveis} elegível(is) hoje entre ${metaLembretes.oficinas_avaliadas} oficina(s) avaliada(s))` : ''}.
          Use o texto sugerido apenas se decidir falar com a oficina manualmente.
        </p>
        {erroLembretes && <p role="alert" className="mt-3 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">{erroLembretes}</p>}
        {!erroLembretes && lembretes.length === 0 && <p className="mt-3 text-sm text-slate-400">Nenhuma oficina está em janela de lembrete hoje.</p>}
        <div className="mt-4 space-y-4">
          {lembretes.map(l => <article key={l.chave_antiduplicacao ?? l.oficina_id} className="rounded-xl border border-white/10 bg-[#090f17] p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-bold text-white">{l.oficina_nome}</h3>
                <p className="mt-1 text-sm text-slate-400">
                  {l.tipo === 'teste' ? 'Fim do teste' : 'Vencimento da assinatura'} · {new Date(l.data_referencia + 'T12:00:00').toLocaleDateString('pt-BR')} · janela {l.janela}
                  {l.email ? ` · ${l.email}` : ''}{l.telefone ? ` · ${l.telefone}` : ''}
                </p>
              </div>
              <button onClick={() => void copiarTexto(l.texto)} className="rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-200">Copiar texto</button>
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-200">{l.assunto}</p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-slate-300">{l.texto}</p>
            {l.chave_antiduplicacao && <p className="mt-2 break-all text-xs text-slate-500">Antiduplicação: {l.chave_antiduplicacao}</p>}
          </article>)}
        </div>
      </section>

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
