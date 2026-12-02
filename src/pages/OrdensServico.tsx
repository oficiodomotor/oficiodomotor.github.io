import { useEffect, useMemo, useState } from 'react'
import CabecalhoPagina from '../components/CabecalhoPagina'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { formatarMoeda, formatarPlaca } from '../lib/formatos'
import { COR, ROTULO, STATUS, type StatusOS } from '../lib/status'
import { botao } from './Clientes'
import { nomeVeiculo } from '../lib/veiculos'
import { useAuth } from '../hooks/useAuth'

type OS = {
  id: string
  numero: number
  status: StatusOS
  valor_total?: number
  criado_em: string
  clientes: { nome: string } | null
  motos: { placa: string; modelo: string | null; tipo_veiculo: 'moto' | 'carro' } | null
}

export default function OrdensServico() {
  const { perfil } = useAuth()
  const funcionario = perfil?.papel === 'funcionario'
  const [lista, setLista] = useState<OS[]>([])
  const [filtro, setFiltro] = useState<'abertas' | StatusOS | 'todas'>('abertas')
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')

  useEffect(() => {
    supabase
      .from('ordens_servico')
      .select(funcionario ? 'id, numero, status, criado_em, clientes!ordens_servico_cliente_id_fkey(nome), motos!ordens_servico_moto_id_fkey(placa, modelo, tipo_veiculo)' : 'id, numero, status, valor_total, criado_em, clientes!ordens_servico_cliente_id_fkey(nome), motos!ordens_servico_moto_id_fkey(placa, modelo, tipo_veiculo)')
      .order('numero', { ascending: false })
      .limit(200)
      .then(({ data, error }) => {
        if (error) setErro(error.message)
        else setLista((data ?? []) as unknown as OS[])
        setCarregando(false)
      })
  }, [funcionario])

  const [busca, setBusca] = useState('')
  const [filtrosAbertos, setFiltrosAbertos] = useState(false)
  const [tipoVeiculo, setTipoVeiculo] = useState<'todos' | 'moto' | 'carro'>('todos')
  const [dataInicio, setDataInicio] = useState('')
  const [dataFim, setDataFim] = useState('')
  const [ordenacao, setOrdenacao] = useState<'recentes' | 'antigos' | 'maior_valor' | 'menor_valor'>('recentes')

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    return lista.filter((o) => {
      const statusOk = filtro === 'todas' ? true : filtro === 'abertas' ? o.status !== 'entregue' && o.status !== 'cancelado' : o.status === filtro
      const data = o.criado_em.slice(0, 10)
      const texto = [o.clientes?.nome ?? '', o.motos?.placa ?? '', o.motos?.modelo ?? '', String(o.numero), '#' + o.numero]
        .join(' ').toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      return statusOk
        && (!termo || texto.includes(termo))
        && (tipoVeiculo === 'todos' || o.motos?.tipo_veiculo === tipoVeiculo)
        && (!dataInicio || data >= dataInicio)
        && (!dataFim || data <= dataFim)
    }).sort((a, b) => {
      if (ordenacao === 'maior_valor') return Number(b.valor_total ?? 0) - Number(a.valor_total ?? 0)
      if (ordenacao === 'menor_valor') return Number(a.valor_total ?? 0) - Number(b.valor_total ?? 0)
      const diferenca = new Date(a.criado_em).getTime() - new Date(b.criado_em).getTime()
      return ordenacao === 'antigos' ? diferenca : -diferenca
    })
  }, [lista, filtro, busca, tipoVeiculo, dataInicio, dataFim, ordenacao])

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

  const chip = (ativo: boolean) =>
    `whitespace-nowrap rounded-full px-4 py-2 text-sm ${ativo ? 'bg-orange-500 text-white' : 'bg-white text-gray-700 shadow'}`

  return (
    <div className="space-y-4">
      <CabecalhoPagina
        titulo="Serviços"
        descricao="Acompanhe cada atendimento, veja em que etapa está e encontre rapidamente o histórico da oficina."
        acao={!funcionario ? <Link to="/os/nova" className={botao}>+ Novo serviço</Link> : undefined}
      />

      <div className="flex gap-2 overflow-x-auto pb-1">
        <button className={chip(filtro === 'abertas')} onClick={() => setFiltro('abertas')}>Abertas</button>
        {STATUS.map((s) => (
          <button key={s} className={chip(filtro === s)} onClick={() => setFiltro(s)}>{ROTULO[s]}</button>
        ))}
        <button className={chip(filtro === 'todas')} onClick={() => setFiltro('todas')}>Todas</button>
      </div>

      <div className="space-y-3 rounded-xl bg-white p-3 shadow">
        <label className="block text-sm font-medium text-gray-700">
          Busca rápida
          <input
            className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-3 text-base"
            placeholder="Nº do atendimento, cliente, placa ou modelo"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setFiltrosAbertos((aberto) => !aberto)}
            aria-expanded={filtrosAbertos}
            aria-controls="filtros-avancados-os"
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700"
          >
            {filtrosAbertos ? 'Ocultar filtros' : 'Filtros avançados'} {filtrosAtivos > 0 ? '· ' + filtrosAtivos + ' ativos' : ''}
          </button>
          {filtrosAtivos > 0 && <button type="button" onClick={limparFiltros} className="px-2 py-2 text-sm font-medium text-orange-700">Limpar filtros</button>}
        </div>
        {filtrosAbertos && (
          <div id="filtros-avancados-os" className="grid grid-cols-1 gap-3 border-t border-gray-100 pt-3 sm:grid-cols-2">
            <label className="text-sm text-gray-600">
              Tipo de veículo
              <select className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5" value={tipoVeiculo} onChange={(e) => setTipoVeiculo(e.target.value as typeof tipoVeiculo)}>
                <option value="todos">Motos e carros</option>
                <option value="moto">Somente motos</option>
                <option value="carro">Somente carros</option>
              </select>
              <span className="mt-1 block text-xs text-gray-500">Ajuda a separar os atendimentos por tipo de veículo.</span>
            </label>
            <label className="text-sm text-gray-600">
              Ordenar resultados
              <select className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5" value={ordenacao} onChange={(e) => setOrdenacao(e.target.value as typeof ordenacao)}>
                <option value="recentes">Mais recentes primeiro</option>
                <option value="antigos">Mais antigos primeiro</option>
                {!funcionario && <option value="maior_valor">Maior valor primeiro</option>}
                {!funcionario && <option value="menor_valor">Menor valor primeiro</option>}
              </select>
            </label>
            <label className="text-sm text-gray-600">
              A partir de
              <input type="date" className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5" value={dataInicio} max={dataFim || undefined} onChange={(e) => setDataInicio(e.target.value)} />
            </label>
            <label className="text-sm text-gray-600">
              Até
              <input type="date" className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5" value={dataFim} min={dataInicio || undefined} onChange={(e) => setDataFim(e.target.value)} />
            </label>
            <p className="text-xs text-gray-500 sm:col-span-2">Os filtros trabalham juntos. Exemplo: escolha um status, informe um período e digite a placa para encontrar exatamente o atendimento.</p>
          </div>
        )}
      </div>

      {erro && <p className="rounded-lg bg-red-100 p-3 text-red-700">{erro}</p>}

      {carregando ? (
        <p className="text-gray-600">Carregando...</p>
      ) : visiveis.length === 0 ? (
        <div className="rounded-xl bg-white p-4 text-sm text-gray-600 shadow">
          {lista.length === 0
            ? 'Ainda não há atendimentos cadastrados.'
            : 'Nenhum atendimento corresponde aos filtros escolhidos. Experimente mudar o status, o período ou limpar os filtros.'}
        </div>
      ) : (
        <>
        <p className="text-sm text-gray-500">{visiveis.length} {visiveis.length === 1 ? 'atendimento encontrado' : 'atendimentos encontrados'}</p>
        <ul className="space-y-2">
          {visiveis.map((o) => (
            <li key={o.id}>
              <Link to={`/os/${o.id}`} className="block rounded-xl bg-white p-4 shadow active:bg-gray-50">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-gray-800">Atendimento #{o.numero}</span>
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${COR[o.status]}`}>{ROTULO[o.status]}</span>
                </div>
                <div className="text-gray-700">{o.clientes?.nome}</div>
                <div className="flex justify-between text-sm text-gray-500">
                  <span>{o.motos ? `${nomeVeiculo(o.motos.tipo_veiculo)} · ${formatarPlaca(o.motos.placa)}${o.motos.modelo ? ' · ' + o.motos.modelo : ''}` : ''}</span>
                  {!funcionario && <span>{formatarMoeda(Number(o.valor_total ?? 0))}</span>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
        </>
      )}
    </div>
  )
}
