import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'

type Usuario = { id: string; nome: string; email: string | null; papel: string; oficina_id: string | null; oficina_nome: string | null; email_confirmado: boolean; criado_em: string | null; ultimo_acesso: string | null; conta_auth_encontrada: boolean }
type Evento = { id: string; admin_id: string | null; email: string | null; oficina_id: string | null; acao: string; motivo: string | null; criado_em: string | null; detalhes: Record<string, unknown> }
const painel = 'rounded-2xl border border-white/10 bg-[#101925]'
const data = (value: string | null) => value ? new Date(value).toLocaleString('pt-BR') : '—'

export default function AdminGestao() {
  const [usuarios, setUsuarios] = useState<Usuario[]>([])
  const [eventos, setEventos] = useState<Evento[]>([])
  const [busca, setBusca] = useState('')
  const [aba, setAba] = useState<'usuarios' | 'auditoria'>('usuarios')
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const carregar = useCallback(async () => {
    setCarregando(true); setErro('')
    const [u, a] = await Promise.all([supabase.rpc('admin_listar_usuarios'), supabase.rpc('admin_listar_auditoria')])
    if (u.error) setErro(u.error.message); else setUsuarios((u.data ?? []) as Usuario[])
    if (a.error) setErro(a.error.message); else setEventos((a.data ?? []) as Evento[])
    setCarregando(false)
  }, [])
  useEffect(() => { void carregar() }, [carregar])
  const filtrados = useMemo(() => { const q = busca.trim().toLocaleLowerCase('pt-BR'); return usuarios.filter(u => !q || [u.nome,u.email,u.oficina_nome,u.papel].some(v => String(v ?? '').toLocaleLowerCase('pt-BR').includes(q))) }, [usuarios,busca])
  return <section className="space-y-5 text-slate-100">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-sm font-medium text-orange-400">Governança e rastreabilidade</p><h2 className="mt-1 text-xl font-bold">Usuários e auditoria</h2><p className="mt-1 text-sm text-slate-400">Consulta centralizada de vínculos e das últimas 200 ações administrativas.</p></div><button onClick={() => void carregar()} disabled={carregando} className="rounded-xl border border-white/10 px-4 py-2.5 text-sm font-semibold hover:bg-white/5 disabled:opacity-50">{carregando ? 'Atualizando...' : 'Atualizar dados'}</button></div>
    <nav className="flex gap-2"><button onClick={() => setAba('usuarios')} className={'rounded-xl px-4 py-2 text-sm font-semibold '+(aba==='usuarios'?'bg-orange-500 text-slate-950':'bg-white/5 text-slate-300')}>Usuários ({usuarios.length})</button><button onClick={() => setAba('auditoria')} className={'rounded-xl px-4 py-2 text-sm font-semibold '+(aba==='auditoria'?'bg-orange-500 text-slate-950':'bg-white/5 text-slate-300')}>Auditoria ({eventos.length})</button></nav>
    {erro && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">{erro}</p>}
    {aba==='usuarios' ? <><label className="block text-sm text-slate-400">Buscar usuário, e-mail, oficina ou perfil<input value={busca} onChange={e=>setBusca(e.target.value)} placeholder="Digite para filtrar..." className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#0a111b] px-3 py-3 text-sm text-white outline-none focus:border-orange-400" /></label><div className={painel+' overflow-hidden'}>{carregando ? <p role="status" aria-live="polite" className="p-8 text-center text-sm text-slate-400">Carregando usuários...</p> : filtrados.length===0 ? <p className="p-8 text-center text-sm text-slate-400">Nenhum usuário encontrado.</p> : <div className="divide-y divide-white/[0.06]">{filtrados.map(u=><article key={u.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><h3 className="truncate font-semibold">{u.nome}</h3><p className="break-all text-sm text-slate-400">{u.email ?? 'Conta de autenticação não localizada'}</p><p className="mt-1 text-xs text-slate-500">{u.oficina_nome ?? 'Sem oficina vinculada'} · {u.papel} · Cadastro: {data(u.criado_em)}</p></div><div className="flex shrink-0 flex-wrap gap-2 text-xs"><span className={'rounded-full px-2.5 py-1 '+(u.email_confirmado?'bg-emerald-500/10 text-emerald-300':'bg-amber-500/10 text-amber-300')}>{u.email_confirmado?'E-mail confirmado':'E-mail pendente'}</span><span className="rounded-full bg-white/5 px-2.5 py-1 text-slate-400">Último acesso: {data(u.ultimo_acesso)}</span></div></article>)}</div>}</div></> : <div className={painel+' overflow-hidden'}>{carregando ? <p role="status" aria-live="polite" className="p-8 text-center text-sm text-slate-400">Carregando auditoria...</p> : eventos.length===0 ? <p className="p-8 text-center text-sm text-slate-400">Ainda não há eventos registrados.</p> : <div className="divide-y divide-white/[0.06]">{eventos.map(e=><article key={e.id} className="space-y-1 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{e.acao.replaceAll('_',' ')}</h3><time className="text-xs text-slate-500">{data(e.criado_em)}</time></div><p className="text-sm text-slate-300">{e.motivo ?? 'Sem justificativa informada'}</p><p className="text-xs text-slate-500">Admin: {e.email ?? e.admin_id ?? '—'} · Oficina: {e.oficina_id ?? '—'}</p><details className="pt-1 text-xs text-slate-400"><summary className="cursor-pointer">Detalhes do evento</summary><pre className="mt-2 overflow-x-auto rounded-lg bg-black/20 p-3">{JSON.stringify(e.detalhes,null,2)}</pre></details></article>)}</div>}</div>}
  </section>
}
