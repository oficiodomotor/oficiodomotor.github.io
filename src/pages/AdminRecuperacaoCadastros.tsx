import { useState } from 'react'
import { supabase } from '../lib/supabase'

type Diagnostico = {
  email: string
  auth_existe: boolean
  auth_user_id: string | null
  email_confirmado: boolean
  auth_criado_em: string | null
  ultimo_login: string | null
  telefone: string | null
  nome_metadata: string | null
  perfil: { id: string; papel: string; oficina_id: string; oficina_nome: string; oficina_telefone: string | null; oficina_status: string } | null
  reserva_email_usada: boolean
  reserva_telefone_usada: boolean
  oficinas_sem_dono: Array<{id:string;nome:string;telefone:string|null;plano:string;status_assinatura:string;criado_em:string;telefone_compativel:boolean}>
  alertas: Array<{motivo:string;criado_em:string;revisado_em:string|null}>
  auditoria: Array<{acao:string;motivo:string;criado_em:string;oficina_id:string|null;detalhes:Record<string,unknown>}>
}

const campo = 'mt-1 w-full rounded-xl border border-white/10 bg-[#090f17] px-3 py-2.5 text-sm text-white outline-none focus:border-orange-400'
const data = (v: string | null) => v ? new Date(v).toLocaleString('pt-BR') : '—'

