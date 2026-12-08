import { useEffect, useMemo, useState, type FormEvent } from 'react'
import CabecalhoPagina from '../components/CabecalhoPagina'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { formatarPlaca, formatarTelefone, mensagemErro, normalizarPlaca, validarAnoFabricacao, validarPlaca } from '../lib/formatos'
import { useAuth } from '../hooks/useAuth'
import { nomeVeiculo, tiposPermitidos, tipoInicial, type TipoVeiculo } from '../lib/veiculos'

type Veiculo = { id: string; placa: string; marca: string | null; modelo: string | null; tipo_veiculo: TipoVeiculo }
type Cliente = { id: string; nome: string; telefone: string | null; motos: Veiculo[] }

export const campo = 'w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-base'
export const botao = 'rounded-lg bg-orange-500 px-5 py-3 font-semibold text-white disabled:opacity-50'

export default function Clientes() {
  const nav = useNavigate()
  const { perfil } = useAuth()
  const tipoAtendimento = perfil?.oficina.tipo_atendimento ?? 'moto'
  const permitidos = tiposPermitidos(tipoAtendimento)
  const [lista, setLista] = useState<Cliente[]>([])
  const [busca, setBusca] = useState('')
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [novo, setNovo] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [f, setF] = useState({
    nome: '', telefone: '', placa: '', marca: '', modelo: '', ano: '',
    tipoVeiculo: tipoInicial(tipoAtendimento) as TipoVeiculo | '',
  })

  async function carregar() {
    const { data, error } = await supabase
      .from('clientes')
      .select('id, nome, telefone, motos!motos_cliente_id_fkey(id, placa, marca, modelo, tipo_veiculo)')
      .order('nome')
    if (error) setErro('Não foi possível carregar os clientes. Tente novamente.')
    else setLista((data ?? []) as Cliente[])
    setCarregando(false)
  }
  useEffect(() => { void carregar() }, [])
  useEffect(() => { setF((anterior) => ({ ...anterior, tipoVeiculo: tipoInicial(tipoAtendimento) as TipoVeiculo | '' })) }, [tipoAtendimento])

  const filtrada = useMemo(() => {
    const q = busca.trim().toLowerCase()
    const qp = normalizarPlaca(busca).toLowerCase()
    if (!q) return lista
    return lista.filter((c) =>
      c.nome.toLowerCase().includes(q) ||
      (qp && c.motos.some((v) => v.placa.toLowerCase().includes(qp))),
    )
  }, [lista, busca])

  async function salvar(e: FormEvent) {
    e.preventDefault()
    setErro('')
    setSalvando(true)
    if (f.placa.trim() && !validarPlaca(f.placa)) {
      setSalvando(false)
      return setErro('Confira a placa. Exemplo: ABC1D23.')
    }
    const tipoVeiculo = (f.tipoVeiculo || tipoInicial(tipoAtendimento)) as TipoVeiculo
    if (f.placa.trim() && !tipoVeiculo) {
      setSalvando(false)
      return setErro('Escolha se é moto ou carro.')
    }
    if (f.placa.trim() && !permitidos.includes(tipoVeiculo)) {
      setSalvando(false)
      return setErro('Esse tipo de veículo não está habilitado para sua oficina.')
    }
    const ano = f.ano.trim() ? Number(f.ano) : null
    const erroAno = validarAnoFabricacao(ano)
    if (erroAno) {
      setSalvando(false)
      return setErro(erroAno)
    }
    const { data: cli, error } = await supabase
      .from('clientes')
      .insert({ nome: f.nome.trim(), telefone: f.telefone })
      .select('id')
      .single()
    if (error || !cli) {
      setErro(error ? mensagemErro(error) : 'Não foi possível salvar o cliente.')
      setSalvando(false)
      return
    }
    if (f.placa.trim()) {
      const { error: e2 } = await supabase.from('motos').insert({
        cliente_id: cli.id,
        placa: normalizarPlaca(f.placa),
        marca: f.marca.trim() || null,
        modelo: f.modelo.trim() || null,
        ano,
        tipo_veiculo: tipoVeiculo,
      })
      if (e2) {
        setErro('O cliente foi salvo, mas não conseguimos salvar o veículo. Você pode adicioná-lo depois.')
        setSalvando(false)
        carregar()
        return
      }
    }
    nav(`/clientes/${cli.id}`)
  }

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  return (
    <div className="ofm-clients-page flex flex-col space-y-4">
      <CabecalhoPagina
        titulo="Clientes"
        descricao="Encontre seus clientes, consulte os veículos cadastrados e mantenha os contatos da oficina organizados."
        acao={<button className={botao} onClick={() => setNovo(!novo)}>{novo ? 'Cancelar' : '+ Novo cliente'}</button>}
      />

      {novo && (
        <form onSubmit={salvar} className="ofm-client-form space-y-3">
          <h2 className="font-semibold text-gray-800">Dados do cliente</h2>
          <input className={campo} placeholder="Nome do cliente" required value={f.nome} onChange={set('nome')} />
          <input className={campo} placeholder="Telefone ou WhatsApp com DDD" inputMode="tel" value={f.telefone} onChange={set('telefone')} />
          <div className="border-t pt-3">
            <h3 className="font-semibold text-gray-800">Veículo (opcional)</h3>
            <p className="mb-2 text-sm text-gray-500">Pode cadastrar agora ou deixar para depois.</p>
            {tipoAtendimento === 'ambos' && (
              <label className="mb-2 block text-sm font-medium text-gray-700">
                Este veículo é:
                <select className={campo} value={f.tipoVeiculo} onChange={set('tipoVeiculo')} required={!!f.placa.trim()}>
                  <option value="">Escolha: moto ou carro</option>
                  <option value="moto">Moto</option>
                  <option value="carro">Carro</option>
                </select>
              </label>
            )}
            <input className={campo} placeholder="Placa (se quiser cadastrar)" value={f.placa} onChange={set('placa')} />
            <div className="mt-3 grid grid-cols-2 gap-3">
              <input className={campo} placeholder="Marca" value={f.marca} onChange={set('marca')} />
              <input className={campo} placeholder="Modelo" value={f.modelo} onChange={set('modelo')} />
            </div>
            <input className={campo + ' mt-3'} placeholder="Ano (opcional)" inputMode="numeric" value={f.ano} onChange={set('ano')} />
          </div>
          <button className={botao + ' w-full'} disabled={salvando}>
            {salvando ? 'Salvando...' : 'Salvar cliente'}
          </button>
        </form>
      )}

      {erro && <p role="alert" className="rounded-lg bg-red-100 p-3 text-red-700">{erro}</p>}

      <label className="ofm-clients-search"><span className="sr-only">Buscar cliente pelo nome ou veículo pela placa</span><svg viewBox="0 0 24 24" aria-hidden="true" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.2 4.2" /></svg><input placeholder="Buscar cliente pelo nome ou placa do veículo" value={busca} onChange={(e) => setBusca(e.target.value)} /></label>

      {carregando ? (
        <p className="text-gray-600">Carregando clientes...</p>
      ) : filtrada.length === 0 ? (
        <div className="ofm-client-empty p-5 text-center">
          <p className="font-medium text-gray-800">{lista.length === 0 ? 'Ainda não há clientes cadastrados.' : 'Não encontramos esse cliente.'}</p>
          <p className="mt-1 text-sm text-gray-500">{lista.length === 0 ? 'Toque em “Novo cliente” para começar.' : 'Confira o nome ou a placa e tente novamente.'}</p>
        </div>
      ) : (
        <ul className="ofm-client-list">
          {filtrada.map((c) => (
            <li key={c.id}>
              <Link to={`/clientes/${c.id}`} className="ofm-client-card">
                <div className="ofm-client-card-name">{c.nome}</div>
                <div className="ofm-client-card-meta">{formatarTelefone(c.telefone) || 'Telefone não informado'}</div>
                {c.motos.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {c.motos.map((v) => (
                      <span key={v.id} className="ofm-client-vehicle rounded-full px-3 py-1 text-xs">
                        {nomeVeiculo(v.tipo_veiculo)} · {formatarPlaca(v.placa)}{v.modelo ? ' · ' + v.modelo : ''}
                      </span>
                    ))}
                  </div>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
