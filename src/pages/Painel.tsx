import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { supabase } from '../lib/supabase'
import { formatarMoeda } from '../lib/formatos'
import { hojeISO } from '../lib/lembretes'
import { ROTULO, STATUS, type StatusOS } from '../lib/status'
import { botao } from './Clientes'
import { nomeVeiculoPlural, nomeVeiculoSingular } from '../lib/veiculos'

type Resumo = {
  porStatus: Partial<Record<StatusOS, number>>
  lembretes: number
  recebido: number | null
  aReceber: number | null
}

const soma = (l: { valor: number }[] | null) => (l ?? []).reduce((s, x) => s + Number(x.valor), 0)

export default function Painel() {
  const { perfil } = useAuth()
  const [r, setR] = useState<Resumo | null>(null)
  const [erro, setErro] = useState('')
  const completo = perfil?.oficina.plano === 'completo'
  const veiculoSingular = nomeVeiculoSingular(perfil?.oficina.tipo_atendimento ?? 'moto')
  const veiculoPlural = nomeVeiculoPlural(perfil?.oficina.tipo_atendimento ?? 'moto')
  const tipoAtendimento = perfil?.oficina.tipo_atendimento ?? 'moto'
  const podeVerFinanceiro = completo

  useEffect(() => {
    if (!perfil) return
    let ativo = true
    setR(null)
    setErro('')
    const hoje = hojeISO()
    const mes = hoje.slice(0, 7)
    const [a, m] = mes.split('-').map(Number)
    const fim = m === 12 ? `${a + 1}-01-01` : `${a}-${String(m + 1).padStart(2, '0')}-01`
    ;(async () => {
      try {
        const [os, lem, rec, rcb] = await Promise.all([
          supabase.from('ordens_servico').select('status').not('status', 'in', '(entregue,cancelado)'),
          completo
            ? supabase.from('lembretes').select('id', { count: 'exact', head: true }).eq('enviado', false).lte('data_prevista', hoje)
            : Promise.resolve({ data: null, count: 0 }),
          podeVerFinanceiro
            ? supabase.from('financeiro').select('valor').eq('tipo', 'entrada').eq('pago', true).gte('data', `${mes}-01`).lt('data', fim)
            : Promise.resolve({ data: null }),
          podeVerFinanceiro
            ? supabase.from('financeiro').select('valor').eq('tipo', 'entrada').eq('pago', false)
            : Promise.resolve({ data: null }),
        ])
        for (const resultado of [os, lem, rec, rcb]) {
          if ('error' in resultado && resultado.error) throw resultado.error
        }
        const porStatus: Resumo['porStatus'] = {}
        for (const o of (os.data ?? []) as { status: StatusOS }[]) porStatus[o.status] = (porStatus[o.status] ?? 0) + 1
        if (ativo) {
          setR({
            porStatus,
            lembretes: lem.count ?? 0,
            recebido: podeVerFinanceiro ? soma(rec.data as { valor: number }[] | null) : null,
            aReceber: podeVerFinanceiro ? soma(rcb.data as { valor: number }[] | null) : null,
          })
        }
      } catch {
        if (ativo) setErro('Não foi possível carregar os indicadores. Verifique sua conexão e tente novamente.')
      }
    })()
    return () => { ativo = false }
  }, [perfil, completo, podeVerFinanceiro])

  const abertas = r ? STATUS.filter((s) => (r.porStatus[s] ?? 0) > 0) : []

  const totalAbertas = r ? Object.values(r.porStatus).reduce((s, n) => s + (n ?? 0), 0) : 0

  return (
    <div className="space-y-6">
      <section className={`heroi heroi--${tipoAtendimento}`}>
        <div className="heroi-fotos" aria-hidden="true">
          {tipoAtendimento !== 'carro' && <img src="/img/oficina-moto-real.jpg" alt="" />}
          {tipoAtendimento !== 'moto' && <img src="/img/mecanico-carro-real.jpg" alt="" />}
        </div>
        <div className="heroi-veu" aria-hidden="true" />
        <div className="heroi-conteudo">
          <p className="saudacao">Olá, {perfil?.nome}</p>
          <h1>{perfil?.oficina.nome}</h1>
          <p className="mt-2 text-gray-200">
            {r ? (totalAbertas === 0 ? 'Tudo em dia. Nenhum veículo em serviço agora.' : `${totalAbertas} ${totalAbertas === 1 ? veiculoSingular : veiculoPlural} em serviço na oficina.`) : 'Abrindo sua oficina...'}
          </p>
          <Link to="/os/nova" className={`${botao} mt-5 inline-block`}>+ Novo serviço</Link>
        </div>
        <div className="listra-perigo" />
      </section>

      {!r ? (
        <p className={erro ? "rounded-lg bg-red-100 p-3 text-red-700" : "text-gray-600"} role={erro ? "alert" : undefined}>{erro || 'Carregando...'}</p>
      ) : (
        <>
          <section className="space-y-3">
            <div>
              <h2>Serviços em andamento</h2>
              <p className="mt-1 text-sm text-gray-600">Veja quantos atendimentos estão em cada etapa e abra a lista para acompanhar os detalhes.</p>
            </div>
            {abertas.length === 0 ? (
              <p className="text-gray-600">Nenhum serviço em andamento por enquanto.</p>
            ) : (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {abertas.map((s) => (
                  <Link key={s} to="/os" className="painel-status-card">
                    <strong className="painel-status-numero">{r.porStatus[s] ?? 0}</strong>
                    <span className="painel-status-rotulo">{ROTULO[s]}</span>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {(completo || podeVerFinanceiro) && (
            <div className={`grid gap-3 ${podeVerFinanceiro ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
              {completo && (
                <Link to="/lembretes" className="placar chapa-xadrez block">
                  <div className="placar-rotulo">Lembretes para enviar hoje</div>
                  <div className={`placar-valor ${r.lembretes > 0 ? 'text-orange-600' : 'text-gray-800'}`}>{r.lembretes}</div>
                </Link>
              )}
              {podeVerFinanceiro && (
                <>
                  <Link to="/financeiro" className="placar aco-escovado block">
                    <div className="placar-rotulo">Recebido no mês</div>
                    <div className="placar-valor text-orange-400">{formatarMoeda(r.recebido ?? 0)}</div>
                  </Link>
                  <Link to="/financeiro" className="placar aco-escovado block">
                    <div className="placar-rotulo">A receber</div>
                    <div className="placar-valor text-gray-800">{formatarMoeda(r.aReceber ?? 0)}</div>
                  </Link>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

