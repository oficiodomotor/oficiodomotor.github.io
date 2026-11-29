import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { soDigitos } from '../lib/formatos'
import { reduzirImagem } from '../lib/imagem'
import { calcularAssinatura, dataTeste } from '../lib/assinatura'
import { MODELO_LEMBRETE, MODELO_ORCAMENTO, MODELO_PRONTA } from '../lib/whatsapp'
import { TIPOS_ATENDIMENTO, type TipoAtendimento } from '../lib/veiculos'
import CobrancaCliente from '../components/CobrancaCliente'

const campo =
  'w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-base focus:border-orange-500 focus:outline-none'
const botao = 'rounded-lg bg-orange-500 px-5 py-3 font-semibold text-white hover:bg-orange-600 disabled:opacity-60'
const cartao = 'space-y-3 rounded-xl bg-white p-4 shadow'

export default function Configuracoes() {
  const { perfil, recarregarPerfil } = useAuth()
  const of = perfil!.oficina
  const assin = calcularAssinatura(of.status_assinatura, of.teste_ate, of.vencimento_assinatura, of.cancelamento_agendado)

  const [nome, setNome] = useState(of.nome)
  const [telefone, setTelefone] = useState(of.telefone ?? '')
  const [endereco, setEndereco] = useState(of.endereco ?? '')
  const [tipoAtendimento, setTipoAtendimento] = useState<TipoAtendimento>(of.tipo_atendimento ?? 'moto')
  const [mOrc, setMOrc] = useState(of.msg_orcamento ?? MODELO_ORCAMENTO)
  const [mPronta, setMPronta] = useState(of.msg_pronta ?? MODELO_PRONTA)
  const [mLemb, setMLemb] = useState(of.msg_lembrete ?? MODELO_LEMBRETE)
  const [msg, setMsg] = useState('')
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [emailFuncionario, setEmailFuncionario] = useState('')
  const [nomeFuncionario, setNomeFuncionario] = useState('')
  const [convidando, setConvidando] = useState(false)
  const [funcionarios, setFuncionarios] = useState<{ id: string; nome: string }[]>([])
  const [erroEquipe, setErroEquipe] = useState('')
  const [msgEquipe, setMsgEquipe] = useState('')

  useEffect(() => {
    if (perfil?.papel !== 'dono') return
    supabase.from('usuarios').select('id,nome').eq('oficina_id', of.id).eq('papel', 'funcionario').order('nome')
      .then(({ data, error }) => {
        if (error) setErroEquipe('Não foi possível carregar a equipe.')
        else setFuncionarios(data ?? [])
      })
  }, [perfil?.papel, of.id])

  async function convidarFuncionario(e: FormEvent) {
    e.preventDefault()
    setErroEquipe('')
    setMsgEquipe('')
    setConvidando(true)
    const { data, error } = await supabase.functions.invoke('convidar-funcionario', {
      body: { nome: nomeFuncionario.trim(), email: emailFuncionario.trim() },
    })
    setConvidando(false)
    if (error || data?.error) return setErroEquipe(data?.error ?? 'Não foi possível enviar o convite.')
    setNomeFuncionario('')
    setEmailFuncionario('')
    setMsgEquipe('Convite enviado. O funcionário receberá um e-mail para criar a senha e acessar a oficina.')
    const { data: lista } = await supabase.from('usuarios').select('id,nome').eq('oficina_id', of.id).eq('papel', 'funcionario').order('nome')
    setFuncionarios(lista ?? [])
  }

  if (perfil!.papel !== 'dono') return <p className="rounded-xl bg-white p-4 text-gray-700">As configurações da oficina são exclusivas do responsável.</p>

  function aviso(ok: string) {
    setErro('')
    setMsg(ok)
    setTimeout(() => setMsg(''), 3000)
  }

  async function atualizar(campos: Record<string, string | null>, ok: string) {
    setOcupado(true)
    setMsg('')
    const { error } = await supabase.from('oficinas').update(campos).eq('id', of.id)
    setOcupado(false)
    if (error) return setErro('Não foi possível salvar. Tente de novo.')
    await recarregarPerfil()
    aviso(ok)
  }

  function salvarDados(e: FormEvent) {
    e.preventDefault()
    if (!nome.trim()) return setErro('Informe o nome da oficina.')
    atualizar(
      { nome: nome.trim(), telefone: soDigitos(telefone) || null, endereco: endereco.trim() || null, tipo_atendimento: tipoAtendimento },
      'Dados salvos.',
    )
  }

  function salvarMensagens(e: FormEvent) {
    e.preventDefault()
    const v = (t: string, padrao: string) => (t.trim() && t.trim() !== padrao ? t.trim() : null)
    atualizar(
      { msg_orcamento: v(mOrc, MODELO_ORCAMENTO), msg_pronta: v(mPronta, MODELO_PRONTA), msg_lembrete: v(mLemb, MODELO_LEMBRETE) },
      'Mensagens salvas.',
    )
  }

  async function enviarLogo(e: ChangeEvent<HTMLInputElement>) {
    const arq = e.target.files?.[0]
    e.target.value = ''
    if (!arq) return
    setOcupado(true)
    setErro('')
    try {
      const blob = await reduzirImagem(arq, 400)
      const caminho = `${of.id}/logo-${Date.now()}.jpg`
      const up = await supabase.storage.from('logos').upload(caminho, blob, { contentType: 'image/jpeg' })
      if (up.error) throw up.error
      const url = supabase.storage.from('logos').getPublicUrl(caminho).data.publicUrl
      await atualizar({ logo_url: url }, 'Logo atualizada.')
    } catch {
      setErro('Não foi possível enviar a logo. Use uma imagem JPG ou PNG.')
    } finally {
      setOcupado(false)
    }
  }



  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-gray-800">Configurações</h1>
      {msg && <p className="rounded-lg bg-green-100 p-3 text-green-800">{msg}</p>}
      {erro && <p className="rounded-lg bg-red-100 p-3 text-red-700">{erro}</p>}

      <form onSubmit={salvarDados} className={cartao}>
        <h2 className="text-lg font-semibold text-gray-800">Dados da oficina</h2>
        <div className="flex items-center gap-4">
          {of.logo_url ? (
            <img src={of.logo_url} alt="Logo" className="h-16 w-16 rounded-lg border object-cover" />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-lg bg-gray-200 text-2xl">🔧</div>
          )}
          <label className="cursor-pointer rounded-lg bg-gray-200 px-4 py-3 text-sm font-medium text-gray-800">
            {of.logo_url ? 'Trocar logo' : 'Enviar logo'}
            <input type="file" accept="image/*" className="hidden" onChange={enviarLogo} disabled={ocupado} />
          </label>
        </div>
        <label className="block space-y-1 text-sm font-medium text-gray-700">
          Que tipo de veículo sua oficina atende?
          <select className={campo} value={tipoAtendimento} onChange={(e) => setTipoAtendimento(e.target.value as TipoAtendimento)}>
            {TIPOS_ATENDIMENTO.map((opcao) => <option key={opcao.valor} value={opcao.valor}>{opcao.titulo}</option>)}
          </select>
          <span className="block text-xs font-normal text-gray-500">Se mudar essa opção, seus cadastros antigos continuam guardados.</span>
        </label>
        <input className={campo} placeholder="Nome da oficina" value={nome} onChange={(e) => setNome(e.target.value)} required />
        <input className={campo} placeholder="Telefone com DDD" inputMode="tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} />
        <input className={campo} placeholder="Endereço" value={endereco} onChange={(e) => setEndereco(e.target.value)} />
        <button disabled={ocupado} className={botao}>Salvar dados</button>
      </form>

      <form onSubmit={salvarMensagens} className={cartao}>
        <h2 className="text-lg font-semibold text-gray-800">Mensagens para seus clientes</h2>
        <p className="text-sm text-gray-600">
          Use: {'{cliente}'} {'{veiculo}'} {'{tipoVeiculo}'} {'{placa}'} {'{link}'} {'{total}'} {'{tipo}'} (a variável {'{moto}'} antiga continua funcionando).
        </p>
        <label className="block text-sm font-medium text-gray-700">Orçamento (use {'{link}'})</label>
        <textarea className={campo} rows={3} maxLength={1000} value={mOrc} onChange={(e) => setMOrc(e.target.value)} />
        <label className="block text-sm font-medium text-gray-700">Veículo pronto (use {'{total}'})</label>
        <textarea className={campo} rows={3} maxLength={1000} value={mPronta} onChange={(e) => setMPronta(e.target.value)} />
        <label className="block text-sm font-medium text-gray-700">Lembrete de retorno (use {'{tipo}'})</label>
        <textarea className={campo} rows={3} maxLength={1000} value={mLemb} onChange={(e) => setMLemb(e.target.value)} />
        <div className="flex flex-wrap gap-3">
          <button disabled={ocupado} className={botao}>Salvar mensagens</button>
          <button
            type="button"
            className="rounded-lg bg-gray-200 px-5 py-3 font-medium text-gray-800"
            onClick={() => {
              setMOrc(MODELO_ORCAMENTO)
              setMPronta(MODELO_PRONTA)
              setMLemb(MODELO_LEMBRETE)
            }}
          >
            Restaurar padrão
          </button>
        </div>
      </form>

      <section className={cartao}>
        <h2 className="text-lg font-semibold text-gray-800">Assinatura</h2>
        <p className="text-gray-800">
          Plano {of.plano === 'completo' ? 'Completo' : 'Básico'}:{' '}
          <strong>
            {assin.status === 'ativo' && (assin.emTolerancia ? 'em período de tolerância' : 'ativa')}
            {assin.status === 'teste' && 'em teste grátis — ' + assin.diasRestantes + ' dia(s) restante(s)'}
            {assin.status === 'bloqueado' && (of.status_assinatura === 'teste' ? 'teste encerrado' : 'bloqueada')}
          </strong>
        </p>
        {assin.status === 'teste' && <p className="text-sm text-gray-600">Seu teste termina em {dataTeste(of.teste_ate)}. Não haverá cobrança automática.</p>}
        {of.vencimento_assinatura && <p className="text-sm text-gray-600">Vencimento atual: {dataTeste(of.vencimento_assinatura)}.</p>}
        {assin.vencimentoPendente && <p className="text-sm text-amber-700">Sua assinatura ativa ainda não tem vencimento cadastrado. O acesso atual foi preservado; procure o suporte para regularização.</p>}
        {of.cancelamento_agendado && <p className="text-sm text-amber-700">A renovação foi cancelada. O acesso permanece até o vencimento.</p>}
      </section>

      <section className={cartao}>
        <h2 className="text-lg font-semibold text-gray-800">Funcionários</h2>
        <p className="text-sm text-gray-600">Convide cada pessoa pelo próprio e-mail. Ela terá acesso somente às ordens de serviço atribuídas a ela, sem acesso ao caixa, catálogo ou configurações.</p>
        <form onSubmit={convidarFuncionario} className="space-y-3">
          <input className={campo} required minLength={2} maxLength={100} placeholder="Nome do funcionário" value={nomeFuncionario} onChange={(e) => setNomeFuncionario(e.target.value)} />
          <input className={campo} required type="email" placeholder="E-mail do funcionário" value={emailFuncionario} onChange={(e) => setEmailFuncionario(e.target.value)} />
          <button className={botao} disabled={convidando}>{convidando ? 'Enviando convite...' : 'Convidar funcionário'}</button>
        </form>
        {erroEquipe && <p role="alert" className="text-sm text-red-700">{erroEquipe}</p>}
        {msgEquipe && <p role="status" className="text-sm text-green-700">{msgEquipe}</p>}
        <div className="space-y-2">
          <h3 className="font-medium text-gray-800">Equipe cadastrada</h3>
          {funcionarios.length ? funcionarios.map((f) => <div key={f.id} className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">{f.nome}</div>) : <p className="text-sm text-gray-500">Nenhum funcionário cadastrado.</p>}
        </div>
      </section>

      <CobrancaCliente />

    </div>
  )
}
