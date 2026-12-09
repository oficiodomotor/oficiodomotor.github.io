// Base de analytics de funil e captura de erros do frontend.
//
// DESLIGADA por padrão: sem configuração pública explícita, nenhum evento é
// enviado e nenhum listener global é instalado. Não há provedor externo
// embutido; ativar exige definir, em build público não secreto:
//   VITE_TELEMETRIA_ATIVA=true
//   VITE_TELEMETRIA_ENDPOINT=https://... (endpoint próprio aprovado)
// Nunca coloque chave secreta em variável VITE_*: ela vai para o navegador.
//
// Privacidade: só propriedades de uma lista permitida (plano, origem, status,
// etapa) com valores curtos e saneados são enviadas. E-mails, telefones,
// tokens e query strings são redigidos. Ver FASE2_ATIVACAO.md.

export type EventoFunil =
  | 'checkout_visualizado'
  | 'cadastro_iniciado'
  | 'cadastro_concluido'
  | 'trial_iniciado'
  | 'checkout_pix_iniciado'
  | 'assinatura_cancelamento_solicitado'
  | 'erro_frontend'

export type PropriedadesEvento = {
  plano?: string
  origem?: string
  status?: string
  etapa?: string
}

const CHAVES_PERMITIDAS = ['plano', 'origem', 'status', 'etapa'] as const

export function sanitizarTexto(valor: unknown, limite = 300): string {
  return String(valor ?? '')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/https?:\/\/[^\s'")]+/gi, (url) => url.split('?')[0].split('#')[0])
    .replace(/\b\d{10,13}\b/g, '[numero]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[token]')
    .slice(0, limite)
}

export function propriedadesSeguras(
  propriedades: PropriedadesEvento = {},
): Record<string, string> {
  const seguras: Record<string, string> = {}
  for (const chave of CHAVES_PERMITIDAS) {
    const valor = propriedades[chave]
    if (typeof valor === 'string' && valor.trim()) {
      seguras[chave] = sanitizarTexto(valor.trim(), 60)
    }
  }
  return seguras
}

type ConfiguracaoTelemetria = { ativa: boolean; endpoint: string | null }

export function configuracaoTelemetria(
  env: Record<string, unknown> = import.meta.env as Record<string, unknown>,
): ConfiguracaoTelemetria {
  const endpointBruto = typeof env.VITE_TELEMETRIA_ENDPOINT === 'string'
    ? env.VITE_TELEMETRIA_ENDPOINT.trim()
    : ''
  let endpoint: string | null = null
  try {
    const url = new URL(endpointBruto)
    if (url.protocol === 'https:') endpoint = url.toString()
  } catch {
    endpoint = null
  }
  return {
    ativa: env.VITE_TELEMETRIA_ATIVA === 'true' && endpoint !== null,
    endpoint,
  }
}

function enviar(evento: EventoFunil, propriedades: Record<string, string>): void {
  const config = configuracaoTelemetria()
  if (!config.ativa || !config.endpoint || typeof window === 'undefined') return
  const corpo = JSON.stringify({
    evento,
    propriedades,
    rota: window.location.pathname,
    ocorrido_em: new Date().toISOString(),
  })
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      navigator.sendBeacon(config.endpoint, new Blob([corpo], { type: 'application/json' }))
      return
    }
    void fetch(config.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: corpo,
      keepalive: true,
      credentials: 'omit',
    }).catch(() => {})
  } catch {
    // Telemetria nunca pode quebrar o fluxo do usuário.
  }
}

export function registrarEvento(
  evento: EventoFunil,
  propriedades: PropriedadesEvento = {},
): void {
  enviar(evento, propriedadesSeguras(propriedades))
}

let capturaInstalada = false

export function instalarCapturaErros(): void {
  if (capturaInstalada || typeof window === 'undefined') return
  if (!configuracaoTelemetria().ativa) return
  capturaInstalada = true
  window.addEventListener('error', (event) => {
    enviar('erro_frontend', {
      etapa: 'window_error',
      status: sanitizarTexto(event.message, 200),
    })
  })
  window.addEventListener('unhandledrejection', (event) => {
    const motivo = event.reason instanceof Error ? event.reason.message : String(event.reason ?? '')
    enviar('erro_frontend', {
      etapa: 'unhandled_rejection',
      status: sanitizarTexto(motivo, 200),
    })
  })
}
