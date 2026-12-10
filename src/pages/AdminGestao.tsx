import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import {
  argumentosPaginacao,
  normalizarMeta,
  type MetaPaginacaoAdmin,
  type ResultadoListaAdmin,
} from '../lib/adminPaginacao'
import AdminPaginacao, { usePaginacaoAdmin } from './AdminPaginacao'

type Usuario = { id: string; nome: string; email: string | null; papel: string; oficina_id: string | null; oficina_nome: string | null; email_confirmado: boolean; criado_em: string | null; ultimo_acesso: string | null; conta_auth_encontrada: boolean }
type Evento = { id: string; admin_id: string | null; email: string | null; oficina_id: string | null; acao: string; motivo: string | null; criado_em: string | null; detalhes: Record<string, unknown> }
const painel = 'rounded-2xl border border-white/10 bg-[#101925]'
const data = (value: string | null) => value ? new Date(value).toLocaleString('pt-BR') : '—'

export default function AdminGestao() {
  const [usuarios, setUsuarios] = useState<Usuario[]>([])
  const [eventos, setEventos] = useState<Evento[]>([])
  const [metaUsuarios, setMetaUsuarios] = useState<MetaPaginacaoAdmin | null>(null)
  const [metaEventos, setMetaEventos] = useState<MetaPaginacaoAdmin | null>(null)
  const [aba, setAba] = useState<'usuarios' | 'auditoria'>('usuarios')
  const [carregandoUsuarios, setCarregandoUsuarios] = useState(true)
  const [carregandoEventos, setCarregandoEventos] = useState(true)
  const [erro, setErro] = useState('')
  const paginacaoUsuarios = usePaginacaoAdmin()
  const paginacaoEventos = usePaginacaoAdmin()
  const sequenciaUsuarios = useRef(0)
  const sequenciaEventos = useRef(0)
  const estadoUsuarios = paginacaoUsuarios.estado
  const estadoEventos = paginacaoEventos.estado

  const carregarUsuarios = useCallback(async () => {
    const sequencia = ++sequenciaUsuarios.current
    setCarregandoUsuarios(true)
    const resultado = (await supabase.rpc(
      'admin_listar_usuarios',
      argumentosPaginacao(estadoUsuarios),
    )) as ResultadoListaAdmin<Usuario>
    if (sequencia !== sequenciaUsuarios.current) return
    if (resultado.error) setErro(resultado.error.message)
    else {
      const lista = resultado.data ?? []
      setUsuarios(lista)
      setMetaUsuarios(normalizarMeta(resultado.meta, estadoUsuarios, lista.length))
    }
    setCarregandoUsuarios(false)
  }, [estadoUsuarios])

  const carregarEventos = useCallback(async () => {
    const sequencia = ++sequenciaEventos.current
    setCarregandoEventos(true)
    const resultado = (await supabase.rpc(
      'admin_listar_auditoria',
      argumentosPaginacao(estadoEventos),
    )) as ResultadoListaAdmin<Evento>
    if (sequencia !== sequenciaEventos.current) return
    if (resultado.error) setErro(resultado.error.message)
    else {
      const lista = resultado.data ?? []
      setEventos(lista)
      setMetaEventos(normalizarMeta(resultado.meta, estadoEventos, lista.length))
    }
    setCarregandoEventos(false)
  }, [estadoEventos])

  useEffect(() => { void carregarUsuarios() }, [carregarUsuarios])
  useEffect(() => { void carregarEventos() }, [carregarEventos])

  const carregando = aba === 'usuarios' ? carregandoUsuarios : carregandoEventos
  const atualizar = () => {
    setErro('')
    if (aba === 'usuarios') void carregarUsuarios()
    else void carregarEventos()
  }

  return <section className="space-y-5 text-slate-100">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-sm font-medium text-orange-400">Governança e rastreabilidade</p><h2 className="mt-1 text-xl font-bold">Usuários e auditoria</h2><p className="mt-1 text-sm text-slate-400">Consulta paginada de vínculos e das ações administrativas, buscada no servidor.</p></div><button onClick={atualizar} disabled={carregando} className="rounded-xl border border-white/10 px-4 py-2.5 text-sm font-semibold hover:bg-white/5 disabled:opacity-50">{carregando ? 'Atualizando...' : 'Atualizar dados'}</button></div>
    <nav className="flex gap-2" aria-label="Usuários e auditoria"><button onClick={() => setAba('usuarios')} aria-pressed={aba === 'usuarios'} className={'rounded-xl px-4 py-2 text-sm font-semibold '+(aba==='usuarios'?'bg-orange-500 text-slate-950':'bg-white/5 text-slate-300')}>Usuários</button><button onClick={() => setAba('auditoria')} aria-pressed={aba === 'auditoria'} className={'rounded-xl px-4 py-2 text-sm font-semibold '+(aba==='auditoria'?'bg-orange-500 text-slate-950':'bg-white/5 text-slate-300')}>Auditoria</button></nav>
    {erro && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">{erro}</p>}
    {aba==='usuarios' ? <>
      <AdminPaginacao id="admin-usuarios" rotuloBusca="Buscar usuário" placeholder="Nome, login, e-mail, oficina ou perfil..." ajuda="A busca no servidor cobre nome, login, e-mail, nome da oficina e perfil (dono/funcionario)." paginacao={paginacaoUsuarios} meta={metaUsuarios} carregando={carregandoUsuarios} />
      <div className={painel+' overflow-hidden'}>{carregandoUsuarios ? <p role="status" aria-live="polite" className="p-8 text-center text-sm text-slate-400">Carregando usuários...</p> : usuarios.length===0 ? <p className="p-8 text-center text-sm text-slate-400">Nenhum usuário encontrado{estadoUsuarios.busca ? ' para esta busca' : ''}.</p> : <div className="divide-y divide-white/[0.06]">{usuarios.map(u=><article key={u.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><h3 className="truncate font-semibold">{u.nome}</h3><p className="break-all text-sm text-slate-400">{u.email ?? 'Conta de autenticação não localizada'}</p><p className="mt-1 text-xs text-slate-500">{u.oficina_nome ?? 'Sem oficina vinculada'} · {u.papel} · Cadastro: {data(u.criado_em)}</p></div><div className="flex shrink-0 flex-wrap gap-2 text-xs"><span className={'rounded-full px-2.5 py-1 '+(u.email_confirmado?'bg-emerald-500/10 text-emerald-300':'bg-amber-500/10 text-amber-300')}>{u.email_confirmado?'E-mail confirmado':'E-mail pendente'}</span><span className="rounded-full bg-white/5 px-2.5 py-1 text-slate-400">Último acesso: {data(u.ultimo_acesso)}</span></div></article>)}</div>}</div>
    </> : <>
      <AdminPaginacao id="admin-auditoria" rotuloBusca="Buscar na auditoria" placeholder="Ação, e-mail ou motivo..." ajuda="A busca no servidor cobre ação, e-mail do administrador e motivo registrado." paginacao={paginacaoEventos} meta={metaEventos} carregando={carregandoEventos} />
      <div className={painel+' overflow-hidden'}>{carregandoEventos ? <p role="status" aria-live="polite" className="p-8 text-center text-sm text-slate-400">Carregando auditoria...</p> : eventos.length===0 ? <p className="p-8 text-center text-sm text-slate-400">{estadoEventos.busca ? 'Nenhum evento encontrado para esta busca.' : 'Ainda não há eventos registrados.'}</p> : <div className="divide-y divide-white/[0.06]">{eventos.map(e=><article key={e.id} className="space-y-1 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{e.acao.replaceAll('_',' ')}</h3><time className="text-xs text-slate-500">{data(e.criado_em)}</time></div><p className="text-sm text-slate-300">{e.motivo ?? 'Sem justificativa informada'}</p><p className="text-xs text-slate-500">Admin: {e.email ?? e.admin_id ?? '—'} · Oficina: {e.oficina_id ?? '—'}</p><details className="pt-1 text-xs text-slate-400"><summary className="cursor-pointer">Detalhes do evento</summary><pre className="mt-2 overflow-x-auto rounded-lg bg-black/20 p-3">{JSON.stringify(e.detalhes,null,2)}</pre></details></article>)}</div>}</div>
    </>}
  </section>
}
