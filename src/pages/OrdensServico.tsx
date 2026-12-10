import { useEffect, useMemo, useState } from 'react'
import CabecalhoPagina from '../components/CabecalhoPagina'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { formatarMoeda, formatarPlaca, mensagemErro } from '../lib/formatos'
import { dataBR } from '../lib/lembretes'
import { ROTULO, STATUS, type StatusOS } from '../lib/status'
import { agruparPorColuna, COLUNAS_PATIO, podeMoverNoPatio, proximoStatusPatio, statusAnteriorPatio } from '../lib/patio'
import { botao } from './Clientes'
import { nomeVeiculo } from '../lib/veiculos'
import { useAuth } from '../hooks/useAuth'
import './gestao-profissional.css'

type OS = {
  id: string
  numero: number
  status: StatusOS
  valor_total?: number
  criado_em: string
  clientes: { nome: string } | null
  motos: { placa: string; modelo: string | null; tipo_veiculo: 'moto' | 'carro' } | null
}

type FiltroStatus = 'abertas' | StatusOS | 'todas'

export default function OrdensServico() {
  const { perfil } = useAuth()
  const funcionario = perfil?.papel === 'funcionario'
  const [lista, setLista] = useState<OS[]>([])
  const [filtro, setFiltro] = useState<FiltroStatus>('abertas')
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')
  const [filtrosAbertos, setFiltrosAbertos] = useState(false)
  const [tipoVeiculo, setTipoVeiculo] = useState<'todos' | 'moto' | 'carro'>('todos')
  const [dataInicio, setDataInicio] = useState('')
  const [dataFim, setDataFim] = useState('')
  const [ordenacao, setOrdenacao] = useState<'recentes' | 'antigos' | 'maior_valor' | 'menor_valor'>('recentes')
  const [visao, setVisao] = useState<'lista' | 'patio'>('lista')
  const [movendoId, setMovendoId] = useState('')

  useEffect(() => {
    let ativo = true
    setCarregando(true)
    supabase
      .from('ordens_servico')
      .select(funcionario ? 'id, numero, status, criado_em, clientes!ordens_servico_cliente_id_fkey(nome), motos!ordens_servico_moto_id_fkey(placa, modelo, tipo_veiculo)' : 'id, numero, status, valor_total, criado_em, clientes!ordens_servico_cliente_id_fkey(nome), motos!ordens_servico_moto_id_fkey(placa, modelo, tipo_veiculo)')
      .order('numero', { ascending: false })
      .limit(200)
      .then(({ data, error }) => {
        if (!ativo) return
        if (error) setErro(error.message)
        else setLista((data ?? []) as unknown as OS[])
        setCarregando(false)
      })
    return () => { ativo = false }
  }, [funcionario])

  // Busca/tipo/período/ordenação valem para lista e pátio; o filtro de
  // situação só vale para a lista (no pátio, cada coluna é uma situação).
  const filtradas = useMemo(() => {
    const termo = busca.trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    return lista.filter((o) => {
      const data = o.criado_em.slice(0, 10)
      const texto = [o.clientes?.nome ?? '', o.motos?.placa ?? '', o.motos?.modelo ?? '', String(o.numero), '#' + o.numero]
        .join(' ').toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      return (!termo || texto.includes(termo))
        && (tipoVeiculo === 'todos' || o.motos?.tipo_veiculo === tipoVeiculo)
        && (!dataInicio || data >= dataInicio)
        && (!dataFim || data <= dataFim)
    }).sort((a, b) => {
      if (ordenacao === 'maior_valor') return Number(b.valor_total ?? 0) - Number(a.valor_total ?? 0)
      if (ordenacao === 'menor_valor') return Number(a.valor_total ?? 0) - Number(b.valor_total ?? 0)
      const diferenca = new Date(a.criado_em).getTime() - new Date(b.criado_em).getTime()
      return ordenacao === 'antigos' ? diferenca : -diferenca
    })
  }, [lista, busca, tipoVeiculo, dataInicio, dataFim, ordenacao])

  const visiveis = useMemo(() => filtradas.filter((o) =>
    filtro === 'todas' ? true : filtro === 'abertas' ? o.status !== 'entregue' && o.status !== 'cancelado' : o.status === filtro,
  ), [filtradas, filtro])

  const colunasPatio = useMemo(() => agruparPorColuna(filtradas), [filtradas])
  const totalPatio = COLUNAS_PATIO.reduce((total, s) => total + colunasPatio[s].length, 0)

  // Mover no pátio usa a mesma transição de status da tela da OS, já
  // validada no servidor (inclusive o limite do funcionário).
  async function moverNoPatio(os: OS, para: StatusOS) {
    if (!podeMoverNoPatio(funcionario, os.status, para) || movendoId) return
    setErro('')
    setMovendoId(os.id)
    const resultado = funcionario
      ? await supabase.rpc('funcionario_atualizar_status_os', { p_os: os.id, p_status: para })
      : await supabase.from('ordens_servico').update({ status: para }).eq('id', os.id)
    setMovendoId('')
    if (resultado.error) return setErro(mensagemErro(resultado.error))
    setLista((atuais) => atuais.map((o) => o.id === os.id ? { ...o, status: para } : o))
  }

  const abertas = lista.filter((o) => o.status !== 'entregue' && o.status !== 'cancelado').length
  const contarStatus = (status: StatusOS) => lista.filter((o) => o.status === status).length
  const filtrosAtivos = Number(Boolean(busca.trim())) + Number(tipoVeiculo !== 'todos')
    + Number(Boolean(dataInicio)) + Number(Boolean(dataFim)) + Number(ordenacao !== 'recentes')
    + Number(filtro !== 'abertas')

  const limparFiltros = () => {
    setFiltro('abertas')
    setBusca('')
    setTipoVeiculo('todos')
    setDataInicio('')
    setDataFim('')
    setOrdenacao('recentes')
  }

  const chip = (ativo: boolean) => 'ofm-status-chip' + (ativo ? ' is-active' : '')

  return (
    <div className="space-y-5 ofm-orders-page">
      <CabecalhoPagina
        contexto="GESTÃO DE ATENDIMENTOS"
        titulo="Serviços"
        descricao="Acompanhe cada atendimento, veja em que etapa está e encontre rapidamente o histórico da oficina."
        acao={!funcionario ? <Link to="/os/nova" className={botao}>+ Novo serviço</Link> : undefined}
      />

      <div className="flex gap-2" role="group" aria-label="Visão dos atendimentos">
        <button type="button" aria-pressed={visao === 'lista'} onClick={() => setVisao('lista')} className={'flex-1 rounded-lg px-4 py-2 font-semibold ' + (visao === 'lista' ? 'bg-orange-500 text-white' : 'bg-gray-100 text-gray-700')}>Lista</button>
        <button type="button" aria-pressed={visao === 'patio'} onClick={() => setVisao('patio')} className={'flex-1 rounded-lg px-4 py-2 font-semibold ' + (visao === 'patio' ? 'bg-orange-500 text-white' : 'bg-gray-100 text-gray-700')}>Pátio</button>
      </div>

      {visao === 'lista' && <section className="ofm-status-section" aria-label="Filtrar atendimentos por situação">
        <div className="ofm-section-overline">VISÃO RÁPIDA</div>
        <div className="ofm-status-scroll">
          <button type="button" className={chip(filtro === 'abertas')} onClick={() => setFiltro('abertas')}>
            <span>Abertas</span><span className="ofm-status-count">{abertas}</span>
          </button>
          {STATUS.map((s) => (
            <button type="button" key={s} className={chip(filtro === s)} onClick={() => setFiltro(s)}>
              <span>{ROTULO[s]}</span><span className="ofm-status-count">{contarStatus(s)}</span>
            </button>
          ))}
          <button type="button" className={chip(filtro === 'todas')} onClick={() => setFiltro('todas')}>
            <span>Todas</span><span className="ofm-status-count">{lista.length}</span>
          </button>
        </div>
      </section>}

      <section className="ofm-filter-panel">
        <div className="ofm-search-row">
          <label className="ofm-search-field">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.2 4.2" /></svg>
            <span className="sr-only">Buscar atendimento</span>
            <input
              className="ofm-input"
              placeholder="Buscar por atendimento, cliente, placa ou modelo..."
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
            {busca && <button type="button" className="ofm-search-clear" onClick={() => setBusca('')} aria-label="Limpar busca">×</button>}
          </label>
          <button
            type="button"
            onClick={() => setFiltrosAbertos((aberto) => !aberto)}
            aria-expanded={filtrosAbertos}
            aria-controls="filtros-avancados-os"
            className="ofm-filter-toggle"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10m-7 6h4" /><circle cx="8" cy="6" r="1.7" /><circle cx="15" cy="12" r="1.7" /><circle cx="12" cy="18" r="1.7" /></svg>
            {filtrosAbertos ? 'Fechar filtros' : 'Filtros avançados'}
            {filtrosAtivos > 0 && <span className="ofm-filter-count">{filtrosAtivos}</span>}
          </button>
        </div>

        {filtrosAbertos && (
          <div id="filtros-avancados-os" className="ofm-advanced-filters">
            <div className="ofm-filter-field">
              <label htmlFor="os-tipo-veiculo">Tipo de veículo</label>
              <select id="os-tipo-veiculo" className="ofm-input" value={tipoVeiculo} onChange={(e) => setTipoVeiculo(e.target.value as typeof tipoVeiculo)}>
                <option value="todos">Motos e carros</option>
                <option value="moto">Somente motos</option>
                <option value="carro">Somente carros</option>
              </select>
              <span>Separe os atendimentos por categoria de veículo.</span>
            </div>
            <div className="ofm-filter-field">
              <label htmlFor="os-ordenacao">Ordenar resultados</label>
              <select id="os-ordenacao" className="ofm-input" value={ordenacao} onChange={(e) => setOrdenacao(e.target.value as typeof ordenacao)}>
                <option value="recentes">Mais recentes primeiro</option>
                <option value="antigos">Mais antigos primeiro</option>
                {!funcionario && <option value="maior_valor">Maior valor primeiro</option>}
                {!funcionario && <option value="menor_valor">Menor valor primeiro</option>}
              </select>
              <span>Escolha como deseja visualizar a lista.</span>
            </div>
            <div className="ofm-filter-field">
              <label htmlFor="os-data-inicio">A partir de</label>
              <input id="os-data-inicio" type="date" className="ofm-input" value={dataInicio} max={dataFim || undefined} onChange={(e) => setDataInicio(e.target.value)} />
            </div>
            <div className="ofm-filter-field">
              <label htmlFor="os-data-fim">Até</label>
              <input id="os-data-fim" type="date" className="ofm-input" value={dataFim} min={dataInicio || undefined} onChange={(e) => setDataFim(e.target.value)} />
            </div>
            <div className="ofm-filter-footer">
              <span>Os filtros trabalham juntos para localizar exatamente o atendimento.</span>
              {filtrosAtivos > 0 && <button type="button" onClick={limparFiltros}>Limpar todos</button>}
            </div>
          </div>
        )}
      </section>

      {erro && <p role="alert" className="ofm-inline-error">{erro}</p>}

      <section className="ofm-results-section">
        <div className="ofm-results-heading">
          <div>
            <div className="ofm-section-overline">RESULTADOS</div>
            <h2>Atendimentos</h2>
          </div>
          <span className="ofm-results-total">{carregando ? '...' : visao === 'patio' ? totalPatio : visiveis.length} <small>{visao === 'patio' ? 'no pátio' : visiveis.length === 1 ? 'encontrado' : 'encontrados'}</small></span>
        </div>

        {visao === 'patio' && !carregando ? (
          totalPatio === 0 ? (
            <div className="ofm-empty-state">
              <div className="ofm-empty-icon">⌕</div>
              <strong>Nenhum veículo no pátio.</strong>
              <p>Atendimentos entregues ou cancelados não aparecem aqui. Ajuste a busca ou os filtros se esperava ver algum atendimento.</p>
            </div>
          ) : (
            <div className="flex gap-3 overflow-x-auto pb-2" aria-label="Pátio por etapa do atendimento">
              {COLUNAS_PATIO.map((status) => (
                <section key={status} className="w-64 shrink-0 space-y-2" aria-label={ROTULO[status]}>
                  <h3 className="flex items-center justify-between rounded-lg bg-gray-100 px-3 py-2 text-sm font-bold text-gray-700">
                    {ROTULO[status]}<span>{colunasPatio[status].length}</span>
                  </h3>
                  {colunasPatio[status].length === 0 && <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-400">Nenhum atendimento nesta etapa.</p>}
                  {colunasPatio[status].map((o) => {
                    const anterior = statusAnteriorPatio(o.status)
                    const proximo = proximoStatusPatio(o.status)
                    return (
                      <article key={o.id} className="space-y-1 rounded-xl bg-white p-3 shadow">
                        <Link to={'/os/' + o.id} className="block">
                          <span className="text-xs font-semibold text-gray-500">OS #{o.numero} · {dataBR(o.criado_em.slice(0, 10))}</span>
                          <span className="block font-semibold text-gray-800">{o.clientes?.nome || 'Cliente não informado'}</span>
                          <span className="block text-sm text-gray-600">{o.motos ? `${nomeVeiculo(o.motos.tipo_veiculo)} · ${formatarPlaca(o.motos.placa)}${o.motos.modelo ? ' · ' + o.motos.modelo : ''}` : 'Veículo não informado'}</span>
                          {!funcionario && <span className="block text-sm font-semibold text-gray-700">{formatarMoeda(Number(o.valor_total ?? 0))}</span>}
                        </Link>
                        <div className="flex gap-1 pt-1">
                          {anterior && podeMoverNoPatio(funcionario, o.status, anterior) && (
                            <button type="button" disabled={movendoId === o.id} onClick={() => void moverNoPatio(o, anterior)} className="flex-1 rounded-lg bg-gray-100 px-2 py-1.5 text-xs font-semibold text-gray-700 disabled:opacity-50">← {ROTULO[anterior]}</button>
                          )}
                          {proximo && podeMoverNoPatio(funcionario, o.status, proximo) && (
                            <button type="button" disabled={movendoId === o.id} onClick={() => void moverNoPatio(o, proximo)} className="flex-1 rounded-lg bg-orange-500 px-2 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{movendoId === o.id ? 'Movendo...' : ROTULO[proximo] + ' →'}</button>
                          )}
                        </div>
                        {o.status === 'pronto' && <p className="text-xs text-gray-500">Abra o atendimento para confirmar a entrega.</p>}
                      </article>
                    )
                  })}
                </section>
              ))}
            </div>
          )
        ) : carregando ? (
          <div className="ofm-loading-card"><span className="ofm-loading-dot" /> Carregando atendimentos...</div>
        ) : visiveis.length === 0 ? (
          <div className="ofm-empty-state">
            <div className="ofm-empty-icon">⌕</div>
            <strong>{lista.length === 0 ? 'Sua oficina ainda não tem atendimentos.' : 'Nenhum atendimento encontrado.'}</strong>
            <p>{lista.length === 0 ? 'Quando você abrir uma ordem de serviço, ela aparecerá aqui.' : 'Experimente mudar os filtros ou buscar por outro termo.'}</p>
            {lista.length > 0 && filtrosAtivos > 0 && <button type="button" onClick={limparFiltros}>Limpar filtros e ver atendimentos</button>}
          </div>
        ) : (
          <div className="ofm-os-list">
            {visiveis.map((o) => (
              <Link key={o.id} to={'/os/' + o.id} className="ofm-os-card" data-status={o.status}>
                <div className="ofm-os-card-top">
                  <span className="ofm-os-number">OS <strong>#{o.numero}</strong></span>
                  <span className={'ofm-os-status ofm-os-status--' + o.status}>{ROTULO[o.status]}</span>
                </div>
                <div className="ofm-os-client">{o.clientes?.nome || 'Cliente não informado'}</div>
                <div className="ofm-os-vehicle">
                  {o.motos ? (
                    <>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="17" r="3" /><circle cx="18" cy="17" r="3" /><path d="m6 17 4-8h4l4 8m-8-8-2-3m6 3 2-3" /></svg>
                      <span>{nomeVeiculo(o.motos.tipo_veiculo)} · {formatarPlaca(o.motos.placa)}{o.motos.modelo ? ' · ' + o.motos.modelo : ''}</span>
                    </>
                  ) : <span>Veículo não informado</span>}
                </div>
                <div className="ofm-os-card-bottom">
                  <span className="ofm-os-date">Aberta em {dataBR(o.criado_em.slice(0, 10))}</span>
                  {!funcionario && <span className="ofm-os-value">{formatarMoeda(Number(o.valor_total ?? 0))}</span>}
                  <svg className="ofm-os-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
