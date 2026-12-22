import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import CabecalhoPagina from '../components/CabecalhoPagina'
import { supabase } from '../lib/supabase'
import { registrarEvento } from '../lib/telemetria'
import { useAuth } from '../hooks/useAuth'
import { soDigitos } from '../lib/formatos'
import { reduzirImagem } from '../lib/imagem'
import { calcularAssinatura, dataTeste, temAcessoCompleto } from '../lib/assinatura'
import { MODELO_LEMBRETE, MODELO_ORCAMENTO, MODELO_PRONTA } from '../lib/whatsapp'
import { TIPOS_ATENDIMENTO, type TipoAtendimento } from '../lib/veiculos'
import { normalizarUsuarioFuncionario } from '../lib/funcionarioAuth'
import { PainelAtualizacao } from '../components/AtualizadorApp'
import DadosOficina from '../components/DadosOficina'
import ConfigFiscal from '../components/ConfigFiscal'
import ConfigNfe from '../components/ConfigNfe'

const campo =
  'w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-base focus:border-orange-500 focus:outline-none'
const botao = 'rounded-lg bg-orange-500 px-5 py-3 font-semibold text-white hover:bg-orange-600 disabled:opacity-60'
const cartao = 'ofm-settings-section space-y-3'

type Funcionario = {
  id: string
  nome: string
  usuario_login: string | null
  precisa_trocar_senha: boolean
  senha_temporaria_expira_em?: string | null
  senha_temporaria_expirada?: boolean
}

