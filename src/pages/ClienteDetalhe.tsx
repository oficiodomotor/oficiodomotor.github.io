import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { formatarPlaca, formatarTelefone, mensagemErro, validarAnoFabricacao, validarPlaca } from '../lib/formatos'
import { botao, campo } from './Clientes'
import { useAuth } from '../hooks/useAuth'
import { nomeVeiculo, tipoInicial, tiposPermitidos, type TipoVeiculo } from '../lib/veiculos'

type Veiculo = {
  id: string
  placa: string
  marca: string | null
  modelo: string | null
  ano: number | null
  cor: string | null
  km_atual: number | null
  tipo_veiculo: TipoVeiculo
}
type Cliente = { id: string; nome: string; telefone: string | null; observacoes: string | null }

export default function ClienteDetalhe() {
  const { id } = useParams()
  const nav = useNavigate()
  const { perfil } = useAuth()
  const tipoAtendimento = perfil?.oficina.tipo_atendimento ?? 'moto'
  const permitidos = tiposPermitidos(tipoAtendimento)
  const [cli, setCli] = useState<Cliente | null>(null)
  const [veiculos, setVeiculos] = useState<Veiculo[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [ok, setOk] = useState('')
  const [dados, setDados] = useState({ nome: '', telefone: '', observacoes: '' })
  const [addVeiculo, setAddVeiculo] = useState(false)
  const [v, setV] = useState({
    placa: '', marca: '', modelo: '', ano: '', cor: '', km: '',
    tipo: tipoInicial(tipoAtendimento) as TipoVeiculo | '',
  })

  async function carregar() {
    try {
      const { data: c, error: erroCliente } = await supabase
        .from('clientes')
        .select('id, nome, telefone, observacoes')
        .eq('id', id!)
        .maybeSingle()
      if (erroCliente) {
        setErro('Não foi possível carregar o cliente. Tente novamente.')
        setCli(null)
        return
      }
      if (!c) {
        setCli(null)
        setVeiculos([])
        return
      }
      setCli(c)
      setDados({ nome: c.nome, telefone: formatarTelefone(c.telefone), observacoes: c.observacoes ?? '' })
      const { data: lista, error: erroVeiculos } = await supabase
        .from('motos')
        .select('id, placa, marca, modelo, ano, cor, km_atual, tipo_veiculo')
        .eq('cliente_id', c.id)
        .order('criado_em')
      if (erroVeiculos) {
        setVeiculos([])
        setErro('Não foi possível carregar os veículos deste cliente.')
      } else {
        setVeiculos((lista ?? []) as Veiculo[])
      }
    } catch {
      setErro('Não foi possível carregar o cadastro. Confira sua conexão e tente novamente.')
    } finally {
      setCarregando(false)
    }
  }
  useEffect(() => { void carregar() }, [id])
  useEffect(() => { setV((anterior) => ({ ...anterior, tipo: tipoInicial(tipoAtendimento) as TipoVeiculo | '' })) }, [tipoAtendimento])

  async function salvarCliente(e: FormEvent) {
    e.preventDefault()
    setErro('')
    setOk('')
    const { error } = await supabase
      .from('clientes')
      .update({ nome: dados.nome.trim(), telefone: dados.telefone, observacoes: dados.observacoes.trim() || null })
      .eq('id', id!)
    if (error) setErro('Não foi possível salvar os dados. Tente novamente.')
    else {
      setOk('Pronto! Os dados foram salvos.')
      carregar()
    }
  }

  async function salvarVeiculo(e: FormEvent) {
    e.preventDefault()
    setErro('')
    const tipo = (v.tipo || tipoInicial(tipoAtendimento)) as TipoVeiculo
    if (!tipo || !permitidos.includes(tipo)) return setErro('Escolha se o veículo é uma moto ou um carro.')
    if (!validarPlaca(v.placa)) return setErro('Confira a placa. Exemplo: ABC1D23.')
    const ano = v.ano.trim() ? Number(v.ano) : null
    const kmAtual = v.km.trim() ? Number(v.km) : null
    const erroAno = validarAnoFabricacao(ano)
    if (erroAno) return setErro(erroAno)
    if (kmAtual !== null && (!Number.isSafeInteger(kmAtual) || kmAtual < 0)) {
      return setErro('Informe uma quilometragem válida.')
    }
    const { error } = await supabase.from('motos').insert({
      cliente_id: id!,
      placa: v.placa.replace(/[^A-Za-z0-9]/g, '').toUpperCase(),
      marca: v.marca.trim() || null,
      modelo: v.modelo.trim() || null,
      ano,
      cor: v.cor.trim() || null,
      km_atual: kmAtual,
      tipo_veiculo: tipo,
    })
    if (error) return setErro(mensagemErro(error))
    setV({ placa: '', marca: '', modelo: '', ano: '', cor: '', km: '', tipo: tipoInicial(tipoAtendimento) as TipoVeiculo | '' })
    setAddVeiculo(false)
    setOk('Veículo cadastrado.')
    carregar()
  }

  async function removerVeiculo(veiculo: Veiculo) {
    if (!confirm(`Remover este ${nomeVeiculo(veiculo.tipo_veiculo)} (${formatarPlaca(veiculo.placa)})?`)) return
    const { error } = await supabase.from('motos').delete().eq('id', veiculo.id)
    if (error) setErro('Não foi possível remover o veículo. Ele pode estar ligado a uma ordem de serviço.')
    else carregar()
  }

  async function removerCliente() {
    if (!confirm('Remover este cliente? Os veículos e serviços ligados a ele também podem impedir a remoção.')) return
    const { error } = await supabase.from('clientes').delete().eq('id', id!)
    if (error) setErro('Não foi possível remover este cliente. Confira se há serviços registrados para ele.')
    else nav('/clientes')
  }

  const setD = (k: keyof typeof dados) => (e: { target: { value: string } }) => setDados({ ...dados, [k]: e.target.value })
  const setVField = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value })

  if (carregando) return <p className="text-gray-600">Carregando cadastro...</p>
  if (!cli) return <p className="text-gray-600">Cliente não encontrado. <Link className="text-orange-600" to="/clientes">Voltar</Link></p>

  return (
    <div className="ofm-client-detail space-y-5">
      <Link to="/clientes" className="text-orange-600">← Voltar para clientes</Link>
      <div className="ofm-client-detail-heading"><h1 className="text-2xl font-bold text-gray-800">{cli.nome}</h1><span className="text-xs font-semibold tracking-widest text-amber-300">CADASTRO DO CLIENTE</span></div>

      {erro && <p role="alert" className="rounded-lg bg-red-100 p-3 text-red-700">{erro}</p>}
      {ok && <p role="status" className="rounded-lg bg-green-100 p-3 text-green-700">{ok}</p>}

      <form onSubmit={salvarCliente} className="ofm-client-form space-y-3">
        <h2 className="font-semibold text-gray-800">Dados do cliente</h2>
        <input className={campo} required value={dados.nome} onChange={setD('nome')} placeholder="Nome" />
        <input className={campo} inputMode="tel" value={dados.telefone} onChange={setD('telefone')} placeholder="Telefone ou WhatsApp com DDD" />
        <textarea className={campo} rows={2} value={dados.observacoes} onChange={setD('observacoes')} placeholder="Alguma observação? (opcional)" />
        <button className={botao + ' w-full'}>Salvar dados</button>
      </form>

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-gray-800">Veículos</h2>
            <p className="text-xs text-gray-500">{veiculos.length} cadastrado(s)</p>
          </div>
          <button type="button" className={botao} onClick={() => setAddVeiculo(!addVeiculo)}>{addVeiculo ? 'Cancelar' : '+ Adicionar veículo'}</button>
        </div>

        {addVeiculo && (
          <form onSubmit={salvarVeiculo} className="ofm-client-form space-y-3">
            {tipoAtendimento === 'ambos' && (
              <label className="block text-sm font-medium text-gray-700">
                É uma moto ou um carro?
                <select className={campo} required value={v.tipo} onChange={setVField('tipo')}>
                  <option value="">Escolha o tipo</option>
                  <option value="moto">Moto</option>
                  <option value="carro">Carro</option>
                </select>
              </label>
            )}
            <input className={campo} required placeholder="Placa" value={v.placa} onChange={setVField('placa')} />
            <div className="grid grid-cols-2 gap-3">
              <input className={campo} placeholder="Marca (opcional)" value={v.marca} onChange={setVField('marca')} />
              <input className={campo} placeholder="Modelo (opcional)" value={v.modelo} onChange={setVField('modelo')} />
              <input className={campo} placeholder="Ano (opcional)" inputMode="numeric" value={v.ano} onChange={setVField('ano')} />
              <input className={campo} placeholder="Cor (opcional)" value={v.cor} onChange={setVField('cor')} />
            </div>
            <input className={campo} placeholder="Quilometragem atual (opcional)" inputMode="numeric" value={v.km} onChange={setVField('km')} />
            <button className={botao + ' w-full'}>Salvar veículo</button>
          </form>
        )}

        {veiculos.length === 0 ? (
          <p className="rounded-xl bg-white p-4 text-gray-600">Este cliente ainda não tem veículos cadastrados.</p>
        ) : (
          <ul className="space-y-2">
            {veiculos.map((veiculo) => (
              <li key={veiculo.id} className="ofm-client-vehicle-card flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold text-gray-800">{nomeVeiculo(veiculo.tipo_veiculo)} · {formatarPlaca(veiculo.placa)}</div>
                  <div className="text-sm text-gray-600">{[veiculo.marca, veiculo.modelo, veiculo.ano, veiculo.cor].filter(Boolean).join(' · ') || 'Detalhes não informados'}</div>
                  {veiculo.km_atual != null && <div className="text-sm text-gray-500">{veiculo.km_atual.toLocaleString('pt-BR')} km</div>}
                </div>
                <button type="button" onClick={() => removerVeiculo(veiculo)} className="text-sm text-red-600">Remover</button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="ofm-client-history-card">
        <h2 className="text-lg font-semibold text-gray-800">Histórico de serviços</h2>
        <p className="text-gray-600">Os serviços feitos para este cliente aparecem aqui quando estiverem registrados.</p>
      </div>

      <button type="button" onClick={removerCliente} className="text-sm text-red-600">Remover cliente</button>
    </div>
  )
}
