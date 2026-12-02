import { useEffect, useState, type FormEvent } from 'react'
import CabecalhoPagina from '../components/CabecalhoPagina'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { formatarPlaca, mensagemErro, normalizarPlaca, validarAnoFabricacao, validarKmEntrada, validarPlaca, variantesBuscaPlaca } from '../lib/formatos'
import { botao, campo } from './Clientes'
import { useAuth } from '../hooks/useAuth'
import { nomeVeiculo, tipoInicial, tiposPermitidos, type TipoVeiculo } from '../lib/veiculos'

type VeiculoBusca = {
  id: string
  placa: string
  marca: string | null
  modelo: string | null
  km_atual: number | null
  tipo_veiculo: TipoVeiculo
  cliente_id: string
  clientes: { nome: string } | null
}

export default function NovaOS() {
  const nav = useNavigate()
  const { perfil } = useAuth()
  const tipoAtendimento = perfil?.oficina.tipo_atendimento ?? 'moto'
  const [placa, setPlaca] = useState('')
  const [achados, setAchados] = useState<VeiculoBusca[]>([])
  const [veiculo, setVeiculo] = useState<VeiculoBusca | null>(null)
  const [novo, setNovo] = useState(false)
  const [tipoNovo, setTipoNovo] = useState<TipoVeiculo | ''>(tipoInicial(tipoAtendimento) as TipoVeiculo | '')
  const [n, setN] = useState({ nome: '', telefone: '', marca: '', modelo: '', ano: '' })
  const [defeito, setDefeito] = useState('')
  const [km, setKm] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  useEffect(() => { setTipoNovo(tipoInicial(tipoAtendimento) as TipoVeiculo | '') }, [tipoAtendimento])

  useEffect(() => {
    let ativo = true
    const p = normalizarPlaca(placa)
    if (veiculo || novo || p.length < 2) {
      setAchados([])
      return () => { ativo = false }
    }
    supabase
      .from('motos')
      .select('id, placa, marca, modelo, km_atual, tipo_veiculo, cliente_id, clientes!motos_cliente_id_fkey(nome)')
      .or(variantesBuscaPlaca(p).map((placa) => `placa.ilike.%${placa}%`).join(','))
      .in('tipo_veiculo', tiposPermitidos(tipoAtendimento))
      .limit(8)
      .then(({ data, error }) => {
        if (!ativo) return
        if (error) {
          setAchados([])
          setErro('Não foi possível procurar essa placa. Tente novamente.')
        } else {
          setAchados((data ?? []) as unknown as VeiculoBusca[])
        }
      })
    return () => { ativo = false }
  }, [placa, veiculo, novo, tipoAtendimento])

  function escolher(item: VeiculoBusca) {
    setVeiculo(item)
    setNovo(false)
    setTipoNovo(item.tipo_veiculo)
    setPlaca(formatarPlaca(item.placa))
    if (item.km_atual != null) setKm(String(item.km_atual))
  }
  function trocar() {
    setVeiculo(null)
    setPlaca('')
    setKm('')
  }

  async function salvar(e: FormEvent) {
    e.preventDefault()
    setErro('')
    setSalvando(true)
    const kmNum = km ? Number(km) : null
    const erroKm = validarKmEntrada(kmNum, veiculo?.km_atual ?? null)
    if (erroKm) {
      setSalvando(false)
      return setErro(erroKm)
    }
    let clienteId = veiculo?.cliente_id ?? ''
    let veiculoId = veiculo?.id ?? ''
    let clienteNovo = false

    if (!veiculo) {
      if (!validarPlaca(placa)) {
        setSalvando(false)
        return setErro('Confira a placa. Exemplo: ABC1D23.')
      }
      if (!tipoNovo) {
        setSalvando(false)
        return setErro('Escolha se o veículo é uma moto ou um carro.')
      }
      const ano = n.ano.trim() ? Number(n.ano) : null
      const erroAno = validarAnoFabricacao(ano)
      if (erroAno) {
        setSalvando(false)
        return setErro(erroAno)
      }
      const { data: cli, error } = await supabase
        .from('clientes')
        .insert({ nome: n.nome.trim(), telefone: n.telefone })
        .select('id')
        .single()
      if (error || !cli) {
        setSalvando(false)
        return setErro(error ? mensagemErro(error) : 'Não foi possível salvar o cliente.')
      }
      clienteId = cli.id
      clienteNovo = true
      const { data: v, error: erroVeiculo } = await supabase
        .from('motos')
        .insert({
          cliente_id: cli.id,
          placa: normalizarPlaca(placa),
          marca: n.marca.trim() || null,
          modelo: n.modelo.trim() || null,
          ano,
          km_atual: kmNum,
          tipo_veiculo: tipoNovo,
        })
        .select('id')
        .single()
      if (erroVeiculo || !v) {
        await supabase.from('clientes').delete().eq('id', cli.id)
        setSalvando(false)
        return setErro('Não foi possível cadastrar o veículo. Confira os dados e tente novamente.')
      }
      veiculoId = v.id
    }

    const { data: os, error: erroOS } = await supabase
      .from('ordens_servico')
      .insert({
        cliente_id: clienteId,
        moto_id: veiculoId,
        defeito_relatado: defeito.trim() || null,
        km_entrada: kmNum,
      })
      .select('id')
      .single()
    if (erroOS || !os) {
      setSalvando(false)
      if (clienteNovo) {
        const apagarVeiculo = await supabase.from('motos').delete().eq('id', veiculoId)
        const apagarCliente = apagarVeiculo.error ? null : await supabase.from('clientes').delete().eq('id', clienteId)
        if (apagarVeiculo.error || apagarCliente?.error) {
          setErro('A ordem não foi criada. Confira o cadastro do cliente e do veículo antes de tentar novamente.')
        } else {
          setErro('A ordem não foi criada. Os dados provisórios foram desfeitos. Confira e tente novamente.')
        }
      } else {
        setErro('Não foi possível começar o atendimento. Confira os dados e tente novamente.')
      }
      return
    }
    if (veiculo && kmNum !== null) {
      const { error: erroKmAtual } = await supabase.from('motos').update({ km_atual: kmNum }).eq('id', veiculoId)
      nav(`/os/${os.id}`, {
        state: erroKmAtual
          ? { aviso: 'A ordem foi criada, mas não conseguimos atualizar a quilometragem do veículo. Confira o cadastro antes do próximo serviço.' }
          : null,
      })
      return
    }
    nav(`/os/${os.id}`)
  }

  const setNv = (k: keyof typeof n) => (e: { target: { value: string } }) => setN({ ...n, [k]: e.target.value })

  return (
    <form onSubmit={salvar} className="space-y-4">
      <CabecalhoPagina titulo="Novo atendimento" descricao="Vamos começar identificando o veículo. Digite a placa para procurar um cadastro existente ou incluir um novo." />

      <div className="space-y-2 rounded-xl bg-white p-4 shadow">
        <label className="text-sm font-medium text-gray-700">Placa do veículo</label>
        <div className="flex gap-2">
          <input
            className={campo}
            placeholder="Digite a placa"
            value={placa}
            onChange={(e) => { setPlaca(e.target.value); setNovo(false) }}
            disabled={!!veiculo}
            autoFocus
          />
          {veiculo && <button type="button" onClick={trocar} className="rounded-lg bg-gray-100 px-4">Trocar</button>}
        </div>

        {veiculo && (
          <p className="rounded-lg bg-green-50 p-3 text-green-800">
            Encontramos: <b>{nomeVeiculo(veiculo.tipo_veiculo)} · {formatarPlaca(veiculo.placa)}</b>
            <br />{veiculo.clientes?.nome} · {[veiculo.marca, veiculo.modelo].filter(Boolean).join(' ') || 'Sem marca e modelo informados'}
          </p>
        )}

        {!veiculo && achados.length > 0 && (
          <div className="space-y-1">
            <p className="text-sm text-gray-600">Encontramos estas placas. É uma delas?</p>
            <ul className="space-y-1">
              {achados.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => escolher(item)} className="w-full rounded-lg bg-gray-50 p-3 text-left active:bg-gray-100">
                    <b>{formatarPlaca(item.placa)}</b> · {item.clientes?.nome}
                    <span className="block text-sm text-gray-500">{nomeVeiculo(item.tipo_veiculo)} · {[item.marca, item.modelo].filter(Boolean).join(' ')}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {!veiculo && normalizarPlaca(placa).length >= 2 && (
          <button type="button" onClick={() => setNovo(!novo)} className="text-left text-orange-700 underline">
            {novo ? 'Voltar à busca' : 'Não encontrou? Cadastrar um cliente e veículo novos'}
          </button>
        )}
      </div>

      {novo && !veiculo && (
        <div className="space-y-3 rounded-xl bg-white p-4 shadow">
          <h2 className="font-semibold text-gray-800">Quem é o dono deste veículo?</h2>
          {tipoAtendimento === 'ambos' && (
            <label className="block text-sm font-medium text-gray-700">
              É uma moto ou um carro?
              <select className={campo} required value={tipoNovo} onChange={(e) => setTipoNovo(e.target.value as TipoVeiculo | '')}>
                <option value="">Escolha o tipo</option>
                <option value="moto">Moto</option>
                <option value="carro">Carro</option>
              </select>
            </label>
          )}
          <input className={campo} placeholder="Nome do cliente" required value={n.nome} onChange={setNv('nome')} />
          <input className={campo} placeholder="Telefone ou WhatsApp com DDD" inputMode="tel" value={n.telefone} onChange={setNv('telefone')} />
          <div className="grid grid-cols-2 gap-3">
            <input className={campo} placeholder="Marca" value={n.marca} onChange={setNv('marca')} />
            <input className={campo} placeholder="Modelo" value={n.modelo} onChange={setNv('modelo')} />
          </div>
          <input className={campo} placeholder="Ano (opcional)" inputMode="numeric" value={n.ano} onChange={setNv('ano')} />
        </div>
      )}

      {(veiculo || novo) && (
        <div className="space-y-3 rounded-xl bg-white p-4 shadow">
          <label className="block text-sm font-medium text-gray-700">
            O que precisa ser feito?
            <textarea className={campo + ' mt-1'} rows={3} placeholder="Conte o que o cliente explicou. Ex.: barulho ao frear." value={defeito} onChange={(e) => setDefeito(e.target.value)} />
          </label>
          <label className="block text-sm font-medium text-gray-700">
            Quilometragem atual (opcional)
            <input className={campo + ' mt-1'} placeholder="Ex.: 45.000" inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value.replace(/\D/g, ''))} />
          </label>
          <button className={botao + ' w-full'} disabled={salvando}>
            {salvando ? 'Criando...' : 'Começar atendimento'}
          </button>
        </div>
      )}

      {erro && <p role="alert" className="rounded-lg bg-red-100 p-3 text-red-700">{erro}</p>}
    </form>
  )
}
