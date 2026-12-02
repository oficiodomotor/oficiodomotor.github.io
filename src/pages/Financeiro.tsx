import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import CabecalhoPagina from '../components/CabecalhoPagina'
import { supabase } from '../lib/supabase'
import { formatarMoeda, lerNumeroEstrito, mensagemErro } from '../lib/formatos'
import { dataBR, hojeISO, somarDias } from '../lib/lembretes'
import { botao } from './Clientes'
import './gestao-profissional.css'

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
  const prox = m === 12 ? (a + 1) + '-01-01' : a + '-' + pad(m + 1) + '-01'
  return { inicio: mes + '-01', fim: prox }
}

function somarMes(mes: string, delta: number) {
  const [a, m] = mes.split('-').map(Number)
  const d = new Date(a, m - 1 + delta, 1)
  return d.getFullYear() + '-' + pad(d.getMonth() + 1)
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
    if (!window.confirm('Apagar "' + m.descricao + '" do caixa?')) return
    const { error } = await supabase.from('financeiro').delete().eq('id', m.id)
    if (error) setErro(mensagemErro(error))
    else await carregar()
  }

  const entradas = soma(lista.filter((m) => m.tipo === 'entrada' && m.pago))
  const saidas = soma(lista.filter((m) => m.tipo === 'saida' && m.pago))
  const saldo = entradas - saidas
  const hoje = hojeISO()
  const mesAtual = hoje.slice(0, 7)
  const limite30Dias = somarDias(hoje, 30)
  const receberAtrasado = receber.filter((m) => m.data < hoje)
  const pagarAtrasado = pagar.filter((m) => m.data < hoje)
  const receber30Dias = receber.filter((m) => m.data >= hoje && m.data <= limite30Dias)
  const pagar30Dias = pagar.filter((m) => m.data >= hoje && m.data <= limite30Dias)
  const entradasPrevistas = soma(receber30Dias)
  const saidasPrevistas = soma(pagar30Dias)
  const saldoPrevisto = entradasPrevistas - saidasPrevistas

  const listaFiltrada = useMemo(() => {
    const termo = buscaMovimento.trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    return lista.filter((m) => {
      const descricao = m.descricao.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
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

  const tab = (ativo: boolean, tipo: 'entrada' | 'saida') =>
    'ofm-cash-kind-button ' + (ativo ? (tipo === 'entrada' ? 'is-in' : 'is-out') : '')

  const linha = (m: Mov) => (
    <li key={m.id} className="ofm-movement-card">
      <div className="ofm-movement-main">
        <div className="min-w-0">
          <div className="ofm-movement-description">{m.descricao}</div>
          <div className="ofm-movement-meta">
            <span>{dataBR(m.data)}</span>
            <span>·</span>
            <span className={'ofm-movement-status ' + (m.pago ? 'is-paid' : 'is-pending')}>
              {m.pago ? (m.tipo === 'entrada' ? 'Recebido' : 'Pago') : m.tipo === 'entrada' ? 'A receber' : 'A pagar'}
            </span>
            <span>{m.tipo === 'entrada' ? 'Entrada' : 'Saída'}</span>
          </div>
        </div>
        <div className={'ofm-movement-amount ' + (m.tipo === 'saida' ? 'is-out' : '')}>
          {m.tipo === 'saida' ? '− ' : '+ '}{formatarMoeda(Number(m.valor))}
        </div>
      </div>
      <div className="ofm-movement-actions">
        <button type="button" onClick={() => alternarPago(m)}>
          {m.pago ? 'Desfazer pagamento' : m.tipo === 'entrada' ? 'Confirmar recebimento' : 'Confirmar pagamento'}
        </button>
        {m.os_id === null ? (
          <button type="button" className="is-delete" onClick={() => remover(m)}>Apagar</button>
        ) : (
          <span className="ofm-movement-locked">Vinculado a uma ordem de serviço</span>
        )}
      </div>
    </li>
  )

  return (
    <div className="space-y-5 ofm-cash-page">
      <CabecalhoPagina
        contexto="GESTÃO FINANCEIRA"
        titulo="Caixa da oficina"
        descricao="Tenha uma visão clara do dinheiro que entrou, das despesas e dos compromissos financeiros."
        acao={<button className={botao + ' whitespace-nowrap'} onClick={() => setAberto(!aberto)}>{aberto ? 'Cancelar' : '+ Novo movimento'}</button>}
      />

      {aberto && (
        <form onSubmit={salvar} className="ofm-cash-form">
          <h2>Adicionar movimento</h2>
          <div className="ofm-cash-kind">
            <button type="button" className={tab(f.tipo === 'saida', 'saida')} onClick={() => setF({ ...f, tipo: 'saida' })}>− Saiu dinheiro</button>
            <button type="button" className={tab(f.tipo === 'entrada', 'entrada')} onClick={() => setF({ ...f, tipo: 'entrada' })}>+ Entrou dinheiro</button>
          </div>
          <input className="ofm-input" placeholder="Ex.: Serviço #124, compra de óleo, aluguel" required value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label>
              Valor (R$)
              <input className="ofm-input mt-1" inputMode="decimal" placeholder="0,00" required value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} />
            </label>
            <label>
              Data do movimento
              <input type="date" className="ofm-input mt-1" value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} />
            </label>
          </div>
          <label className="ofm-checkbox-line">
            <input type="checkbox" checked={f.pago} onChange={(e) => setF({ ...f, pago: e.target.checked })} />
            {f.tipo === 'entrada' ? 'Este valor já foi recebido' : 'Este valor já foi pago'}
          </label>
          <button type="submit" className={botao + ' w-full'} disabled={salvando}>{salvando ? 'Salvando...' : 'Salvar movimento'}</button>
        </form>
      )}

      {erro && <p role="alert" className="ofm-inline-error">{erro}</p>}

      <div className="ofm-period-bar">
        <div className="ofm-period-actions">
          <button type="button" className="ofm-period-button" onClick={() => setMes(somarMes(mes, -1))} aria-label="Mês anterior">‹</button>
        </div>
        <div className="ofm-period-context">
          <span>RESUMO DO PERÍODO</span>
          <strong>{nomeMes(mes)}</strong>
        </div>
        <div className="ofm-period-actions">
          {mes !== mesAtual && <button type="button" className="ofm-current-month" onClick={() => setMes(mesAtual)}>Mês atual</button>}
          <button type="button" className="ofm-period-button" onClick={() => setMes(somarMes(mes, 1))} aria-label="Próximo mês">›</button>
        </div>
      </div>

      <section className="ofm-cash-kpis" aria-label="Resumo financeiro do mês">
        <div className="ofm-cash-kpi" data-tone="in">
          <span className="ofm-cash-kpi-label">Recebido</span>
          <strong className="ofm-cash-kpi-value">{formatarMoeda(entradas)}</strong>
          <span className="ofm-cash-kpi-note">Entradas já confirmadas</span>
        </div>
        <div className="ofm-cash-kpi" data-tone="out">
          <span className="ofm-cash-kpi-label">Pago</span>
          <strong className="ofm-cash-kpi-value">{formatarMoeda(saidas)}</strong>
          <span className="ofm-cash-kpi-note">Despesas já pagas</span>
        </div>
        <div className="ofm-cash-kpi" data-tone="balance">
          <span className="ofm-cash-kpi-label">Saldo do mês</span>
          <strong className="ofm-cash-kpi-value">{formatarMoeda(saldo)}</strong>
          <span className="ofm-cash-kpi-note">Resultado do que já entrou menos o que saiu</span>
        </div>
      </section>
      <p className="ofm-cash-note">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8h.01" /></svg>
        O saldo considera somente valores já recebidos e pagamentos já realizados no mês selecionado.
      </p>

      <section className="ofm-cash-forecast">
        <div className="ofm-forecast-heading">
          <div className="ofm-forecast-title">
            <span className="ofm-forecast-icon">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 18V6m0 12h16M7 15l4-4 3 2 5-6" /><path d="M15 7h4v4" /></svg>
            </span>
            <div>
              <div className="ofm-section-overline">PLANEJAMENTO FINANCEIRO</div>
              <h2>Agenda e previsão do caixa</h2>
              <p>Acompanhe compromissos atrasados e valores previstos.</p>
            </div>
          </div>
          <span className="ofm-forecast-range">30 DIAS</span>
        </div>
        <div className="ofm-forecast-grid">
          <div className="ofm-forecast-card" data-tone="danger">
            <span className="ofm-forecast-card-label">A receber atrasado</span>
            <strong className="ofm-forecast-card-value">{formatarMoeda(soma(receberAtrasado))}</strong>
            <span className="ofm-forecast-card-note">{receberAtrasado.length} pendência(s)</span>
          </div>
          <div className="ofm-forecast-card" data-tone="danger">
            <span className="ofm-forecast-card-label">A pagar atrasado</span>
            <strong className="ofm-forecast-card-value">{formatarMoeda(soma(pagarAtrasado))}</strong>
            <span className="ofm-forecast-card-note">{pagarAtrasado.length} pendência(s)</span>
          </div>
          <div className="ofm-forecast-card" data-tone="positive">
            <span className="ofm-forecast-card-label">A receber em 30 dias</span>
            <strong className="ofm-forecast-card-value">{formatarMoeda(entradasPrevistas)}</strong>
            <span className="ofm-forecast-card-note">{receber30Dias.length} previsão(ões)</span>
          </div>
          <div className="ofm-forecast-card" data-tone="warning">
            <span className="ofm-forecast-card-label">A pagar em 30 dias</span>
            <strong className="ofm-forecast-card-value">{formatarMoeda(saidasPrevistas)}</strong>
            <span className="ofm-forecast-card-note">{pagar30Dias.length} previsão(ões)</span>
          </div>
          <div className="ofm-forecast-card" data-tone="result">
            <span className="ofm-forecast-card-label">Resultado previsto</span>
            <strong className="ofm-forecast-card-value">{formatarMoeda(saldoPrevisto)}</strong>
            <span className="ofm-forecast-card-note">Entradas menos saídas estimadas</span>
          </div>
        </div>
        <p className="ofm-forecast-footnote">A previsão considera a data registrada em cada movimento; não existe um campo separado de vencimento. Pendências anteriores a hoje aparecem como atrasadas e ficam fora do resultado previsto.</p>
      </section>

      {carregando ? (
        <div className="ofm-loading-card"><span className="ofm-loading-dot" /> Carregando movimentos do caixa...</div>
      ) : (
        <>
          {receber.length > 0 && (
            <section className="ofm-cash-subsection">
              <div className="ofm-cash-subheading">
                <h2>Ainda falta receber</h2>
                <span>{formatarMoeda(soma(receber))}</span>
              </div>
              <ul className="space-y-2">{receber.map(linha)}</ul>
            </section>
          )}
          {pagar.length > 0 && (
            <section className="ofm-cash-subsection">
              <div className="ofm-cash-subheading">
                <h2>Ainda falta pagar</h2>
                <span>{formatarMoeda(soma(pagar))}</span>
              </div>
              <ul className="space-y-2">{pagar.map(linha)}</ul>
            </section>
          )}
          <section className="ofm-movement-list-section">
            <div className="ofm-cash-subheading">
              <div>
                <div className="ofm-section-overline">HISTÓRICO DO CAIXA</div>
                <h2>Movimentos de {nomeMes(mes)}</h2>
              </div>
              <span>{listaFiltrada.length} resultado(s)</span>
            </div>
            <div className="ofm-movement-filterbar">
              <label>
                Buscar pela descrição
                <input className="ofm-input" placeholder="Ex.: aluguel, peça, serviço..." value={buscaMovimento} onChange={(e) => setBuscaMovimento(e.target.value)} />
              </label>
              <label>
                Tipo de movimento
                <select className="ofm-input" value={tipoMovimento} onChange={(e) => setTipoMovimento(e.target.value as typeof tipoMovimento)}>
                  <option value="todos">Entradas e saídas</option>
                  <option value="entrada">Somente entradas</option>
                  <option value="saida">Somente saídas</option>
                </select>
              </label>
              <label>
                Situação
                <select className="ofm-input" value={situacaoMovimento} onChange={(e) => setSituacaoMovimento(e.target.value as typeof situacaoMovimento)}>
                  <option value="todos">Pagos e pendentes</option>
                  <option value="pago">Já recebidos / pagos</option>
                  <option value="pendente">Ainda não recebidos / pagos</option>
                </select>
              </label>
              {filtrosMovimentoAtivos > 0 && (
                <div className="ofm-movement-filter-footer">
                  <span>{filtrosMovimentoAtivos} filtro(s) aplicado(s)</span>
                  <button type="button" onClick={limparFiltrosMovimento}>Limpar filtros</button>
                </div>
              )}
            </div>
            {lista.length === 0
              ? <p className="ofm-movement-empty">Nenhum movimento registrado neste mês.</p>
              : listaFiltrada.length === 0
                ? <p className="ofm-movement-empty">Nenhum movimento corresponde aos filtros. Ajuste a busca ou limpe os filtros para ver todos.</p>
                : <ul className="space-y-2">{listaFiltrada.map(linha)}</ul>}
          </section>
        </>
      )}
    </div>
  )
}
