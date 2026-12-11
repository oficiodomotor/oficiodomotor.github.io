import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase, supabaseConfigurado } from '../lib/supabase'
import { emailInternoFuncionario, normalizarUsuarioFuncionario } from '../lib/funcionarioAuth'
import { Emblema } from '../components/Cenario'
import { URL_APK_ANDROID, URL_DOWNLOAD, noSite, urlInstalador, urlSite } from '../lib/urlSite'

const campo = 'campo'
const urlRedirecionamentoAuth = () => import.meta.env.MODE === 'test' ? window.location.origin : urlSite()
const urlRecuperacaoSenha = () => {
  const destino = new URL(urlRedirecionamentoAuth())
  destino.searchParams.set('recovery', '1')
  return destino.toString()
}

export default function Login({ redefinir = false }: { redefinir?: boolean } = {}) {
  const [modo, setModo] = useState<'entrar' | 'recuperar' | 'redefinir'>(() =>
    redefinir ||
    new URLSearchParams(window.location.search).has('passwordRecoveryToken') ||
    window.location.hash.includes('type=recovery')
      ? 'redefinir'
      : 'entrar'
  )
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [senhaNova, setSenhaNova] = useState('')
  const [confirmarSenha, setConfirmarSenha] = useState('')
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [linkWindows, setLinkWindows] = useState<string | null>(null)
  const [senhaAlterada, setSenhaAlterada] = useState(false)
  const ehDesktop = typeof window !== 'undefined' && Boolean(window.oficioUpdater)

  // Resolve o link direto do instalador assim que a tela abre (antes era só no
  // hover, então clicar rápido ou tocar caía na página do GitHub).
  useEffect(() => {
    if (!noSite || ehDesktop) return
    let ativo = true
    void urlInstalador('-win-x64.exe').then((url) => { if (ativo && url) setLinkWindows(url) })
    return () => { ativo = false }
  }, [ehDesktop])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const hasCustomToken = params.has('emailVerificationToken')
    const hasLegacyToken = params.get('verification') === '1' && params.has('userId') && params.has('secret')
    if (!hasCustomToken && !hasLegacyToken) return
    let ativo = true
    void supabase.auth.updateUser({}).then(({ error }: any) => {
      if (!ativo) return
      if (error) setErro('Não foi possível confirmar seu e-mail. Solicite um novo link e tente novamente.')
      else {
        setModo('entrar')
        setAviso('E-mail confirmado com sucesso. Agora entre com sua senha.')
      }
    })
    return () => { ativo = false }
  }, [])

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErro('')
    setAviso('')
    setEnviando(true)
    try {
      if (modo === 'recuperar') {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: urlRecuperacaoSenha() })
        if (error) setErro(error.message)
        else setAviso('Se houver uma conta vinculada a esse e-mail, enviaremos um link para redefinir a senha. Confira sua caixa de entrada e o spam.')
      } else if (modo === 'redefinir') {
        if (senhaNova.length < 8) {
          setErro('A nova senha precisa ter pelo menos 8 caracteres.')
        } else if (senhaNova !== confirmarSenha) {
          setErro('As senhas não conferem.')
        } else {
          const { error } = await supabase.auth.updateUser({ password: senhaNova })
          if (error) setErro(error.message)
          else {
            setSenhaAlterada(true)
            setSenhaNova('')
            setConfirmarSenha('')
            setAviso('Senha alterada com sucesso! Agora clique em “Ir para login” e entre usando sua nova senha.')
          }
        }
      } else if (modo === 'entrar') {
        const credencial = email.includes('@')
          ? email.trim()
          : (() => {
              const usuario = normalizarUsuarioFuncionario(email)
              return usuario ? emailInternoFuncionario(usuario) : ''
            })()
        if (!credencial) {
          setErro('Informe um usuário válido (3 a 24 caracteres) ou o e-mail do responsável.')
          return
        }
        const { error } = await supabase.auth.signInWithPassword({ email: credencial, password: senha })
        if (error) {
          if (error.code === 'email_not_confirmed') setErro(error.message || 'Este e-mail ainda não foi confirmado. Confira sua caixa de entrada.')
          else if (error.code === 'too_many_requests') setErro('Muitas tentativas de acesso. Aguarde alguns minutos e tente novamente.')
          else if (error.code === 'invalid_credentials') setErro('Usuário/e-mail ou senha incorretos. Confira os dados e tente novamente.')
          else setErro(`Não foi possível entrar: ${error.message}${error.code ? ` (${error.code})` : ''}`)
        }
      }
    } catch {
      setErro('Não foi possível concluir a solicitação. Verifique sua conexão e tente novamente.')
    } finally {
      setEnviando(false)
    }
  }

  const titulo = modo === 'entrar' ? 'Entrar na oficina' : modo === 'recuperar' ? 'Recuperar senha' : 'Criar nova senha'

  return (
    <div className="login-app">
      <section className="login-app-form">
        <form onSubmit={enviar} className="cartao-entrada space-y-3 login-app-card">
          <div className="login-app-brand">
            <Emblema tamanho={58} />
            <div><strong>OFÍCIO DO MOTOR</strong><span>GESTÃO DE OFICINAS</span></div>
          </div>
          <h2 className="titulo text-3xl text-gray-800">{titulo}</h2>
          <p className="login-app-intro">Entre com seus dados para acessar sua oficina.</p>
          {!supabaseConfigurado && (
            <p className="rounded bg-yellow-100 p-3 text-sm text-yellow-800">
              Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no arquivo .env.
            </p>
          )}

          {modo !== 'redefinir' && (
            <input
              className={campo}
              type={modo === 'recuperar' ? 'email' : 'text'}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              placeholder={modo === 'recuperar' ? 'E-mail do responsável' : 'E-mail ou usuário'}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          )}
          {modo === 'entrar' && (
            <input className={campo} type="password" autoComplete="current-password" placeholder="Senha (mín. 6 caracteres)" minLength={6} value={senha} onChange={(e) => setSenha(e.target.value)} required />
          )}
          {modo === 'redefinir' && !senhaAlterada && (
            <>
              <input className={campo} type="password" placeholder="Nova senha (mín. 8 caracteres)" minLength={8} value={senhaNova} onChange={(e) => setSenhaNova(e.target.value)} required />
              <input className={campo} type="password" placeholder="Confirme a nova senha" minLength={8} value={confirmarSenha} onChange={(e) => setConfirmarSenha(e.target.value)} required />
            </>
          )}

          {erro && <p className="text-sm text-red-600">{erro}</p>}
          {aviso && <p className="text-sm text-green-700">{aviso}</p>}

          {!senhaAlterada && (
            <button disabled={enviando} className="w-full rounded-lg bg-orange-500 py-3.5 text-lg hover:bg-orange-600 disabled:opacity-60">
              {enviando ? 'Aguarde...' : modo === 'entrar' ? 'Entrar' : modo === 'recuperar' ? 'Enviar link de recuperação' : 'Salvar nova senha'}
            </button>
          )}
          {modo === 'redefinir' && senhaAlterada && (
            <button type="button" onClick={async () => { const { error } = await supabase.auth.signOut(); if (error) { setErro("Não foi possível sair da conta. Tente novamente."); return; } setSenhaAlterada(false); setModo("entrar"); setErro(""); setAviso(""); }} className="w-full rounded-lg bg-orange-500 py-3.5 text-lg hover:bg-orange-600">
              Ir para login
            </button>
          )}

          {modo === 'entrar' && (
            <>
              <p className="rounded-lg bg-gray-50 p-3 text-xs leading-relaxed text-gray-600">
                Funcionário: entre com seu usuário e o código fornecido pelo dono da oficina. Se esqueceu, peça ao responsável para gerar um novo código de acesso.
              </p>
              <button type="button" onClick={() => { setModo('recuperar'); setErro(''); setAviso('') }} className="link">
                Esqueci minha senha (responsável)
              </button>
              <a href="https://wa.me/5579981412698?text=Ol%C3%A1!%20Quero%20falar%20sobre%20o%20Of%C3%ADcio%20do%20Motor." target="_blank" rel="noopener noreferrer" className="link">Falar com a equipe</a>
            </>
          )}
          {(modo === 'recuperar' || modo === 'redefinir') && (
            <button type="button" onClick={() => { setModo('entrar'); setSenhaAlterada(false); setSenhaNova(''); setConfirmarSenha(''); setErro(''); setAviso('') }} className="link">
              Voltar para entrar
            </button>
          )}
          <p className="pt-2 text-center text-xs text-gray-500"><Link to="/termos" className="underline">Termos de Uso</Link>{' · '}<Link to="/privacidade" className="underline">Política de Privacidade</Link></p>
          {noSite && !ehDesktop && (
            <div className="downloads-entrada mt-5 border-t border-gray-700 pt-4 text-center">
              <p className="mb-3 text-sm text-gray-400">Acesse pelo navegador ou use o aplicativo</p>
              <div className="downloads-lista">
                <a
                  href={linkWindows ?? URL_DOWNLOAD}
                  download
                  onClick={(e) => {
                    if (linkWindows) return
                    // Link ainda não resolvido: espera a consulta e baixa o
                    // arquivo direto, sem abrir a página do GitHub.
                    e.preventDefault()
                    void urlInstalador('-win-x64.exe').then((url) => {
                      if (url) setLinkWindows(url)
                      window.location.href = url ?? URL_DOWNLOAD
                    })
                  }}
                  className="download-app"
                >
                  Baixar para Windows
                </a>
                <a
                  href={URL_APK_ANDROID}
                  className="download-app"
                  aria-label="Baixar aplicativo Oficio do Motor para Android"
                >
                  Baixar para Android
                </a>
              </div>
            </div>
          )}
        </form>
      </section>
    </div>
  )
}
