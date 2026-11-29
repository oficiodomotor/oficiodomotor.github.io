import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { formatarMoeda, lerNumeroEstrito, mensagemErro } from '../lib/formatos'
import { rotuloAplicacao, type TipoAtendimento } from '../lib/veiculos'
import { useAuth } from '../hooks/useAuth'
import { botao, campo } from './Clientes'

type Servico = { id: string; nome: string; valor_padrao: number; tipo_veiculo: TipoAtendimento }
type Formulario = { nome: string; valor: string; tipoVeiculo: TipoAtendimento }
const vazio = (tipo: TipoAtendimento): Formulario => ({ nome: '', valor: '', tipoVeiculo: tipo })

export default function CatalogoServicos() {
  const { perfil } = useAuth()
  const tipoAtendimento = perfil?.oficina.tipo_atendimento ?? 'moto'
  const [lista, setLista] = useState<Servico[]>([])
  const [busca, setBusca] = useState('')
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [aberto, setAberto] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [f, setF] = useState<Formulario>(() => vazio(tipoAtendimento))
  const [salvando, setSalvando] = useState(false)

  async function carregar() {
    setErro('')
    const { data, error } = await supabase
      .from('servicos_catalogo')
      .select('id, nome, valor_padrao, tipo_veiculo')
      .order('nome')
    if (error) setErro(mensagemErro(error))
    else setLista((data ?? []) as Servico[])
    setCarregando(false)
  }
  useEffect(() => { void carregar() }, [])

  function abrirNovo() {
    setEditId(null)
    setF(vazio(tipoAtendimento))
    setAberto(true)
  }
  function editar(s: Servico) {
    setEditId(s.id)
    setF({ nome: s.nome, valor: String(s.valor_padrao).replace('.', ','), tipoVeiculo: s.tipo_veiculo })
    setAberto(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  function fechar() {
    setAberto(false)
    setEditId(null)
    setF(vazio(tipoAtendimento))
  }

  async function salvar(e: FormEvent) {
    e.preventDefault()
    setErro('')
    const tipoVeiculo = editId ? f.tipoVeiculo : tipoAtendimento === 'ambos' ? f.tipoVeiculo : tipoAtendimento
    if (!tipoVeiculo) return setErro('Escolha para qual tipo de veículo este serviço será usado.')
    const valor = lerNumeroEstrito(f.valor)
    if (f.valor.trim() && (valor === null || valor < 0)) return setErro('Informe um valor válido e igual ou maior que zero.')
    setSalvando(true)
    const dados = { nome: f.nome.trim(), valor_padrao: valor ?? 0, tipo_veiculo: tipoVeiculo }
    const { error } = editId
      ? await supabase.from('servicos_catalogo').update(dados).eq('id', editId)
      : await supabase.from('servicos_catalogo').insert(dados)
    setSalvando(false)
    if (error) return setErro(mensagemErro(error))
    fechar()
    await carregar()
  }

  async function remover(s: Servico) {
    if (!window.confirm(`Remover "${s.nome}" do catálogo? Os serviços já registrados não serão alterados.`)) return
    const { error } = await supabase.from('servicos_catalogo').delete().eq('id', s.id)
    if (error) setErro(mensagemErro(error))
    else await carregar()
  }

  const q = busca.trim().toLowerCase()
  const filtrada = q ? lista.filter((s) => s.nome.toLowerCase().includes(q)) : lista

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <h2 className="font-semibold text-gray-800">Serviços que você faz</h2>
        <p className="mt-1 text-sm text-gray-600">Salve os serviços mais comuns e seus valores. Na hora de atender, você escolhe um item pronto ou digita outro.</p>
      </div>

      <div className="flex items-center justify-between gap-3">
        <input className={campo} placeholder="Buscar serviço pelo nome" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <button className={botao + ' whitespace-nowrap'} onClick={aberto ? fechar : abrirNovo}>
          {aberto ? 'Cancelar' : '+ Novo serviço'}
        </button>
      </div>

      {aberto && (
        <form onSubmit={salvar} className="space-y-3 rounded-xl bg-white p-4 shadow">
          <h3 className="font-semibold text-gray-800">{editId ? 'Editar serviço' : 'Adicionar serviço ao catálogo'}</h3>
          <input className={campo} placeholder="Ex.: Troca de óleo, revisão ou alinhamento" required value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} />
          <input className={campo} placeholder="Valor padrão (R$) — opcional" inputMode="decimal" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} />
          {tipoAtendimento === 'ambos' || Boolean(editId) ? (
            <label className="block text-sm font-medium text-gray-700">
              Este serviço serve para:
              <select className={campo} value={f.tipoVeiculo} onChange={(e) => setF({ ...f, tipoVeiculo: e.target.value as TipoAtendimento })}>
                <option value="moto">Somente motos</option>
                <option value="carro">Somente carros</option>
                <option value="ambos">Motos e carros</option>
              </select>
            </label>
          ) : (
            <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">Este serviço será usado em {tipoAtendimento === 'moto' ? 'motos' : 'carros'}.</p>
          )}
          <button className={botao + ' w-full'} disabled={salvando}>
            {salvando ? 'Salvando...' : editId ? 'Salvar alterações' : 'Salvar serviço'}
          </button>
        </form>
      )}

      {erro && <p role="alert" className="rounded-lg bg-red-100 p-3 text-red-700">{erro}</p>}

      {carregando ? (
        <p className="text-gray-600">Carregando serviços...</p>
      ) : filtrada.length === 0 ? (
        <div className="rounded-xl bg-white p-4 text-gray-600 shadow">
          {lista.length === 0 ? 'Seu catálogo ainda está vazio. Cadastre os serviços que você mais faz.' : 'Nenhum serviço encontrado.'}
        </div>
      ) : (
        <ul className="space-y-2">
          {filtrada.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 rounded-xl bg-white p-4 shadow">
              <div className="min-w-0">
                <div className="font-semibold text-gray-800">{s.nome}</div>
                <div className="text-sm text-gray-600">{formatarMoeda(s.valor_padrao)}</div>
                <span className="mt-1 inline-block rounded-full bg-gray-100 px-2 py-1 text-xs text-gray-600">{rotuloAplicacao(s.tipo_veiculo)}</span>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => editar(s)} className="rounded-lg bg-gray-100 px-3 py-2 text-sm">Editar</button>
                <button type="button" onClick={() => remover(s)} className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Remover</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
