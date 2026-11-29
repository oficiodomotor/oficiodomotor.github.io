import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { formatarMoeda, lerNumeroEstrito, mensagemErro } from '../lib/formatos'
import { dataBR, hojeISO } from '../lib/lembretes'

type Mov = {
  id: string
  tipo: 'entrada' | 'saida'
  descricao: string
  valor: number
  data: string
  pago: boolean
  os_id: string | null
}
type Filtro = 'todos' | 'entrada' | 'saida' | 'pendente'

const pad = (n: number) => String(n).padStart(2, '0')
function limitesDoMes(mes: string) {
  const [a, m] = mes.split('-').map(Number)
  const prox = m === 12 ? `${a + 1}-01-01` : `${a}-${pad(m + 1)}-01`
  return { inicio: `${mes}-01`, fim: prox }
}
function somarMes(mes: string, delta: number) {
  const [a, m] = mes.split('-').map(Number)
  const d = new Date(a, m - 1 + delta, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}
const nomeMes = (mes: string) => {
  const [a, m] = mes.split('-').map(Number)
  return new Date(a, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
}
const soma = (l: Mov[]) => l.reduce((s, x) => s + Number(x.valor), 0)
const vazio = { tipo: 'saida' as 'entrada' | 'saida', descricao: '', valor: '', data: '', pago: true }
const cardClass = 'rounded-2xl border border-slate-700/70 bg-[#151d27] shadow-xl shadow-black/10'
const botaoSecundario = 'inline-flex items-center justify-center rounded-xl border border-slate-700 bg-[#1b2531] px-3 py-2 text-sm font-semibold text-slate-200 transition hover:bg-[#263342] disabled:cursor-not-allowed disabled:opacity-50'
const campoClass = 'mt-1 w-full rounded-xl border border-slate-700 bg-[#0e151d] px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/15'
function csv(valor: string | number) {
  return `"${String(valor).replace(/"/g, '""')}"`
}

export default function Financeiro() {
  const [mes, setMes] = useState(() => hojeISO().slice(0, 7))
  const [lista, setLista] = useState<Mov[]>([])
  const [receber, setReceber] = useState<Mov[]>([])
  const [pagar, setPagar] = useState<Mov[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [aberto, setAberto] = useState(false)
  const [f, setF] = useState(vazio)
  const [salvando, setSalvando] = useState(false)
  const [acaoId, setAcaoId] = useState<string | null>(null)
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [busca, setBusca] = useState('')
  const [mostrarTodasPendencias, setMostrarTodasPendencias] = useState(false)

  const carregar = useCallback(async () => {
    setErro('')
    setCarregando(true)
    try {
      const { inicio, fim } = limitesDoMes(mes)
      const cols = 'id, tipo, descricao, valor, data, pago, os_id'
      const [movimentos, aReceber, aPagar] = await Promise.all([
        supabase.from('financeiro').select(cols).gte('data', inicio).lt('data', fim).order('data', { ascending: false }).order('criado_em', { ascending: false }),
        supabase.from('financeiro').select(cols).eq('tipo', 'entrada').eq('pago', false).order('data'),
        supabase.from('financeiro').select(cols).eq('tipo', 'saida').eq('pago', false).order('data'),
      ])
      if (movimentos.error) setErro(mensagemErro(movimentos.error))
      else setLista((movimentos.data ?? []) as Mov[])
      if (aReceber.error) setErro((anterior) => anterior || mensagemErro(aReceber.error))
      else setReceber((aReceber.data ?? []) as Mov[])
      if (aPagar.error) setErro((anterior) => anterior || mensagemErro(aPagar.error))
      else setPagar((aPagar.data ?? []) as Mov[])
    } catch {
      setErro('Não foi possível carregar o financeiro. Confira sua conexão e tente novamente.')
    } finally {
      setCarregando(false)
    }
  }, [mes])

  useEffect(() => { void carregar() }, [carregar])

  async function salvar(e: FormEvent) {
    e.preventDefault()
    setErro('')
    const valor = lerNumeroEstrito(f.valor)
    if (!f.descricao.trim()) return setErro('Informe a descrição do lançamento.')
    if (valor === null || valor <= 0) return setErro('Informe um valor maior que zero.')
    setSalvando(true)
    try {
      const { error } = await supabase.from('financeiro').insert({
        tipo: f.tipo, descricao: f.descricao.trim(), valor, data: f.data || hojeISO(), pago: f.pago,
      })
      if (error) {
        setErro(mensagemErro(error))
        return
      }
      setAberto(false)
      setF(vazio)
      await carregar()
    } catch {
      setErro('Não foi possível salvar o lançamento. Tente novamente.')
    } finally {
      setSalvando(false)
    }
  }

  async function alternarPago(m: Mov) {
    setErro('')
    setAcaoId(m.id)
    try {
      const { error } = await supabase.from('financeiro').update({ pago: !m.pago }).eq('id', m.id)
      if (error) setErro(mensagemErro(error))
      else await carregar()
    } catch {
      setErro('Não foi possível atualizar o status deste lançamento.')
    } finally {
      setAcaoId(null)
    }
  }

  async function remover(m: Mov) {
    if (!window.confirm(`Apagar "${m.descricao}" do financeiro?`)) return
    setErro('')
    setAcaoId(m.id)
    try {
      const { error } = await supabase.from('financeiro').delete().eq('id', m.id)
      if (error) setErro(mensagemErro(error))
      else await carregar()
    } catch {
      setErro('Não foi possível apagar este lançamento.')
    } finally {
      setAcaoId(null)
    }
  }

  const resumo = useMemo(() => {
    const entradas = soma(lista.filter((m) => m.tipo === 'entrada' && m.pago))
    const saidas = soma(lista.filter((m) => m.tipo === 'saida' && m.pago))
    const aReceberMes = soma(lista.filter((m) => m.tipo === 'entrada' && !m.pago))
    const aPagarMes = soma(lista.filter((m) => m.tipo === 'saida' && !m.pago))
    const saldo = entradas - saidas
    const previsto = saldo + aReceberMes - aPagarMes
    const semanas = Array.from({ length: 5 }, (_, i) => {
      const daSemana = lista.filter((m) => Math.min(4, Math.floor((Number(m.data.slice(8, 10)) - 1) / 7)) === i && m.pago)
      return {
        nome: `Sem. ${i + 1}`,
        entradas: soma(daSemana.filter((m) => m.tipo === 'entrada')),
        saidas: soma(daSemana.filter((m) => m.tipo === 'saida')),
      }
    })
    const escala = Math.max(1, ...semanas.flatMap((s) => [s.entradas, s.saidas]))
    return { entradas, saidas, saldo, previsto, semanas, escala }
  }, [lista])

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLocaleLowerCase('pt-BR')
    return lista.filter((m) => {
      if (filtro === 'entrada' && m.tipo !== 'entrada') return false
      if (filtro === 'saida' && m.tipo !== 'saida') return false
      if (filtro === 'pendente' && m.pago) return false
      if (termo && !m.descricao.toLocaleLowerCase('pt-BR').includes(termo)) return false
      return true
    })
  }, [lista, filtro, busca])

  const pendencias = useMemo(() => [...receber, ...pagar].sort((a, b) => a.data.localeCompare(b.data)), [receber, pagar])

  function exportarCsv() {
    if (!lista.length) {
      setErro('Não há lançamentos neste mês para exportar.')
      return
    }
    const linhas = [
      ['Data', 'Tipo', 'Descrição', 'Valor (R$)', 'Status', 'Origem'],
      ...lista.map((m) => [
        m.data, m.tipo === 'entrada' ? 'Entrada' : 'Saída', m.descricao,
        Number(m.valor).toFixed(2).replace('.', ','),
        m.pago ? (m.tipo === 'entrada' ? 'Recebido' : 'Pago') : (m.tipo === 'entrada' ? 'A receber' : 'A pagar'),
        m.os_id ? 'Ordem de serviço' : 'Lançamento manual',
      ]),
    ]
    const conteudo = String.fromCharCode(0xfeff) + linhas.map((linha) => linha.map(csv).join(';')).join(String.fromCharCode(13, 10))
    const arquivo = new Blob([conteudo], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(arquivo)
    const link = document.createElement('a')
    link.href = url
    link.download = `financeiro-oficio-do-motor-${mes}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const filtros: { id: Filtro; label: string; quantidade: number }[] = [
    { id: 'todos', label: 'Todos', quantidade: lista.length },
    { id: 'entrada', label: 'Entradas', quantidade: lista.filter((m) => m.tipo === 'entrada').length },
    { id: 'saida', label: 'Saídas', quantidade: lista.filter((m) => m.tipo === 'saida').length },
    { id: 'pendente', label: 'Pendentes', quantidade: lista.filter((m) => !m.pago).length },
  ]
  const indicadores = [
    { titulo: 'Entradas recebidas', valor: formatarMoeda(resumo.entradas), nota: 'Dinheiro que já entrou', cor: 'text-emerald-300', simbolo: '↗' },
    { titulo: 'Saídas pagas', valor: formatarMoeda(resumo.saidas), nota: 'Despesas já quitadas', cor: 'text-rose-300', simbolo: '↘' },
    { titulo: 'Saldo realizado', valor: formatarMoeda(resumo.saldo), nota: 'Recebido menos pago', cor: resumo.saldo < 0 ? 'text-rose-300' : 'text-amber-300', simbolo: '=' },
    { titulo: 'Saldo previsto', valor: formatarMoeda(resumo.previsto), nota: 'Inclui pendências do mês', cor: resumo.previsto < 0 ? 'text-rose-300' : 'text-sky-300', simbolo: '◷' },
  ]

  return (
    <div className="space-y-6 pb-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-[11px] font-bold tracking-[0.16em] text-amber-300">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />PLANO COMPLETO
          </div>
          <h1 className="text-3xl font-extrabold text-slate-100">Financeiro da oficina</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-400">Uma visão clara do dinheiro que entrou, saiu e ainda está por movimentar.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={exportarCsv} disabled={!lista.length || carregando} className={botaoSecundario}>
            <svg viewBox="0 0 24 24" className="mr-2 h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3" strokeLinecap="round" strokeLinejoin="round" /></svg>
            Exportar mês
          </button>
          <button type="button" onClick={() => setAberto((v) => !v)} className="inline-flex items-center justify-center rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-extrabold text-slate-950 shadow-lg shadow-amber-500/15 transition hover:bg-amber-300">
            {aberto ? 'Cancelar' : '+ Novo lançamento'}
          </button>
        </div>
      </header>

      {erro && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">{erro}</p>}

      {aberto && (
        <form onSubmit={salvar} className={`${cardClass} space-y-4 p-4 sm:p-5`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2 className="text-xl font-bold text-slate-100">Novo lançamento</h2><p className="mt-1 text-sm text-slate-400">Registre uma entrada ou uma saída da oficina.</p></div>
            <span className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-400">Movimentação manual</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" onClick={() => setF((atual) => ({ ...atual, tipo: 'entrada' }))} className={`rounded-xl border px-4 py-3 text-left transition ${f.tipo === 'entrada' ? 'border-emerald-400/60 bg-emerald-400/10 text-emerald-200' : 'border-slate-700 bg-[#101720] text-slate-400 hover:bg-[#1c2733]'}`}>
              <span className="block text-xs font-bold uppercase tracking-wider">Entrada</span><span className="mt-1 block text-sm">Dinheiro recebido ou a receber</span>
            </button>
            <button type="button" onClick={() => setF((atual) => ({ ...atual, tipo: 'saida' }))} className={`rounded-xl border px-4 py-3 text-left transition ${f.tipo === 'saida' ? 'border-rose-400/60 bg-rose-400/10 text-rose-200' : 'border-slate-700 bg-[#101720] text-slate-400 hover:bg-[#1c2733]'}`}>
              <span className="block text-xs font-bold uppercase tracking-wider">Saída</span><span className="mt-1 block text-sm">Despesa paga ou a pagar</span>
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-[1.6fr_1fr_1fr]">
            <label className="text-sm font-semibold text-slate-300">Descrição<input className={campoClass} placeholder="Ex.: revisão, compra de peças, aluguel" required value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} /></label>
            <label className="text-sm font-semibold text-slate-300">Valor (R$)<input className={campoClass} inputMode="decimal" placeholder="0,00" required value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} /></label>
            <label className="text-sm font-semibold text-slate-300">Data<input type="date" className={campoClass} value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} /></label>
          </div>
          <div className="flex flex-col gap-3 border-t border-slate-700/70 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex cursor-pointer items-center gap-3 text-sm text-slate-300"><input className="h-4 w-4 accent-amber-400" type="checkbox" checked={f.pago} onChange={(e) => setF({ ...f, pago: e.target.checked })} />{f.tipo === 'entrada' ? 'Este valor já foi recebido' : 'Esta despesa já foi paga'}</label>
            <button className="rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-extrabold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50" disabled={salvando}>{salvando ? 'Salvando...' : 'Salvar lançamento'}</button>
          </div>
        </form>
      )}

      <section className="flex flex-col gap-3 rounded-2xl border border-slate-700/70 bg-[#111923] p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center justify-between gap-3 sm:justify-start">
          <button type="button" className="rounded-xl border border-slate-700 bg-[#1b2531] px-4 py-2 text-lg text-slate-200 transition hover:bg-[#263342]" onClick={() => setMes(somarMes(mes, -1))} aria-label="Mês anterior">‹</button>
          <div className="min-w-36 text-center"><div className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Período analisado</div><div className="mt-1 text-base font-bold capitalize text-slate-100">{nomeMes(mes)}</div></div>
          <button type="button" className="rounded-xl border border-slate-700 bg-[#1b2531] px-4 py-2 text-lg text-slate-200 transition hover:bg-[#263342]" onClick={() => setMes(somarMes(mes, 1))} aria-label="Próximo mês">›</button>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
          <span>{lista.length} lançamento{lista.length === 1 ? '' : 's'} no período</span>
          {carregando && <span className="inline-flex items-center gap-2 text-amber-300"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />Atualizando dados</span>}
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {indicadores.map((item) => (
          <article key={item.titulo} className={`${cardClass} relative overflow-hidden p-4 sm:p-5`}>
            <div className="absolute -right-5 -top-7 h-24 w-24 rounded-full bg-white/[0.025]" />
            <div className="relative flex items-start justify-between gap-3"><div>
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-slate-400">{item.titulo}</p>
              <p className={`mt-3 break-words text-2xl font-extrabold tracking-tight sm:text-[1.7rem] ${item.cor}`}>{item.valor}</p>
              <p className="mt-2 text-xs text-slate-500">{item.nota}</p>
            </div><span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/5 text-lg font-bold ${item.cor}`}>{item.simbolo}</span></div>
          </article>
        ))}
      </section>

      <section className="grid gap-4 xl:grid-cols-[1.35fr_1fr]">
        <article className={`${cardClass} p-4 sm:p-5`}>
          <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-bold text-slate-100">Movimentação do mês</h2><p className="mt-1 text-sm text-slate-400">Compare o que foi recebido e pago em cada semana.</p></div><span className="rounded-full border border-slate-700 px-3 py-1 text-[11px] font-semibold text-slate-400">Valores realizados</span></div>
          <div className="mt-6 flex h-40 items-end gap-3 sm:gap-5">
            {resumo.semanas.map((semana) => {
              const alturaEntrada = semana.entradas ? Math.max(4, (semana.entradas / resumo.escala) * 100) : 2
              const alturaSaida = semana.saidas ? Math.max(4, (semana.saidas / resumo.escala) * 100) : 2
              return <div key={semana.nome} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2">
                <div className="flex h-full w-full items-end justify-center gap-1.5 border-b border-slate-700 pb-0.5">
                  <div title={`Entradas ${semana.nome}: ${formatarMoeda(semana.entradas)}`} className="w-3 rounded-t-md bg-emerald-400/85 transition-all sm:w-6" style={{ height: `${alturaEntrada}%` }} />
                  <div title={`Saídas ${semana.nome}: ${formatarMoeda(semana.saidas)}`} className="w-3 rounded-t-md bg-rose-400/80 transition-all sm:w-6" style={{ height: `${alturaSaida}%` }} />
                </div><span className="text-[11px] font-semibold text-slate-500">{semana.nome}</span>
              </div>
            })}
          </div>
          <div className="mt-5 flex flex-wrap gap-5 text-xs text-slate-400"><span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-emerald-400" />Entradas recebidas</span><span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-sm bg-rose-400" />Saídas pagas</span></div>
        </article>

        <article className={`${cardClass} p-4 sm:p-5`}>
          <div className="flex items-start justify-between gap-3"><div><h2 className="text-xl font-bold text-slate-100">Compromissos em aberto</h2><p className="mt-1 text-sm text-slate-400">Valores que ainda precisam ser recebidos ou pagos.</p></div><span className="rounded-full bg-amber-400/10 px-2.5 py-1 text-xs font-bold text-amber-300">{pendencias.length}</span></div>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.06] p-3"><p className="text-xs font-semibold text-emerald-200">A receber</p><p className="mt-2 break-words text-xl font-extrabold text-emerald-300">{formatarMoeda(soma(receber))}</p><p className="mt-1 text-[11px] text-slate-500">{receber.length} lançamento{receber.length === 1 ? '' : 's'}</p></div>
            <div className="rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3"><p className="text-xs font-semibold text-rose-200">A pagar</p><p className="mt-2 break-words text-xl font-extrabold text-rose-300">{formatarMoeda(soma(pagar))}</p><p className="mt-1 text-[11px] text-slate-500">{pagar.length} lançamento{pagar.length === 1 ? '' : 's'}</p></div>
          </div>
          {pendencias.length > 0 ? <div className="mt-4 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">Próximos lançamentos em aberto</p>
            {pendencias.slice(0, mostrarTodasPendencias ? 12 : 3).map((m) => <div key={m.id} className="flex items-center justify-between gap-3 border-t border-slate-700/60 pt-2.5">
              <div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-200">{m.descricao}</p><p className="text-xs text-slate-500">{dataBR(m.data)} · {m.tipo === 'entrada' ? 'A receber' : 'A pagar'}</p></div>
              <div className="flex shrink-0 items-center gap-2"><strong className={`text-sm ${m.tipo === 'entrada' ? 'text-emerald-300' : 'text-rose-300'}`}>{formatarMoeda(Number(m.valor))}</strong><button type="button" onClick={() => alternarPago(m)} disabled={acaoId === m.id} className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] font-bold text-slate-300 transition hover:bg-slate-700 disabled:opacity-50" aria-label={m.tipo === 'entrada' ? 'Confirmar recebimento' : 'Confirmar pagamento'}>✓</button></div>
            </div>)}
            {pendencias.length > 3 && <button type="button" className="pt-1 text-xs font-bold text-amber-300 hover:text-amber-200" onClick={() => setMostrarTodasPendencias((v) => !v)}>{mostrarTodasPendencias ? 'Mostrar menos' : `Ver mais ${pendencias.length - 3} pendências`}</button>}
          </div> : <p className="mt-4 rounded-xl border border-dashed border-slate-700 p-4 text-center text-sm text-slate-500">Nenhum compromisso em aberto. Tudo em dia!</p>}
        </article>
      </section>

      <section className={`${cardClass} overflow-hidden`}>
        <div className="border-b border-slate-700/70 p-4 sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between"><div><h2 className="text-xl font-bold text-slate-100">Lançamentos do período</h2><p className="mt-1 text-sm text-slate-400">Consulte, filtre e atualize cada movimentação da oficina.</p></div>
            <label className="w-full lg:max-w-xs"><span className="sr-only">Buscar lançamento pela descrição</span><input className={campoClass} placeholder="Buscar pela descrição..." value={busca} onChange={(e) => setBusca(e.target.value)} /></label>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">{filtros.map((opcao) => <button key={opcao.id} type="button" onClick={() => setFiltro(opcao.id)} className={`rounded-xl px-3 py-2 text-xs font-bold transition ${filtro === opcao.id ? 'bg-amber-400 text-slate-950' : 'border border-slate-700 bg-[#101720] text-slate-400 hover:bg-[#1c2733]'}`}>{opcao.label}<span className={`ml-2 ${filtro === opcao.id ? 'text-slate-800' : 'text-slate-500'}`}>{opcao.quantidade}</span></button>)}</div>
        </div>
        {carregando ? <div className="space-y-3 p-5">{[1, 2, 3].map((n) => <div key={n} className="h-16 animate-pulse rounded-xl bg-slate-800/70" />)}</div>
          : filtrados.length === 0 ? <div className="p-8 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-800 text-xl text-slate-400">⌕</div><p className="mt-3 font-semibold text-slate-200">{lista.length ? 'Nenhum lançamento encontrado' : 'Nenhum movimento neste mês'}</p><p className="mt-1 text-sm text-slate-500">{lista.length ? 'Altere os filtros ou tente outra descrição.' : 'Registre entradas e saídas para acompanhar a saúde financeira da oficina.'}</p></div>
          : <ul className="divide-y divide-slate-700/60">{filtrados.map((m) => <li key={m.id} className="flex flex-col gap-3 p-4 transition hover:bg-white/[0.015] sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="flex min-w-0 items-start gap-3"><span className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg font-bold ${m.tipo === 'entrada' ? 'bg-emerald-400/10 text-emerald-300' : 'bg-rose-400/10 text-rose-300'}`}>{m.tipo === 'entrada' ? '↗' : '↘'}</span><div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2"><p className="break-words font-semibold text-slate-100">{m.descricao}</p><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${m.pago ? 'bg-emerald-400/10 text-emerald-300' : 'bg-amber-400/10 text-amber-300'}`}>{m.pago ? (m.tipo === 'entrada' ? 'Recebido' : 'Pago') : (m.tipo === 'entrada' ? 'A receber' : 'A pagar')}</span></div>
              <p className="mt-1 text-xs text-slate-500">{dataBR(m.data)} · {m.os_id ? 'Vinculado a uma ordem de serviço' : 'Lançamento manual'}</p>
            </div></div>
            <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end"><strong className={`text-base font-extrabold ${m.tipo === 'entrada' ? 'text-emerald-300' : 'text-rose-300'}`}>{m.tipo === 'entrada' ? '+' : '−'} {formatarMoeda(Number(m.valor))}</strong><div className="flex gap-2">
              <button type="button" disabled={acaoId === m.id} onClick={() => alternarPago(m)} className={botaoSecundario}>{acaoId === m.id ? 'Aguarde...' : m.pago ? 'Reabrir' : m.tipo === 'entrada' ? 'Receber' : 'Pagar'}</button>
              <button type="button" disabled={acaoId === m.id} onClick={() => remover(m)} className="rounded-xl border border-rose-500/25 bg-rose-500/[0.07] px-3 py-2 text-sm font-semibold text-rose-300 transition hover:bg-rose-500/15 disabled:opacity-50">Apagar</button>
            </div></div>
          </li>)}</ul>}
      </section>

      <p className="text-center text-xs text-slate-500">O saldo realizado considera apenas valores recebidos e pagamentos concluídos no período. O saldo previsto inclui os lançamentos ainda em aberto do mesmo mês.</p>
    </div>
  )
}
