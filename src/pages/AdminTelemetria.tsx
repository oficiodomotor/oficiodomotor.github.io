import {
  CATALOGO_EVENTOS_TELEMETRIA,
  CHAVES_PROPRIEDADES_TELEMETRIA,
  estadoTelemetria,
  montarPayloadEvento,
  sanitizarRota,
} from '../lib/telemetria'

const MOTIVOS: Record<string, string> = {
  ativa: 'Flag ligada e endpoint https configurado neste build.',
  flag_desligada: 'A flag pública VITE_TELEMETRIA_ATIVA não está ligada neste build (padrão).',
  endpoint_ausente: 'A flag está ligada, mas nenhum endpoint foi configurado; nada é enviado.',
  endpoint_invalido: 'O endpoint configurado não é um endereço https válido; nada é enviado.',
}

// Painel somente leitura: mostra o estado real da telemetria neste build e o
// que seria coletado se ela fosse ativada. Não há botão de ativação aqui de
// propósito: ligar a coleta exige decisão do responsável sobre provedor,
// base legal/privacidade e retenção (ver FASE2_ATIVACAO.md) e só acontece
// por variável pública de build + novo deploy.
export default function AdminTelemetria() {
  const estado = estadoTelemetria()
  const exemplo = montarPayloadEvento(
    'checkout_visualizado',
    { plano: 'completo' },
    '/contratar',
    '2026-01-01T12:00:00.000Z',
  )

  return (
    <>
      <section className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm font-medium text-orange-400">Privacidade e diagnóstico</p>
          <h2 className="mt-1 text-xl font-bold">Telemetria e captura de erros</h2>
          <p className="mt-1 max-w-3xl text-sm text-slate-400">
            Estado da base de analytics de funil e erros do navegador neste build. Sem provedor
            externo embutido: enquanto estiver desligada, nenhum evento sai do navegador e os
            ouvintes globais de erro nem são instalados.
          </p>
        </div>
        <span className={`inline-flex shrink-0 rounded-full px-3 py-2 text-xs font-bold ${estado.ativa ? 'bg-amber-400/10 text-amber-300' : 'bg-emerald-400/10 text-emerald-300'}`}>
          {estado.ativa ? '● ATIVA neste build' : '● DESLIGADA'}
        </span>
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        <article className="rounded-2xl border border-white/[0.08] bg-[#101925] p-5">
          <p className="text-sm text-slate-400">Estado</p>
          <p className="mt-3 text-lg font-bold">{estado.ativa ? 'Coletando' : 'Nenhuma coleta'}</p>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">{MOTIVOS[estado.motivo]}</p>
        </article>
        <article className="rounded-2xl border border-white/[0.08] bg-[#101925] p-5">
          <p className="text-sm text-slate-400">Endpoint configurado</p>
          <p className="mt-3 break-all text-lg font-bold">{estado.endpointHost ?? 'Nenhum'}</p>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            Apenas o host da variável pública de build é exibido; caminho e query nunca aparecem aqui.
          </p>
        </article>
        <article className="rounded-2xl border border-white/[0.08] bg-[#101925] p-5">
          <p className="text-sm text-slate-400">Eventos possíveis</p>
          <p className="mt-3 text-lg font-bold">{CATALOGO_EVENTOS_TELEMETRIA.length} eventos fechados</p>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            Propriedades permitidas: {CHAVES_PROPRIEDADES_TELEMETRIA.join(', ')}. Qualquer outra
            chave ou evento é descartado antes do envio.
          </p>
        </article>
      </section>

      <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#101925]">
        <div className="border-b border-white/[0.07] p-5">
          <h3 className="font-bold">O que seria coletado se fosse ativada</h3>
          <p className="mt-1 text-xs text-slate-500">
            Lista fechada do código. Cada evento levaria somente: nome do evento, propriedades
            abaixo (valores curtos e saneados), rota saneada e data/hora.
          </p>
        </div>
        <div className="divide-y divide-white/[0.06]">
          {CATALOGO_EVENTOS_TELEMETRIA.map(item => (
            <article key={item.evento} className="flex flex-col gap-1 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-mono text-sm font-semibold text-slate-100">{item.evento}</p>
                <p className="mt-0.5 text-xs text-slate-400">{item.descricao}</p>
              </div>
              <p className="text-xs text-slate-500">propriedades: {item.propriedades.join(', ')}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="grid gap-3 lg:grid-cols-2">
        <article className="rounded-2xl border border-white/[0.08] bg-[#101925] p-5">
          <h3 className="font-bold">O que nunca é coletado</h3>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-400">
            <li>Nome, e-mail, telefone, CPF/CNPJ ou placa (redigidos até dentro de mensagens de erro);</li>
            <li>Token do link de orçamento, IDs de OS/cliente e query strings da rota;</li>
            <li>Conteúdo de ordens de serviço, clientes, financeiro ou fotos;</li>
            <li>Senha, token de sessão ou qualquer segredo (variável pública nunca guarda segredo);</li>
            <li>Pilha de chamadas (stack trace) dos erros — só a mensagem saneada.</li>
          </ul>
          <p className="mt-3 text-xs leading-relaxed text-slate-500">
            Exemplo de redação de rota: <span className="font-mono text-slate-300">/orcamento/&lt;token&gt;</span>
            {' '}viraria <span className="font-mono text-slate-300">{sanitizarRota('/orcamento/exemplo-de-token-publico')}</span>.
          </p>
        </article>
        <article className="rounded-2xl border border-white/[0.08] bg-[#101925] p-5">
          <h3 className="font-bold">Exemplo fictício de payload (não enviado)</h3>
          <pre className="mt-3 overflow-x-auto rounded-xl bg-[#090f17] p-4 font-mono text-xs leading-relaxed text-slate-300">
            {JSON.stringify(exemplo, null, 2)}
          </pre>
        </article>
      </section>

      <section className="rounded-2xl border border-amber-400/20 bg-amber-400/[0.06] p-5">
        <h3 className="font-bold text-amber-200">Para ativar um dia, falta decidir</h3>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-slate-300">
          <li>Provedor ou endpoint próprio que receberá os eventos (e custo/região, se houver);</li>
          <li>Base legal e atualização da Política de Privacidade antes da coleta;</li>
          <li>Prazo de retenção dos eventos e quem pode acessá-los;</li>
          <li>Só então ligar a flag pública de build e publicar um novo deploy.</li>
        </ol>
        <p className="mt-3 text-xs leading-relaxed text-slate-400">
          Passo a passo, proposta de retenção e validações exigidas do endpoint estão em
          FASE2_ATIVACAO.md no repositório. Desligar é voltar a flag para desligada e republicar.
        </p>
      </section>
    </>
  )
}
