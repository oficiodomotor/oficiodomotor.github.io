import { lazy, Suspense, useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { linkWhatsAppComercial } from './lib/comercial'
import { temAcessoCompleto } from './lib/assinatura'
import { AuthProvider, useAuth, erroCriacao, ERRO_CONTA_JA_VINCULADA } from './hooks/useAuth'
import { Emblema } from './components/Cenario'
import { supabase } from './lib/supabase'
import { existeResultadoCamera, observarResultadoCamera } from './lib/cameraRestaurada'
import './pages/cadastro-oficina.css'
import AtualizadorApp from './components/AtualizadorApp'
const Layout = lazy(() => import('./components/Layout'))
const Login = lazy(() => import('./pages/Login'))
const Admin = lazy(() => import('./pages/Admin'))
const Suporte = lazy(() => import('./pages/Suporte'))
const Painel = lazy(() => import('./pages/Painel'))
const Configuracoes = lazy(() => import('./pages/Configuracoes'))
const Clientes = lazy(() => import('./pages/Clientes'))
const ClienteDetalhe = lazy(() => import('./pages/ClienteDetalhe'))
const Catalogo = lazy(() => import('./pages/Catalogo'))
const OrdensServico = lazy(() => import('./pages/OrdensServico'))
const NovaOS = lazy(() => import('./pages/NovaOS'))
const OSDetalhe = lazy(() => import('./pages/OSDetalhe'))
const OrcamentoPublico = lazy(() => import('./pages/OrcamentoPublico'))
const Lembretes = lazy(() => import('./pages/Lembretes'))
const Financeiro = lazy(() => import('./pages/Financeiro'))
const CobrancaCliente = lazy(() => import('./components/CobrancaCliente'))
const RecursoPlano = lazy(() => import('./components/RecursoPlano'))
const SitePublico = lazy(() => import('./pages/SitePublico'))
const Contratacao = lazy(() => import('./pages/Contratacao'))
const CadastroOficina = lazy(() => import('./pages/CadastroOficina'))
const PaginaLegal = lazy(() => import('./pages/PaginaLegal'))
const GeradorOrdemServico = lazy(() => import('./pages/GeradorOrdemServico'))
const SistemaOficinaMotosCarros = lazy(() => import('./pages/SistemaOficinaMotosCarros'))
const CalculadoraPrecoHora = lazy(() => import('./pages/CalculadoraPrecoHora'))
const PrimeiroAcessoFuncionario = lazy(() => import('./pages/PrimeiroAcessoFuncionario'))

function Carregando({ texto = 'Carregando...' }: { texto?: string }) {
  return (
    <div role="status" aria-live="polite" aria-label={texto} className="mx-auto w-full max-w-3xl space-y-3 p-8">
      <p className="text-gray-600">{texto}</p>
      <div aria-hidden="true" className="h-4 w-2/3 animate-pulse rounded bg-gray-200" />
      <div aria-hidden="true" className="h-4 w-1/2 animate-pulse rounded bg-gray-200" />
      <div aria-hidden="true" className="h-24 animate-pulse rounded-xl bg-gray-100" />
    </div>
  )
}

function RestaurarRotaCamera() {
  const navigate = useNavigate()

  useEffect(() => {
    const restaurar = () => {
      const osId = localStorage.getItem('oficio:camera:os-id')
      if (osId && existeResultadoCamera()) navigate(`/os/${encodeURIComponent(osId)}`)
    }
    const cancelar = observarResultadoCamera(restaurar)
    restaurar()
    return cancelar
  }, [navigate])

  return null
}

function AtualizadorPorRota() {
  const { pathname } = useLocation()
  const estaEmAtendimento = pathname === '/os' || pathname.startsWith('/os/')
  return <AtualizadorApp somenteInterface={estaEmAtendimento} />
}

function Rotas() {
  const { session, perfil, carregando, recuperacao, recarregarPerfil } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [ehAdmin, setEhAdmin] = useState(false)
  const [verificandoAdmin, setVerificandoAdmin] = useState(true)
  const [tentandoPerfil, setTentandoPerfil] = useState(false)
  const planoCompleto = temAcessoCompleto(perfil?.oficina)
  const funcionario = perfil?.papel === 'funcionario'

  useEffect(() => {
    let ativo = true
    if (!session) {
      setEhAdmin(false)
      setVerificandoAdmin(false)
      return () => { ativo = false }
    }
    setVerificandoAdmin(true)
    supabase.rpc('admin_eh_admin').then(({ data, error }) => {
      if (!ativo) return
      setEhAdmin(!error && data === true)
      setVerificandoAdmin(false)
    })
    return () => { ativo = false }
  }, [session?.user.id])

  // O SDK pode limpar o fragmento após processar o link; o evento PASSWORD_RECOVERY é a fonte confiável.
  if (recuperacao || window.location.hash.includes('type=recovery')) return <Login redefinir />

  if (carregando) return <Carregando />
  if (!session) {
    const authLinkParams = new URLSearchParams(location.search)
    const hasAuthActionToken =
      authLinkParams.has('emailVerificationToken') ||
      authLinkParams.has('passwordRecoveryToken') ||
      (authLinkParams.get('verification') === '1' &&
        authLinkParams.has('userId') &&
        authLinkParams.has('secret'))
    // Links enviados por e-mail podem voltar à raiz do site. Priorize o
    // formulário de autenticação para que Login processe o token antes
    // de a página pública ser exibida.
    if (hasAuthActionToken) return <Login />
    // No Android e no desktop, a rota inicial abre o login; a página pública fica no navegador.
    const ehDesktop = typeof window !== 'undefined' && Boolean(window.oficioUpdater)
    if (location.pathname === '/' && !Capacitor.isNativePlatform() && !ehDesktop) return <SitePublico />
    if (/^\/cadastro\/?$/.test(location.pathname)) {
      if (Capacitor.isNativePlatform()) return <Navigate to="/entrar" replace />
      return <CadastroOficina />
    }
    return <Login />
  }

  if (/\/admin(?:\/(?:solicitacoes|recursos))?\/?$/.test(location.pathname)) {
    if (verificandoAdmin) return <div className="min-h-screen bg-[#0b1016]"><Carregando texto="Verificando acesso administrativo..." /></div>
    if (ehAdmin) return <Admin />
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0b1016] p-6 text-center text-white">
        <div className="max-w-md">
          <h1 className="text-2xl font-bold">Acesso restrito</h1>
          <p className="mt-2 text-gray-400">Esta área é exclusiva da administração do Ofício do Motor.</p>
          <button onClick={() => void supabase.auth.signOut()} className="mt-5 rounded-lg bg-orange-500 px-5 py-2 font-semibold text-black">Sair</button>
        </div>
      </div>
    )
  }

  if (!perfil) {
    if (erroCriacao === ERRO_CONTA_JA_VINCULADA) {
      return (
        <main className="cadastro-erro min-h-screen flex items-center justify-center px-4 py-10">
          <section className="cadastro-erro-card w-full max-w-lg rounded-3xl p-7 text-center sm:p-10">
            <div className="flex items-center justify-center gap-3 text-sm font-bold tracking-widest">
              <Emblema tamanho={42} />
              <span>OFÍCIO DO MOTOR</span>
            </div>
            <h1 className="mt-8 text-3xl sm:text-4xl">Já existe um usuário vinculado</h1>
            <p className="mt-4 leading-relaxed">
              Esta conta já está vinculada a uma oficina. Não é necessário fazer um novo cadastro.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-gray-300">
              Tente entrar novamente com seu e-mail e senha. Se não lembrar a senha, escolha
              <strong> “Esqueci minha senha” </strong>
              na tela de login para redefini-la.
            </p>
            <button
              onClick={async () => {
                await supabase.auth.signOut()
                navigate('/entrar', { replace: true })
              }}
              className="cadastro-erro-primario mt-7 w-full"
            >
              Ir para login
            </button>
          </section>
        </main>
      )
    }

    const testeJaUtilizado = erroCriacao.toLocaleLowerCase('pt-BR').includes('já foi usado para iniciar um teste')
    const contato = linkWhatsAppComercial('Olá! Preciso de ajuda com o cadastro do Ofício do Motor.')
    return (
      <main className="cadastro-erro min-h-screen flex items-center justify-center px-4 py-10">
        <section className="cadastro-erro-card w-full max-w-xl rounded-3xl p-7 sm:p-10">
          <div className="flex items-center gap-3 text-sm font-bold tracking-widest"><Emblema tamanho={42} /><span>OFÍCIO DO MOTOR<small className="mt-1 block text-[10px] font-medium tracking-[.18em] text-gray-400">GESTÃO DE OFICINAS</small></span></div>
          <div className="cadastro-erro-icone" aria-hidden="true">!</div>
          <p className="cadastro-erro-etiqueta">ATENÇÃO AO CADASTRO</p>
          <h1 className="mt-2 text-3xl sm:text-4xl">Cadastro da oficina não concluído</h1>
          <p className="mt-4 leading-relaxed">Não foi possível criar ou vincular uma oficina à sua conta.</p>
          {erroCriacao ? (
            <div role="alert" className="cadastro-erro-mensagem mt-5 rounded-2xl p-4 sm:p-5">
              <strong className="block mb-1">{testeJaUtilizado ? 'Teste grátis já utilizado' : 'O que aconteceu'}</strong>
              <span>{erroCriacao}</span>
            </div>
          ) : (
            <p className="mt-4 text-sm">Se você acabou de confirmar o e-mail, saia da conta e entre novamente. Se o problema continuar, fale com nossa equipe.</p>
          )}
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            {testeJaUtilizado ? (
              <a href={contato} target="_blank" rel="noopener noreferrer" className="cadastro-erro-primario">Falar com a equipe</a>
            ) : (
              <button disabled={tentandoPerfil} onClick={async () => { setTentandoPerfil(true); try { await recarregarPerfil() } finally { setTentandoPerfil(false) } }} className="cadastro-erro-primario disabled:opacity-60">{tentandoPerfil ? 'Verificando...' : 'Verificar novamente'}</button>
            )}
            <button onClick={async () => { await supabase.auth.signOut(); navigate("/entrar") }} className="cadastro-erro-secundario">Sair da conta</button>
          </div>
          <p className="mt-6 text-xs leading-relaxed">Se você já possui uma conta, não precisa criar outra. Entre com seu e-mail cadastrado.</p>
        </section>
      </main>
    )
  }

  if (funcionario && perfil.precisa_trocar_senha) return <PrimeiroAcessoFuncionario />

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={funcionario ? <Navigate to="/os" replace /> : <Painel />} />
        <Route path="os" element={<OrdensServico />} />
        <Route path="os/nova" element={funcionario ? <Navigate to="/os" replace /> : <NovaOS />} />
        <Route path="os/:id" element={<OSDetalhe />} />
        <Route path="clientes" element={funcionario ? <Navigate to="/os" replace /> : <Clientes />} />
        <Route path="clientes/:id" element={funcionario ? <Navigate to="/os" replace /> : <ClienteDetalhe />} />
        <Route path="catalogo" element={funcionario ? <Navigate to="/os" replace /> : <Catalogo />} />
        <Route path="lembretes" element={funcionario ? <Navigate to="/os" replace /> : planoCompleto ? <Lembretes /> : <RecursoPlano />} />
        <Route path="financeiro" element={funcionario ? <Navigate to="/os" replace /> : planoCompleto ? <Financeiro /> : <RecursoPlano />} />
        <Route path="pix" element={funcionario ? <Navigate to="/os" replace /> : <CobrancaCliente />} />
        <Route path="configuracoes" element={funcionario ? <Navigate to="/os" replace /> : <Configuracoes />} />
        <Route path="suporte" element={<Suporte />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <RestaurarRotaCamera />
      {/* Não aplicar OTA automaticamente dentro de um atendimento: o Android pode recriar o processo ao voltar da câmera. A atualização manual continua disponível nas Configurações. */}
      <AtualizadorPorRota />
      <Suspense fallback={<Carregando texto="Carregando módulo..." />}>
        <Routes>
          <Route path="/contratar" element={<Contratacao />} />
          <Route path="/termos" element={<PaginaLegal tipo="termos" />} />
          <Route path="/privacidade" element={<PaginaLegal tipo="privacidade" />} />
          <Route path="/orcamento/:token" element={<OrcamentoPublico />} />
          <Route path="/modelo-ordem-de-servico" element={<GeradorOrdemServico />} />
          <Route path="/sistema-para-oficina-de-motos-e-carros" element={<SistemaOficinaMotosCarros />} />
          <Route path="/calculadora-preco-hora-oficina" element={<CalculadoraPrecoHora />} />
          <Route
            path="*"
            element={
              <AuthProvider>
                <Rotas />
              </AuthProvider>
            }
          />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
