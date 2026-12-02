import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import CabecalhoPagina from '../components/CabecalhoPagina'
import { supabase } from '../lib/supabase'
import { formatarMoeda, lerNumeroEstrito, mensagemErro } from '../lib/formatos'
import { dataBR, hojeISO, somarDias } from '../lib/lembretes'
import { botao, campo } from './Clientes'

type Mov = {
  id: string
  tipo: 'entrada' | 'saida'
  descricao: string
  valor: number
  data: string
  pago: boolean
  os_id: string | null
}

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
  const [buscaMovimento, setBuscaMovimento] = useState('')
  const [tipoMovimento, setTipoMovimento] = useState<'todos' | 'entrada' | 'saida'>('todos')
  const [situacaoMovimento, setSituacaoMovimento] = useState<'todos' | 'pago' | 'pendente'>('todos')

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
      setErro('Não foi possível carregar o caixa. Confira sua conexão e tente novamente.')
    } finally {
      setCarregando(false)
    }
  }, [mes])

  useEffect(() => { void carregar() }, [carregar])

  async function salvar(e: FormEvent) {
    e.preventDefault()
    setErro('')
    const valor = lerNumeroEstrito(f.valor)
    if (!f.descricao.trim()) return setErro('Informe o que entrou ou saiu.')
    if (valor === null || valor <= 0) return setErro('Informe um valor maior que zero.')
    setSalvando(true)
    const { error } = await supabase
      .from('financeiro')
      .insert({ tipo: f.tipo, descricao: f.descricao.trim(), valor, data: f.data || hojeISO(), pago: f.pago })
    setSalvando(false)
    if (error) return setErro(mensagemErro(error))
    setAberto(false)
    setF(vazio)
    await carregar()
  }

  async function alternarPago(m: Mov) {
    const { error } = await supabase.from('financeiro').update({ pago: !m.pago }).eq('id', m.id)
    if (error) setErro(mensagemErro(error))
    else await carregar()
  }

  async function remover(m: Mov) {
    if (!window.confirm(`Apagar "${m.descricao}" do caixa?`)) return
    const { error } = await supabase.from('financeiro').delete().eq('id', m.id)
    if (error) setErro(mensagemErro(error))
    else await carregar()
  }

  const entradas = soma(lista.filter((m) => m.tipo === 'entrada' && m.pago))
  const saidas = soma(lista.filter((m) => m.tipo === 'saida' && m.pago))
  const saldo = entradas - saidas
  const hoje = hojeISO()
  const limite30Dias = somarDias(hoje, 30)
  const receberAtrasado = receber.filter((m) => m.data < hoje)
  const pagarAtrasado = pagar.filter((m) => m.data < hoje)
  const receber30Dias = receber.filter((m) => m.data >= hoje && m.data <= limite30Dias)
  const pagar30Dias = pagar.filter((m) => m.data >= hoje && m.data <= limite30Dias)
  const entradasPrevistas = soma(receber30Dias)
  const saidasPrevistas = soma(pagar30Dias)
  const saldoPrevisto = entradasPrevistas - saidasPrevistas

  const listaFiltrada = useMemo(() => {
    const termo = buscaMovimento.trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '')
    return lista.filter((m) => {
      const descricao = m.descricao.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '')
      return (!termo || descricao.includes(termo))
        && (tipoMovimento === 'todos' || m.tipo === tipoMovimento)
        && (situacaoMovimento === 'todos' || (situacaoMovimento === 'pago' ? m.pago : !m.pago))
    })
  }, [lista, buscaMovimento, tipoMovimento, situacaoMovimento])

  const filtrosMovimentoAtivos = Number(Boolean(buscaMovimento.trim()))
    + Number(tipoMovimento !== 'todos') + Number(situacaoMovimento !== 'todos')

  const limparFiltrosMovimento = () => {
    setBuscaMovimento('')
    setTipoMovimento('todos')
    setSituacaoMovimento('todos')
  }

  const tab = (ativo: boolean, cor: string) =>
    `flex-1 rounded-lg px-4 py-2 text-center font-semibold ${ativo ? cor + ' text-white' : 'bg-gray-100 text-gray-700'}`

  const linha = (m: Mov) => (
    <li key={m.id} className="space-y-2 rounded-xl bg-white p-4 shadow">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-semibold text-gray-800">{m.descricao}</div>
          <div className="text-sm text-gray-500">
            {dataBR(m.data)} · {m.pago ? (m.tipo === 'entrada' ? 'Recebido' : 'Pago') : m.tipo === 'entrada' ? 'A receber' : 'A pagar'}
          </div>
        </div>
        <div className={`whitespace-nowrap font-semibold ${m.tipo === 'entrada' ? 'text-green-700' : 'text-red-700'}`}>
          {m.tipo === 'saida' ? '− ' : ''}
          {formatarMoeda(Number(m.valor))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
        <button type="button" onClick={() => alternarPago(m)} className="rounded-lg bg-gray-100 px-3 py-2">
          {m.pago ? 'Desfazer pagamento' : m.tipo === 'entrada' ? 'Confirmar recebimento' : 'Confirmar pagamento'}
        </button>
        {m.os_id === null ? (
          <button type="button" onClick={() => remover(m)} className="rounded-lg bg-red-50 px-3 py-2 text-red-700">Apagar</button>
        ) : (
          <span className="text-xs text-gray-500">Gerado pela OS · exclusão bloqueada</span>
        )}
      </div>
    </li>
  )

  return (
    <div className="space-y-4">
      <CabecalhoPagina
        titulo="Caixa da oficina"
        descricao="Veja o que entrou, o que saiu e o que ainda falta receber ou pagar."
        acao={<button className={botao + ' whitespace-nowrap'} onClick={() => setAberto(!aberto)}>{aberto ? 'Cancelar' : '+ Novo movimento'}</button>}
      />

      {aberto && (
        <form onSubmit={salvar} className="space-y-3 rounded-xl bg-white p-4 shadow">
          <h2 className="font-semibold text-gray-800">Adicionar movimento</h2>
          <div className="flex gap-2">
            <button type="button" className={tab(f.tipo === 'saida', 'bg-red-600')} onClick={() => setF({ ...f, tipo: 'saida' })}>Saiu dinheiro</button>
            <button type="button" className={tab(f.tipo === 'entrada', 'bg-green-600')} onClick={() => setF({ ...f, tipo: 'entrada' })}>Entrou dinheiro</button>
          </div>
          <input className={campo} placeholder="Ex.: Serviço #124, compra de óleo, aluguel" required value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm text-gray-600">
              Valor (R$)
              <input className={campo} inputMode="decimal" required value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} />
            </label>
            <label className="text-sm text-gray-600">
              Data
              <input type="date" className={campo} value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} />
            </label>
          </div>
          <label className="flex items-center gap-2 text-gray-700">
            <input type="checkbox" checked={f.pago} onChange={(e) => setF({ ...f, pago: e.target.checked })} />
            {f.tipo === 'entrada' ? 'Já recebi este valor' : 'Já paguei este valor'}
          </label>
          <button className={botao + ' w-full'} disabled={salvando}>{salvando ? 'Salvando...' : 'Salvar movimento'}</button>
        </form>
      )}

      {erro && <p role="alert" className="rounded-lg bg-red-100 p-3 text-red-700">{erro}</p>}

      <div className="flex items-center justify-between rounded-xl bg-white p-2 shadow">
        <button className="rounded-lg px-4 py-2 text-xl" onClick={() => setMes(somarMes(mes, -1))} aria-label="Mês anterior">‹</button>
        <span className="font-semibold capitalize text-gray-800">{nomeMes(mes)}</span>
        <button className="rounded-lg px-4 py-2 text-xl" onClick={() => setMes(somarMes(mes, 1))} aria-label="Próximo mês">›</button>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-white p-3 shadow">
          <div className="text-xs text-gray-500">Recebido</div>
          <div className="font-bold text-green-700">{formatarMoeda(entradas)}</div>
        </div>
        <div className="rounded-xl bg-white p-3 shadow">
          <div className="text-xs text-gray-500">Pago</div>
          <div className="font-bold text-red-700">{formatarMoeda(saidas)}</div>
        </div>
        <div className="rounded-xl bg-gray-800 p-3 shadow">
          <div className="text-xs text-gray-300">Saldo do mês</div>
          <div className={`font-bold ${saldo < 0 ? 'text-red-300' : 'text-orange-400'}`}>{formatarMoeda(saldo)}</div>
        </div>
      </div>
      <p className="text-xs text-gray-500">O saldo considera somente valores já recebidos e pagamentos já realizados no mês selecionado.</p>

      <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-4 shadow">
        <div>
          <h2 className="font-bold text-gray-800">Agenda e previsão do caixa</h2>
          <p className="mt-1 text-sm text-gray-600">Veja o que está atrasado e o que tem previsão para os próximos 30 dias.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          <div className="rounded-lg bg-red-50 p-3">
            <div className="text-xs text-red-800">A receber atrasado</div>
            <div className="mt-1 font-bold text-red-800">{formatarMoeda(soma(receberAtrasado))}</div>
            <div className="text-xs text-red-700">{receberAtrasado.length} pendência(s)</div>
          </div>
          <div className="rounded-lg bg-red-50 p-3">
            <div className="text-xs text-red-800">A pagar atrasado</div>
            <div className="mt-1 font-bold text-red-800">{formatarMoeda(soma(pagarAtrasado))}</div>
            <div className="text-xs text-red-700">{pagarAtrasado.length} pendência(s)</div>
          </div>
          <div className="rounded-lg bg-green-50 p-3">
            <div className="text-xs text-green-800">A receber em 30 dias</div>
            <div className="mt-1 font-bold text-green-800">{formatarMoeda(entradasPrevistas)}</div>
            <div className="text-xs text-green-700">{receber30Dias.length} previsão(ões)</div>
          </div>
          <div className="rounded-lg bg-orange-50 p-3">
            <div className="text-xs text-orange-800">A pagar em 30 dias</div>
            <div className="mt-1 font-bold text-orange-800">{formatarMoeda(saidasPrevistas)}</div>
            <div className="text-xs text-orange-700">{pagar30Dias.length} previsão(ões)</div>
          </div>
          <div className="col-span-2 rounded-lg bg-gray-800 p-3 md:col-span-1">
            <div className="text-xs text-gray-300">Resultado previsto</div>
            <div className={saldoPrevisto < 0 ? 'mt-1 font-bold text-red-300' : 'mt-1 font-bold text-green-300'}>{formatarMoeda(saldoPrevisto)}</div>
            <div className="text-xs text-gray-300">Próximos 30 dias</div>
          </div>
        </div>
        <p className="text-xs text-gray-500">A previsão usa a data registrada em cada movimento (não há um campo separado de vencimento). Soma apenas pendências de hoje até os próximos 30 dias; valores já vencidos aparecem separados e não entram no resultado estimado.</p>
      </section>

      {carregando ? (
        <p className="text-gray-600">Carregando movimentos...</p>
      ) : (
        <>
          {receber.length > 0 && (
            <section className="space-y-2">
              <h2 className="font-bold text-gray-800">Ainda falta receber · {formatarMoeda(soma(receber))}</h2>
              <ul className="space-y-2">{receber.map(linha)}</ul>
            </section>
          )}
          {pagar.length > 0 && (
            <section className="space-y-2">
              <h2 className="font-bold text-gray-800">Ainda falta pagar · {formatarMoeda(soma(pagar))}</h2>
              <ul className="space-y-2">{pagar.map(linha)}</ul>
            </section>
          )}
          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-gray-800">Movimentos de {nomeMes(mes)}</h2>
              <span className="text-sm text-gray-500">{listaFiltrada.length} resultado(s)</span>
            </div>
            <div className="grid grid-cols-1 gap-3 rounded-xl bg-white p-3 shadow sm:grid-cols-3">
              <label className="text-sm text-gray-600 sm:col-span-1">
                Buscar pela descrição
                <input className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5" placeholder="Ex.: aluguel, peça, serviço..." value={buscaMovimento} onChange={(e) => setBuscaMovimento(e.target.value)} />
              </label>
              <label className="text-sm text-gray-600">
                Tipo de movimento
                <select className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5" value={tipoMovimento} onChange={(e) => setTipoMovimento(e.target.value as typeof tipoMovimento)}>
                  <option value="todos">Entradas e saídas</option>
                  <option value="entrada">Somente entradas</option>
                  <option value="saida">Somente saídas</option>
                </select>
              </label>
              <label className="text-sm text-gray-600">
                Situação
                <select className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5" value={situacaoMovimento} onChange={(e) => setSituacaoMovimento(e.target.value as typeof situacaoMovimento)}>
                  <option value="todos">Pagos e pendentes</option>
                  <option value="pago">Já recebidos / pagos</option>
                  <option value="pendente">Ainda não recebidos / pagos</option>
                </select>
              </label>
              {filtrosMovimentoAtivos > 0 && (
                <div className="flex items-center justify-between gap-2 text-xs text-gray-500 sm:col-span-3">
                  <span>{filtrosMovimentoAtivos} filtro(s) aplicado(s)</span>
                  <button type="button" onClick={limparFiltrosMovimento} className="font-semibold text-orange-700">Limpar filtros</button>
                </div>
              )}
            </div>
            {lista.length === 0
              ? <p className="text-gray-600">Nenhum movimento registrado neste mês.</p>
              : listaFiltrada.length === 0
                ? <p className="rounded-lg bg-white p-4 text-sm text-gray-600">Nenhum movimento corresponde aos filtros. Ajuste a busca ou limpe os filtros para ver todos.</p>
                : <ul className="space-y-2">{listaFiltrada.map(linha)}</ul>}
          </section>
        </>
      )}
    </div>
  )
}
