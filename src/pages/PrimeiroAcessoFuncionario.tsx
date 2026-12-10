import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Emblema } from '../components/Cenario'
import { useAuth } from '../hooks/useAuth'
import { supabase } from '../lib/supabase'

export default function PrimeiroAcessoFuncionario() {
  const { perfil, sair } = useAuth()
  const navigate = useNavigate()
  const [senha, setSenha] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  async function salvar(e: FormEvent) {
    e.preventDefault()
    setErro('')
    if (senha.length < 10) {
      setErro('A nova senha precisa ter pelo menos 10 caracteres.')
      return
    }
    if (senha !== confirmacao) {
      setErro('As senhas não conferem.')
      return
    }

    setSalvando(true)
    try {
      const { data, error } = await supabase.functions.invoke('gerenciar-acesso-funcionario', {
        body: { acao: 'trocar_senha', senha_nova: senha },
      })
      if (error || data?.error || !data?.ok) {
        setErro(data?.message ?? data?.error ?? 'Não foi possível alterar a senha. Confira a conexão e tente novamente.')
        return
      }
      setSenha('')
      setConfirmacao('')
      await sair()
      navigate('/entrar', { replace: true })
    } catch {
      setErro('Não foi possível alterar a senha. Confira sua conexão e tente novamente.')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0b1016] px-4 py-10 text-slate-100">
      <section className="w-full max-w-lg rounded-3xl border border-slate-700 bg-[#151d27] p-6 shadow-2xl sm:p-9">
        <div className="mb-7 flex items-center gap-3">
          <Emblema tamanho={52} />
          <div>
            <strong className="block tracking-wider">OFÍCIO DO MOTOR</strong>
            <span className="text-[10px] tracking-[.2em] text-slate-400">ACESSO DA EQUIPE</span>
          </div>
        </div>
        <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-[11px] font-bold tracking-wider text-amber-300">{perfil?.senha_temporaria_expirada ? 'SENHA TEMPORÁRIA EXPIRADA' : 'PRIMEIRO ACESSO'}</span>
        <h1 className="mt-4 text-3xl font-extrabold">{perfil?.senha_temporaria_expirada ? 'Sua senha temporária expirou' : 'Crie sua senha pessoal'}</h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-300">
          {perfil?.senha_temporaria_expirada
            ? <>Olá, {perfil?.nome}. A senha temporária fornecida pelo responsável tinha validade de 7 dias e expirou, então este acesso está bloqueado. Peça ao dono da oficina para gerar uma nova senha temporária para você.</>
            : <>Olá, {perfil?.nome}. O código fornecido pelo responsável é temporário{perfil?.senha_temporaria_expira_em ? <> e vale até {new Date(perfil.senha_temporaria_expira_em).toLocaleString('pt-BR')}</> : null}. Para proteger seu acesso, escolha agora uma senha que só você conheça.</>}
        </p>
        {!perfil?.senha_temporaria_expirada && (
        <form onSubmit={salvar} className="mt-6 space-y-4">
          <label className="block text-sm font-semibold text-slate-300">
            Nova senha
            <input
              className="mt-1 w-full rounded-xl border border-slate-700 bg-[#0e151d] px-4 py-3 text-base text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              type="password"
              autoComplete="new-password"
              minLength={10}
              maxLength={128}
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              placeholder="Pelo menos 10 caracteres"
              required
            />
          </label>
          <label className="block text-sm font-semibold text-slate-300">
            Confirme a nova senha
            <input
              className="mt-1 w-full rounded-xl border border-slate-700 bg-[#0e151d] px-4 py-3 text-base text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              type="password"
              autoComplete="new-password"
              minLength={10}
              maxLength={128}
              value={confirmacao}
              onChange={(e) => setConfirmacao(e.target.value)}
              placeholder="Digite a senha novamente"
              required
            />
          </label>
          {erro && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">{erro}</p>}
          <button type="submit" disabled={salvando} className="w-full rounded-xl bg-amber-400 px-5 py-3 font-extrabold text-slate-950 transition hover:bg-amber-300 disabled:opacity-60">
            {salvando ? 'Salvando senha...' : 'Salvar senha e ir para login'}
          </button>
        </form>
        )}
        {!perfil?.senha_temporaria_expirada && (
          <p className="mt-5 text-xs leading-relaxed text-slate-500">
            Depois de salvar, você será direcionado ao login para entrar novamente com sua senha pessoal. Você terá acesso somente às ordens de serviço atribuídas; o Financeiro e as configurações continuam exclusivos do responsável.
          </p>
        )}
        <button type="button" onClick={() => void sair()} className="mt-5 text-sm font-semibold text-slate-400 underline decoration-slate-600 underline-offset-4">
          Sair da conta
        </button>
      </section>
    </main>
  )
}