type CodigoAcesso = {
  nome: string
  usuario_login: string
  codigo: string
  expira_em: string | null
}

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
  const [usuarioFuncionario, setUsuarioFuncionario] = useState('')
  const [nomeFuncionario, setNomeFuncionario] = useState('')
  const [usuariosEdicao, setUsuariosEdicao] = useState<Record<string, string>>({})
  const [convidando, setConvidando] = useState(false)
  const [funcionarioEmAcao, setFuncionarioEmAcao] = useState<string | null>(null)
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([])
  const [codigoAcesso, setCodigoAcesso] = useState<CodigoAcesso | null>(null)
  const [cancelandoAssinatura, setCancelandoAssinatura] = useState(false)
  const [msgAssinatura, setMsgAssinatura] = useState('')
  const [erroAssinatura, setErroAssinatura] = useState('')
  const [erroEquipe, setErroEquipe] = useState('')
  const [msgEquipe, setMsgEquipe] = useState('')

  async function cancelarAssinatura() {
    if (!window.confirm('Solicitar o encerramento da assinatura? Não haverá nova cobrança e o acesso permanece até o fim do período já pago.')) return
    setCancelandoAssinatura(true)
    setMsgAssinatura('')
    setErroAssinatura('')
    const { error } = await supabase.rpc('solicitar_cancelamento_assinatura')
    if (error) {
      setErroAssinatura('Não foi possível solicitar o encerramento: ' + error.message)
    } else {
      registrarEvento('assinatura_cancelamento_solicitado', { plano: of.plano ?? '' })
      setMsgAssinatura('Encerramento solicitado. Seu acesso permanece até o vencimento atual.')
      await recarregarPerfil()
    }
    setCancelandoAssinatura(false)
  }

  async function carregarFuncionarios() {
    const { data, error } = await supabase
      .from('usuarios')
      .select('id,nome,usuario_login,precisa_trocar_senha,senha_temporaria_expira_em,senha_temporaria_expirada')
      .eq('oficina_id', of.id)
      .eq('papel', 'funcionario')
      .order('nome')
    if (error) {
      setErroEquipe('Não foi possível carregar a equipe.')
      return
    }
    const lista = (data ?? []) as Funcionario[]
    setFuncionarios(lista)
    setUsuariosEdicao((anterior) => {
      const atualizados = { ...anterior }
      for (const f of lista) {
        if (atualizados[f.id] === undefined) atualizados[f.id] = f.usuario_login ?? ''
      }
      return atualizados
    })
  }

  useEffect(() => {
    if (perfil?.papel === 'dono') void carregarFuncionarios()
  }, [perfil?.papel, of.id])

  async function criarFuncionario(e: FormEvent) {
    e.preventDefault()
    setErroEquipe('')
    setMsgEquipe('')
    setCodigoAcesso(null)
    const usuario = normalizarUsuarioFuncionario(usuarioFuncionario)
    if (!usuario) {
      setErroEquipe('Use um usuário de 3 a 24 caracteres, com letras sem acento, números, ponto, hífen ou sublinhado.')
      return
    }

    setConvidando(true)
    try {
      const { data, error } = await supabase.functions.invoke('gerenciar-acesso-funcionario', {
        body: { acao: 'criar', nome: nomeFuncionario.trim(), usuario_login: usuario },
      })
      if (error || data?.error || !data?.codigo_temporario) {
        setErroEquipe(data?.error ?? 'Não foi possível criar o acesso do funcionário.')
        return
      }
      setCodigoAcesso({ nome: data.nome, usuario_login: data.usuario_login, codigo: data.codigo_temporario, expira_em: data.senha_temporaria_expira_em ?? null })
      setNomeFuncionario('')
      setUsuarioFuncionario('')
      setMsgEquipe('Funcionário cadastrado. Copie e entregue o código temporário a ele.')
      await carregarFuncionarios()
    } catch {
      setErroEquipe('Não foi possível criar o acesso. Verifique a conexão e tente novamente.')
    } finally {
      setConvidando(false)
    }
  }

  async function redefinirAcesso(f: Funcionario) {
    if (!window.confirm(`Redefinir o acesso de ${f.nome}? A senha atual será substituída e a pessoa precisará usar o novo código para criar outra senha.`)) return
    setErroEquipe('')
    setMsgEquipe('')
    setCodigoAcesso(null)
    const usuario = normalizarUsuarioFuncionario(usuariosEdicao[f.id] ?? f.usuario_login ?? '')
    if (!usuario) {
      setErroEquipe('Informe um usuário válido para este funcionário.')
      return
    }

    setFuncionarioEmAcao(f.id)
    try {
      const { data, error } = await supabase.functions.invoke('gerenciar-acesso-funcionario', {
        body: { acao: 'redefinir', funcionario_id: f.id, usuario_login: usuario },
      })
      if (error || data?.error || !data?.codigo_temporario) {
        setErroEquipe(data?.error ?? 'Não foi possível redefinir o acesso deste funcionário.')
        return
      }
      setCodigoAcesso({ nome: data.nome, usuario_login: data.usuario_login, codigo: data.codigo_temporario, expira_em: data.senha_temporaria_expira_em ?? null })
      setMsgEquipe('Novo código gerado. O funcionário deverá criar outra senha no próximo acesso.')
      await carregarFuncionarios()
    } catch {
      setErroEquipe('Não foi possível redefinir o acesso. Verifique a conexão e tente novamente.')
    } finally {
      setFuncionarioEmAcao(null)
    }
  }

  async function copiarCodigoAcesso() {
    if (!codigoAcesso) return
    try {
      await navigator.clipboard.writeText(codigoAcesso.codigo)
      setMsgEquipe('Código copiado. Entregue-o ao funcionário por um canal seguro.')
    } catch {
      setErroEquipe('Não foi possível copiar automaticamente. Selecione o código e copie manualmente.')
    }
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
    <div className="ofm-settings-page space-y-5">
      <CabecalhoPagina
        contexto="Organização da oficina"
        titulo="Ajustes da oficina"
        descricao="Atualize os dados, personalize as mensagens e organize os acessos para deixar o sistema funcionando do seu jeito."
      />
      <PainelAtualizacao />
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
          Use {'{cliente}'} para chamar a pessoa pelo primeiro nome ou {'{nomeCompleto}'} para usar o nome inteiro. Também estão disponíveis: {'{veiculo}'} {'{tipoVeiculo}'} {'{placa}'} {'{link}'} {'{total}'} e {'{tipo}'} (a variável antiga {'{moto}'} continua funcionando). Quando o texto não tiver uma variável de nome, o sistema inclui uma saudação personalizada automaticamente.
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
          {of.status_assinatura === 'teste' ? 'Teste completo grátis' : 'Plano ' + (of.plano === 'completo' ? 'Completo' : 'Básico')}:{' '}
          <strong>
            {assin.status === 'ativo' && (assin.emTolerancia ? 'em período de tolerância' : 'ativa')}
            {assin.status === 'teste' && 'em teste grátis — ' + assin.diasRestantes + ' dia(s) restante(s)'}
            {assin.status === 'bloqueado' && (of.status_assinatura === 'teste' ? 'teste encerrado' : 'bloqueada')}
          </strong>
        </p>
        {assin.status === 'teste' && <p className="text-sm text-gray-600">Todos os recursos estão liberados até {dataTeste(of.teste_ate)}. No fim, você escolhe o Básico ou o Completo. Não haverá cobrança automática.</p>}
        {of.vencimento_assinatura && <p className="text-sm text-gray-600">Vencimento atual: {dataTeste(of.vencimento_assinatura)}.</p>}
        {assin.vencimentoPendente && <p className="text-sm text-amber-700">Sua assinatura ativa ainda não tem vencimento cadastrado. O acesso atual foi preservado; procure o suporte para regularização.</p>}
        {of.cancelamento_agendado && <p className="text-sm text-amber-700">A renovação foi cancelada. O acesso permanece até o vencimento.</p>}
        <p className="text-sm text-gray-600">
          A cobrança é mensal via Pix, sem débito automático. Para trocar de plano ou renovar, gere uma nova cobrança Pix do plano desejado; a troca passa a valer após a confirmação do pagamento.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link to="/pix" className={botao} onClick={() => registrarEvento('checkout_pix_iniciado', { plano: of.plano ?? '', status: of.status_assinatura })}>
            {of.status_assinatura === 'teste' ? 'Escolher plano e gerar Pix' : 'Trocar de plano ou renovar'}
          </Link>
          {of.status_assinatura === 'ativo' && of.vencimento_assinatura && !of.cancelamento_agendado && (
            <button
              type="button"
              disabled={cancelandoAssinatura}
              onClick={() => void cancelarAssinatura()}
              className="rounded-lg border border-red-300 bg-white px-5 py-3 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
            >
              {cancelandoAssinatura ? 'Solicitando...' : 'Solicitar encerramento'}
            </button>
          )}
        </div>
        {msgAssinatura && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{msgAssinatura}</p>}
        {erroAssinatura && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{erroAssinatura}</p>}
      </section>

      <DadosOficina planoCompleto={temAcessoCompleto(of)} />

      {temAcessoCompleto(of) && <ConfigFiscal />}

      {temAcessoCompleto(of) && <ConfigNfe />}

      <section className={cartao}>
        <div>
          <h2 className="text-lg font-semibold text-gray-800">Acesso dos funcionários</h2>
          <p className="mt-1 text-sm text-gray-600">Cadastre cada pessoa com um usuário. O sistema gera um código temporário para você entregar ao funcionário; no primeiro acesso, ele cria a própria senha.</p>
          <p className="mt-2 text-xs text-gray-500">O usuário deve ser único em todo o sistema, ter de 3 a 24 caracteres e usar letras sem acento, números, ponto, hífen ou sublinhado. Cada funcionário continua vendo apenas as ordens atribuídas a ele.</p>
        </div>

        <form onSubmit={criarFuncionario} className="space-y-3 rounded-xl border border-gray-200 p-3">
          <h3 className="font-semibold text-gray-800">Cadastrar funcionário</h3>
          <input
            className={campo}
            required
            minLength={2}
            maxLength={100}
            placeholder="Nome do funcionário"
            value={nomeFuncionario}
            onChange={(e) => setNomeFuncionario(e.target.value)}
          />
          <input
            className={campo}
            required
            minLength={3}
            maxLength={24}
            autoCapitalize="none"
            autoCorrect="off"
            placeholder="Nome de usuário (ex.: joao.mecanico)"
            value={usuarioFuncionario}
            onChange={(e) => setUsuarioFuncionario(e.target.value.toLowerCase())}
          />
          <button className={botao} disabled={convidando}>
            {convidando ? 'Criando acesso...' : 'Cadastrar e gerar código'}
          </button>
        </form>

        {codigoAcesso && (
          <div className="space-y-3 rounded-xl border border-amber-400/50 bg-amber-50 p-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-amber-800">Código temporário — entregue ao funcionário</p>
              <p className="mt-1 font-semibold text-gray-900">{codigoAcesso.nome}</p>
              <p className="text-sm text-gray-700">Usuário: <strong>{codigoAcesso.usuario_login}</strong></p>
            </div>
            <div className="rounded-lg border border-amber-300 bg-white px-3 py-3 font-mono text-lg font-bold tracking-widest select-all" style={{ color: '#111827' }}>
              {codigoAcesso.codigo}
            </div>
            <p className="text-xs leading-relaxed text-gray-700">Esse código é exibido apenas agora. Copie e entregue por um canal seguro.{codigoAcesso.expira_em ? <> Ele vale por 7 dias, até {new Date(codigoAcesso.expira_em).toLocaleString('pt-BR')}.</> : null} Depois do primeiro login, ele precisará criar uma senha pessoal.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void copiarCodigoAcesso()} className={botao}>Copiar código</button>
              <button type="button" onClick={() => setCodigoAcesso(null)} className="rounded-lg bg-gray-200 px-4 py-3 text-sm font-semibold text-gray-800">Fechar</button>
            </div>
          </div>
        )}

        {erroEquipe && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{erroEquipe}</p>}
        {msgEquipe && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{msgEquipe}</p>}

        <div className="space-y-3">
          <h3 className="font-semibold text-gray-800">Equipe cadastrada</h3>
          {funcionarios.length ? funcionarios.map((f) => (
            <div key={f.id} className="space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-3">
              <div>
                <p className="font-semibold text-gray-900">{f.nome}</p>
                <p className="text-sm text-gray-600">
                  {f.usuario_login ? 'Usuário: ' + f.usuario_login : 'Acesso antigo por e-mail — configure um usuário para migrar.'}
                </p>
                <p className="mt-1 text-xs font-semibold text-gray-500">
                  {f.senha_temporaria_expirada
                    ? 'Senha temporária expirada — gere um novo código para liberar o acesso'
                    : f.precisa_trocar_senha
                      ? 'Troca de senha pendente' + (f.senha_temporaria_expira_em ? ' · senha temporária válida até ' + new Date(f.senha_temporaria_expira_em).toLocaleString('pt-BR') : '')
                      : f.usuario_login ? 'Acesso ativo' : 'Acesso atual preservado'}
                </p>
              </div>
              <label className="block text-sm font-medium text-gray-700">
                Usuário de acesso
                <input
                  className={campo}
                  minLength={3}
                  maxLength={24}
                  autoCapitalize="none"
                  autoCorrect="off"
                  value={usuariosEdicao[f.id] ?? f.usuario_login ?? ''}
                  onChange={(e) => setUsuariosEdicao((atual) => ({ ...atual, [f.id]: e.target.value.toLowerCase() }))}
                />
              </label>
              <button
                type="button"
                disabled={funcionarioEmAcao === f.id}
                onClick={() => void redefinirAcesso(f)}
                className="rounded-lg border border-orange-300 bg-orange-50 px-4 py-2.5 text-sm font-semibold text-orange-800 disabled:opacity-60"
              >
                {funcionarioEmAcao === f.id ? 'Gerando código...' : f.usuario_login ? 'Redefinir senha / gerar novo código' : 'Configurar usuário e gerar código'}
              </button>
            </div>
          )) : <p className="text-sm text-gray-500">Nenhum funcionário cadastrado.</p>}
        </div>
      </section>

    </div>
  )
}