export default function AdminRecuperacaoCadastros() {
  const [email,setEmail] = useState('')
  const [nome,setNome] = useState('')
  const [motivo,setMotivo] = useState('')
  const [diagnostico,setDiagnostico] = useState<Diagnostico|null>(null)
  const [liberarEmail,setLiberarEmail] = useState(true)
  const [liberarTelefone,setLiberarTelefone] = useState(false)
  const [busy,setBusy] = useState(false)
  const [erro,setErro] = useState('')
  const [aviso,setAviso] = useState('')

  async function diagnosticar() {
    setBusy(true); setErro(''); setAviso(''); setDiagnostico(null)
    const {data:resultado,error} = await supabase.rpc('admin_diagnosticar_cadastro',{p_email:email.trim().toLowerCase()})
    setBusy(false)
    if(error){setErro(error.message);return}
    setDiagnostico(resultado as Diagnostico)
    setNome((resultado as Diagnostico).nome_metadata ?? '')
    setLiberarEmail((resultado as Diagnostico).reserva_email_usada)
    setLiberarTelefone(false)
  }

  async function reassociar(oficina: Diagnostico['oficinas_sem_dono'][number]) {
    if(!diagnostico) return
    if(!window.confirm(`Confirma associar a conta ${diagnostico.email} à oficina "${oficina.nome}"? O telefone precisa coincidir. Os dados existentes serão preservados.`)) return
    setBusy(true); setErro(''); setAviso('')
    const {error} = await supabase.rpc('admin_reassociar_dono_oficina',{
      p_email:diagnostico.email,p_oficina_id:oficina.id,p_nome:nome.trim(),p_motivo:motivo.trim()
    })
    setBusy(false)
    if(error){setErro(error.message);return}
    setAviso('Conta associada à oficina existente. Os dados e históricos foram preservados.')
    await diagnosticar()
  }

  async function liberarReservas() {
    if(!diagnostico) return
    if(!window.confirm('Confirma liberar as reservas selecionadas? Isso permitirá uma nova tentativa de iniciar o teste grátis; a regra continuará valendo para cadastros futuros.')) return
    setBusy(true); setErro(''); setAviso('')
    const {data:resultado,error} = await supabase.rpc('admin_liberar_reserva_trial',{
      p_email:diagnostico.email,p_liberar_email:liberarEmail,p_liberar_telefone:liberarTelefone,p_motivo:motivo.trim()
    })
    setBusy(false)
    if(error){setErro(error.message);return}
    const r = resultado as {email_liberado:boolean;telefone_liberado:boolean}
    setAviso(`Reservas liberadas: e-mail ${r.email_liberado?'sim':'não'}; telefone ${r.telefone_liberado?'sim':'não'}. O usuário deve sair e entrar novamente para repetir a criação da oficina.`)
    await diagnosticar()
  }

  const telefoneValido = Boolean(diagnostico?.telefone && /^[1-9][1-9]9?[0-9]{8}$/.test(diagnostico.telefone))
  const podeLiberar = Boolean(diagnostico && !diagnostico.perfil && (diagnostico.reserva_email_usada || diagnostico.reserva_telefone_usada))
  const podeReassociar = Boolean(diagnostico?.auth_existe && diagnostico.email_confirmado && !diagnostico.perfil)

  return <section className="space-y-5">
    <div>
      <p className="text-sm font-medium text-orange-400">Suporte e integridade</p>
      <h2 className="mt-1 text-xl font-bold">Central de recuperação de cadastros</h2>
      <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-400">Pesquise pelo e-mail para verificar Auth, vínculo com oficina, reservas do teste grátis, alertas e oficinas sem responsável. Nenhuma ação apaga dados de clientes, OS, estoque ou pagamentos.</p>
    </div>

    <div className="rounded-2xl border border-white/[0.08] bg-[#101925] p-5">
      <label className="block text-sm font-semibold text-slate-300">E-mail da conta<input className={campo} type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="cliente@exemplo.com" autoComplete="off"/></label>
      <button disabled={busy || !email.includes('@')} onClick={()=>void diagnosticar()} className="mt-3 rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-bold text-[#17130f] disabled:opacity-50">{busy?'Consultando...':'Diagnosticar cadastro'}</button>
    </div>

    {erro && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-300">{erro}</p>}
    {aviso && <p role="status" className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-4 text-sm text-emerald-300">{aviso}</p>}

    {diagnostico && <>
      <div className="rounded-2xl border border-white/[0.08] bg-[#101925] p-5">
        <h3 className="font-bold">Resultado do diagnóstico</h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl bg-white/[0.03] p-3"><p className="text-xs text-slate-400">Conta no Supabase Auth</p><p className="mt-1 font-semibold">{diagnostico.auth_existe?'Encontrada':'Não encontrada'}</p></div>
          <div className="rounded-xl bg-white/[0.03] p-3"><p className="text-xs text-slate-400">E-mail confirmado</p><p className="mt-1 font-semibold">{diagnostico.email_confirmado?'Sim':'Não / sem conta'}</p></div>
          <div className="rounded-xl bg-white/[0.03] p-3"><p className="text-xs text-slate-400">Telefone</p><p className="mt-1 font-semibold">{diagnostico.telefone||'Não informado'}</p></div>
          <div className="rounded-xl bg-white/[0.03] p-3"><p className="text-xs text-slate-400">Perfil no sistema</p><p className="mt-1 font-semibold">{diagnostico.perfil?diagnostico.perfil.papel:'Sem vínculo'}</p>{diagnostico.perfil&&<p className="mt-1 text-xs text-slate-400">{diagnostico.perfil.oficina_nome} · {diagnostico.perfil.oficina_status}</p>}</div>
          <div className="rounded-xl bg-white/[0.03] p-3"><p className="text-xs text-slate-400">Reserva do e-mail</p><p className="mt-1 font-semibold">{diagnostico.reserva_email_usada?'Já utilizada':'Disponível'}</p></div>
          <div className="rounded-xl bg-white/[0.03] p-3"><p className="text-xs text-slate-400">Reserva do telefone</p><p className="mt-1 font-semibold">{diagnostico.reserva_telefone_usada?'Já utilizada':'Disponível'}</p></div>
        </div>
        <p className="mt-3 text-xs text-slate-500">Conta criada: {data(diagnostico.auth_criado_em)} · Último acesso: {data(diagnostico.ultimo_login)}</p>
        <label className="mt-4 block text-sm font-semibold text-slate-300">Justificativa da ação (obrigatória)<textarea className={campo} rows={3} maxLength={500} value={motivo} onChange={e=>setMotivo(e.target.value)} placeholder="Ex.: conta anterior excluída por engano; identidade e titularidade conferidas."/></label>
        {diagnostico.alertas.length>0&&<div className="mt-4 rounded-xl border border-amber-400/20 bg-amber-400/5 p-3"><p className="text-sm font-semibold text-amber-200">Histórico de bloqueios de teste</p>{diagnostico.alertas.map((a,i)=><p key={i} className="mt-1 text-xs text-slate-300">{a.motivo.replaceAll('_',' ')} · {data(a.criado_em)} · {a.revisado_em?'revisado':'pendente'}</p>)}</div>}
        {diagnostico.auditoria.length>0&&<div className="mt-4 rounded-xl border border-white/10 p-3"><p className="text-sm font-semibold">Histórico de ações administrativas</p>{diagnostico.auditoria.map((a,i)=><p key={i} className="mt-2 text-xs text-slate-300">{a.acao==='reassociar_dono'?'Oficina recuperada':'Reserva de teste liberada'} · {data(a.criado_em)}<br/>{a.motivo}</p>)}</div>}
      </div>

      {diagnostico.oficinas_sem_dono.length>0&&<div className="rounded-2xl border border-white/[0.08] bg-[#101925] p-5">
        <h3 className="font-bold">Oficinas sem responsável vinculado</h3>
        <p className="mt-1 text-sm text-slate-400">Podem conter histórico de uma conta excluída. A associação só é permitida quando o telefone da conta confirmada coincide exatamente com o da oficina.</p>
        <div className="mt-3 space-y-3">{diagnostico.oficinas_sem_dono.map(o=><article key={o.id} className="rounded-xl border border-white/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold">{o.nome}</p><p className="text-xs text-slate-400">Telefone: {o.telefone||'—'} · {o.plano} · {o.status_assinatura}</p><p className="text-xs text-slate-500">Criada em {data(o.criado_em)}</p></div>
          <span className={o.telefone_compativel?'rounded-full bg-emerald-400/10 px-2 py-1 text-xs text-emerald-300':'rounded-full bg-slate-500/10 px-2 py-1 text-xs text-slate-400'}>{o.telefone_compativel?'Telefone coincide':'Telefone diferente'}</span></div>
          {o.telefone_compativel&&podeReassociar&&<button disabled={busy||motivo.trim().length<15} onClick={()=>void reassociar(o)} className="mt-3 rounded-lg bg-orange-500 px-3 py-2 text-sm font-bold text-black disabled:opacity-40">Recuperar esta oficina</button>}
        </article>)}</div>
      </div>}

      {podeLiberar&&<div className="rounded-2xl border border-amber-400/20 bg-[#101925] p-5">
        <h3 className="font-bold">Liberar nova tentativa de teste grátis</h3>
        <p className="mt-1 text-sm text-slate-400">Use somente se não houver oficina antiga a recuperar e depois de verificar a identidade do solicitante.</p>
        <div className="mt-4 space-y-2 text-sm text-slate-200">
          <label className="flex items-center gap-2"><input type="checkbox" checked={liberarEmail} onChange={e=>setLiberarEmail(e.target.checked)} disabled={!diagnostico.reserva_email_usada}/> Liberar reserva deste e-mail</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={liberarTelefone} onChange={e=>setLiberarTelefone(e.target.checked)} disabled={!diagnostico.reserva_telefone_usada||!diagnostico.auth_existe||!diagnostico.email_confirmado||!telefoneValido}/> Liberar reserva deste telefone</label>
        </div>
        
        <button disabled={busy||motivo.trim().length<15||(!liberarEmail&&!liberarTelefone)} onClick={()=>void liberarReservas()} className="mt-3 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-2.5 text-sm font-bold text-amber-200 disabled:opacity-40">Liberar reservas selecionadas</button>
      </div>}
    </>}
  </section>
}
