import { useEffect, useRef, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { formatarMoeda, lerNumeroEstrito, mensagemErro } from '../lib/formatos'
import { rotuloAplicacao, type TipoAtendimento } from '../lib/veiculos'
import { useAuth } from '../hooks/useAuth'
import { botao, campo } from './Clientes'

type Peca = {
  id: string
  nome: string
  codigo: string | null
  preco_venda: number
  quantidade_estoque: number
  estoque_minimo: number
  tipo_veiculo: TipoAtendimento
}
type MovimentoEstoque = { id: string; origem: string; quantidade_delta: number; saldo_anterior: number; saldo_posterior: number; motivo: string; criado_em: string; os_id: string | null }
type Formulario = { nome: string; codigo: string; preco: string; qtd: string; min: string; tipoVeiculo: TipoAtendimento }
const vazio = (tipo: TipoAtendimento): Formulario => ({ nome: '', codigo: '', preco: '', qtd: '0', min: '0', tipoVeiculo: tipo })
const baixo = (p: Peca) => p.quantidade_estoque <= p.estoque_minimo

export default function CatalogoPecas() {
  const { perfil } = useAuth()
  const tipoAtendimento = perfil?.oficina.tipo_atendimento ?? 'moto'
  const [lista, setLista] = useState<Peca[]>([])
  const [busca, setBusca] = useState('')
  const [soBaixo, setSoBaixo] = useState(false)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [aberto, setAberto] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [f, setF] = useState<Formulario>(() => vazio(tipoAtendimento))
  const [salvando, setSalvando] = useState(false)
  const [ajusteId, setAjusteId] = useState<string | null>(null)
  const [ajusteQtd, setAjusteQtd] = useState('')
  const [ajusteMotivo, setAjusteMotivo] = useState('')
  const [ajustando, setAjustando] = useState(false)
  const [historicoId, setHistoricoId] = useState<string | null>(null)
  const [historico, setHistorico] = useState<MovimentoEstoque[]>([])
  const [carregandoHistorico, setCarregandoHistorico] = useState(false)
  const [erroHistorico, setErroHistorico] = useState('')
  const historicoRequestId = useRef(0)

  async function carregar() {
    setErro('')
    const { data, error } = await supabase
      .from('pecas')
      .select('id, nome, codigo, preco_venda, quantidade_estoque, estoque_minimo, tipo_veiculo')
      .order('nome')
    if (error) setErro(mensagemErro(error))
    else setLista((data ?? []) as Peca[])
    setCarregando(false)
  }
  useEffect(() => { void carregar() }, [])

  function fechar() {
    setAberto(false)
    setEditId(null)
    setF(vazio(tipoAtendimento))
  }
  function abrirNova() {
    setEditId(null)
    setF(vazio(tipoAtendimento))
    setAberto(true)
  }
  function editar(p: Peca) {
    setEditId(p.id)
    setF({
      nome: p.nome,
      codigo: p.codigo ?? '',
      preco: String(p.preco_venda).replace('.', ','),
      qtd: String(p.quantidade_estoque),
      min: String(p.estoque_minimo),
      tipoVeiculo: p.tipo_veiculo,
    })
    setAberto(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function salvar(e: FormEvent) {
    e.preventDefault()
    setErro('')
    const tipoVeiculo = editId ? f.tipoVeiculo : tipoAtendimento === 'ambos' ? f.tipoVeiculo : tipoAtendimento
    const preco = lerNumeroEstrito(f.preco)
    const quantidade = lerNumeroEstrito(f.qtd)
    const minimo = lerNumeroEstrito(f.min)
    if (f.preco.trim() && (preco === null || preco < 0)) return setErro('Informe um preço válido e igual ou maior que zero.')
    if (!editId && (quantidade === null || !Number.isSafeInteger(quantidade) || quantidade < 0)) return setErro('A quantidade em estoque deve ser um número inteiro igual ou maior que zero.')
    if (minimo === null || !Number.isSafeInteger(minimo) || minimo < 0) return setErro('O estoque mínimo deve ser um número inteiro igual ou maior que zero.')
    if (!tipoVeiculo) return setErro('Escolha para qual veículo esta peça será usada.')

    setSalvando(true)
    const dados = {
      nome: f.nome.trim(),
      codigo: f.codigo.trim() || null,
      preco_venda: preco ?? 0,
      estoque_minimo: minimo,
      tipo_veiculo: tipoVeiculo,
    }
    const { error } = editId
      ? await supabase.from('pecas').update(dados).eq('id', editId)
      : await supabase.from('pecas').insert({ ...dados, quantidade_estoque: quantidade ?? 0 })
    setSalvando(false)
    if (error) return setErro(mensagemErro(error))
    fechar()
    await carregar()
  }

  async function ajustarEstoque(p: Peca) {
    const quantidade = lerNumeroEstrito(ajusteQtd)
    const motivo = ajusteMotivo.trim()
    if (quantidade === null || !Number.isSafeInteger(quantidade) || quantidade < 0) return setErro('Informe uma quantidade inteira igual ou maior que zero.')
    if (motivo.length < 5) return setErro('Explique o motivo do ajuste (mínimo de 5 caracteres).')
    setErro('')
    setAjustando(true)
    const { error } = await supabase.rpc('ajustar_estoque_peca', {
      p_peca_id: p.id,
      p_nova_quantidade: quantidade,
      p_motivo: motivo,
    })
    setAjustando(false)
    if (error) return setErro(mensagemErro(error))
    setAjusteId(null)
    setAjusteQtd('')
    setAjusteMotivo('')
    await carregar()
  }

  async function alternarHistorico(p: Peca) {
    if (historicoId === p.id) {
      historicoRequestId.current += 1
      setHistoricoId(null)
      setHistorico([])
      setCarregandoHistorico(false)
      return
    }
    const requestId = ++historicoRequestId.current
    setHistoricoId(p.id)
    setHistorico([])
    setErroHistorico('')
    setCarregandoHistorico(true)
    const { data, error } = await supabase
      .from('movimentacoes_estoque')
      .select('id, origem, quantidade_delta, saldo_anterior, saldo_posterior, motivo, criado_em, os_id')
      .eq('peca_id', p.id)
      .order('criado_em', { ascending: false })
      .limit(20)
    if (requestId !== historicoRequestId.current) return
    setCarregandoHistorico(false)
    if (error) setErroHistorico(mensagemErro(error))
    else setHistorico((data ?? []) as MovimentoEstoque[])
  }

  async function remover(p: Peca) {
    if (!window.confirm(`Remover "${p.nome}" do catálogo? Se esta peça estiver vinculada a algum atendimento, a exclusão será bloqueada para preservar o histórico.`)) return
    const { error } = await supabase.from('pecas').delete().eq('id', p.id)
    if (error) setErro(error.code === '23503'
      ? 'Esta peça está vinculada a um ou mais atendimentos e não pode ser removida. Preserve o cadastro para manter o histórico.'
      : mensagemErro(error))
    else await carregar()
  }

  const set = (k: keyof Formulario) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const q = busca.trim().toLowerCase()
  const qtdBaixo = lista.filter(baixo).length
  const filtrada = lista.filter((p) =>
    (!q || p.nome.toLowerCase().includes(q) || (p.codigo ?? '').toLowerCase().includes(q)) &&
    (!soBaixo || baixo(p)),
  )

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <h2 className="font-semibold text-gray-800">Peças e materiais</h2>
        <p className="mt-1 text-sm text-gray-600">Veja o que tem disponível, defina um mínimo e receba um alerta quando precisar repor.</p>
      </div>

      <div className="flex items-center justify-between gap-3">
        <input className={campo} placeholder="Buscar por nome ou código" value={busca} onChange={(e) => setBusca(e.target.value)} />
        {perfil?.papel === 'dono' && <button className={botao + ' whitespace-nowrap'} onClick={aberto ? fechar : abrirNova}>
          {aberto ? 'Cancelar' : '+ Nova peça'}
        </button>}
      </div>

      {qtdBaixo > 0 && (
        <button
          type="button"
          onClick={() => setSoBaixo(!soBaixo)}
          className="w-full rounded-lg bg-red-100 p-3 text-left text-red-700"
        >
          <b>{qtdBaixo}</b> {qtdBaixo === 1 ? 'item precisa de reposição' : 'itens precisam de reposição'}.
          <span className="ml-1 underline">{soBaixo ? 'Mostrar todo o estoque' : 'Ver itens'}</span>
        </button>
      )}

      {aberto && perfil?.papel === 'dono' && (
        <form onSubmit={salvar} className="space-y-3 rounded-xl bg-white p-4 shadow">
          <h3 className="font-semibold text-gray-800">{editId ? 'Editar item' : 'Adicionar ao estoque'}</h3>
          <input className={campo} placeholder="Nome da peça ou material" required value={f.nome} onChange={set('nome')} />
          <input className={campo} placeholder="Código ou referência (opcional)" value={f.codigo} onChange={set('codigo')} />
          <input className={campo} placeholder="Preço de venda (R$) — opcional" inputMode="decimal" value={f.preco} onChange={set('preco')} />
          {tipoAtendimento === 'ambos' || Boolean(editId) ? (
            <label className="block text-sm font-medium text-gray-700">
              Este item serve para:
              <select className={campo} value={f.tipoVeiculo} onChange={set('tipoVeiculo')}>
                <option value="moto">Somente motos</option>
                <option value="carro">Somente carros</option>
                <option value="ambos">Motos e carros</option>
              </select>
            </label>
          ) : (
            <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">Este item será usado em {tipoAtendimento === 'moto' ? 'motos' : 'carros'}.</p>
          )}
          <div className="grid grid-cols-2 gap-3">
            {!editId && <label className="text-sm text-gray-600">
              Quantos tem agora?
              <input className={campo} inputMode="numeric" value={f.qtd} onChange={set('qtd')} />
            </label>}
            {editId && <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">O saldo atual não é alterado ao editar os dados da peça. Use “Ajustar estoque” para registrar uma movimentação com justificativa.</p>}
            <label className="text-sm text-gray-600">
              Avisar quando chegar a:
              <input className={campo} inputMode="numeric" value={f.min} onChange={set('min')} />
            </label>
          </div>
          <button className={botao + ' w-full'} disabled={salvando}>
            {salvando ? 'Salvando...' : editId ? 'Salvar alterações' : 'Salvar no estoque'}
          </button>
        </form>
      )}

      {erro && <p role="alert" className="rounded-lg bg-red-100 p-3 text-red-700">{erro}</p>}

      {carregando ? (
        <p className="text-gray-600">Carregando estoque...</p>
      ) : filtrada.length === 0 ? (
        <div className="rounded-xl bg-white p-4 text-gray-600 shadow">
          {lista.length === 0 ? 'Seu estoque ainda está vazio. Cadastre as peças e materiais que costuma usar.' : 'Nenhum item encontrado.'}
        </div>
      ) : (
        <ul className="space-y-2">
          {filtrada.map((p) => (
            <li key={p.id} className="rounded-xl bg-white p-4 shadow">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-gray-800">{p.nome}</div>
                  <div className="text-sm text-gray-500">{p.codigo ? `Ref. ${p.codigo} · ` : ''}{formatarMoeda(p.preco_venda)}</div>
                  <span className="mt-1 inline-block rounded-full bg-gray-100 px-2 py-1 text-xs text-gray-600">{rotuloAplicacao(p.tipo_veiculo)}</span>
                </div>
                <span className={`whitespace-nowrap rounded-full px-3 py-1 text-sm font-semibold ${baixo(p) ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
                  {p.quantidade_estoque} un.{p.quantidade_estoque === 0 ? ' · sem estoque' : baixo(p) ? ' · repor' : ' · disponível'}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between text-sm text-gray-500">
                <span>Mínimo: {p.estoque_minimo} un.</span>
                <div className="flex gap-2">
                  {perfil?.papel === 'dono' && (
                    <>
                      <button type="button" onClick={() => void alternarHistorico(p)} className="rounded-lg bg-gray-100 px-3 py-2 text-gray-700">{historicoId === p.id ? 'Fechar histórico' : 'Histórico'}</button>
                      <button type="button" onClick={() => { setAjusteId(ajusteId === p.id ? null : p.id); setAjusteQtd(String(p.quantidade_estoque)); setAjusteMotivo('') }} className="rounded-lg bg-blue-50 px-3 py-2 text-blue-700">Ajustar estoque</button>
                      <button type="button" onClick={() => editar(p)} className="rounded-lg bg-gray-100 px-3 py-2 text-gray-800">Editar</button>
                      <button type="button" onClick={() => remover(p)} className="rounded-lg bg-red-50 px-3 py-2 text-red-700">Remover</button>
                    </>
                  )}
                </div>
              </div>
              {historicoId === p.id && perfil?.papel === 'dono' && (
                <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
                  <div className="font-medium text-sm text-gray-800">Histórico de movimentações</div>
                  <p className="mb-2 text-xs text-gray-500">Exibindo até as 20 movimentações mais recentes registradas a partir da ativação do histórico.</p>
                  {carregandoHistorico ? <p className="text-sm text-gray-600">Carregando histórico...</p>
                    : erroHistorico ? <p role="alert" className="text-sm text-red-700">{erroHistorico}</p>
                    : historico.length === 0 ? <p className="text-sm text-gray-600">Nenhuma movimentação registrada para esta peça ainda.</p>
                    : <ol className="space-y-3">
                      {historico.map((m) => (
                        <li key={m.id} className="border-t border-gray-200 pt-2 text-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium text-gray-800">{({ cadastro_inicial: 'Saldo inicial', ajuste_manual: 'Ajuste manual', os_inicio: 'Baixa ao iniciar OS', os_finalizacao: 'Baixa ao finalizar OS', os_item: 'Alteração de item da OS' } as Record<string, string>)[m.origem] ?? 'Movimentação'}</span>
                            <span className={m.quantidade_delta > 0 ? 'font-semibold text-green-700' : 'font-semibold text-red-700'}>{m.quantidade_delta > 0 ? '+' : ''}{m.quantidade_delta} un.</span>
                          </div>
                          <div className="text-xs text-gray-600">Saldo: {m.saldo_anterior} → {m.saldo_posterior} un. · {new Date(m.criado_em).toLocaleString('pt-BR')}</div>
                          <p className="mt-1 text-gray-700">{m.motivo}</p>
                          {m.os_id && <p className="text-xs text-gray-500">OS: {m.os_id.slice(0, 8)}</p>}
                        </li>
                      ))}
                    </ol>}
                </div>
              )}
              {ajusteId === p.id && perfil?.papel === 'dono' && (
                <div className="mt-3 space-y-2 rounded-lg border border-blue-100 bg-blue-50 p-3">
                  <p className="text-sm font-medium text-gray-800">Registrar ajuste de estoque</p>
                  <label className="block text-sm text-gray-600">Nova quantidade
                    <input className={campo} inputMode="numeric" value={ajusteQtd} onChange={(e) => setAjusteQtd(e.target.value)} />
                  </label>
                  <label className="block text-sm text-gray-600">Motivo obrigatório
                    <textarea className={campo} rows={2} maxLength={500} placeholder="Ex.: contagem física, entrada de compra, perda ou correção" value={ajusteMotivo} onChange={(e) => setAjusteMotivo(e.target.value)} />
                  </label>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setAjusteId(null)} className="rounded-lg bg-white px-3 py-2 text-gray-700">Cancelar</button>
                    <button type="button" disabled={ajustando} onClick={() => void ajustarEstoque(p)} className={botao}>{ajustando ? 'Registrando...' : 'Confirmar ajuste'}</button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
