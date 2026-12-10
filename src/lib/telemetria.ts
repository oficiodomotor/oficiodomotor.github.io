// Base de analytics de funil e captura de erros do frontend.
//
// DESLIGADA por padrão: sem configuração pública explícita, nenhum evento é
// enviado e nenhum listener global é instalado. Não há provedor externo
// embutido; ativar exige decisão do responsável (ver FASE2_ATIVACAO.md) e
// definir, em build público não secreto:
//   VITE_TELEMETRIA_ATIVA=true
//   VITE_TELEMETRIA_ENDPOINT=https://... (endpoint próprio aprovado)
// Nunca coloque chave secreta em variável VITE_*: ela vai para o navegador.
//
// Privacidade: só eventos e propriedades de listas permitidas, com valores
// curtos e saneados. E-mails, telefones, documentos, placas, tokens, query
// strings e identificadores embutidos na rota (ex.: /orcamento/:token) são
// redigidos antes de qualquer envio.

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

export const CHAVES_PROPRIEDADES_TELEMETRIA = ['plano', 'origem', 'status', 'etapa'] as const

// Catálogo fechado do que PODERIA ser coletado se a telemetria for ativada.
// O painel administrativo exibe esta lista; nenhum evento fora dela é aceito,
// nem mesmo se um chamador futuro tentar registrá-lo.
export const CATALOGO_EVENTOS_TELEMETRIA: ReadonlyArray<{
  evento: EventoFunil
  descricao: string
  propriedades: ReadonlyArray<(typeof CHAVES_PROPRIEDADES_TELEMETRIA)[number]>
}> = [
  { evento: 'checkout_visualizado', descricao: 'Página de contratação visualizada', propriedades: ['plano'] },
  { evento: 'cadastro_iniciado', descricao: 'Clique para criar conta a partir da contratação', propriedades: ['plano', 'origem'] },
  { evento: 'cadastro_concluido', descricao: 'Cadastro de oficina concluído', propriedades: ['plano'] },
  { evento: 'trial_iniciado', descricao: 'Teste grátis iniciado no primeiro acesso', propriedades: ['plano'] },
  { evento: 'checkout_pix_iniciado', descricao: 'Clique para gerar a cobrança Pix da assinatura', propriedades: ['plano', 'status'] },
  { evento: 'assinatura_cancelamento_solicitado', descricao: 'Cancelamento da assinatura solicitado', propriedades: ['plano'] },
  { evento: 'erro_frontend', descricao: 'Erro global do navegador (mensagem saneada, sem pilha de chamadas)', propriedades: ['etapa', 'status'] },
]

const EVENTOS_PERMITIDOS = new Set<string>(CATALOGO_EVENTOS_TELEMETRIA.map(item => item.evento))

export function sanitizarTexto(valor: unknown, limite = 300): string {
  return String(valor ?? '')
    .replace(/https?:\/\/[^\s'")]+/gi, (bruta) => {
      try {
        const url = new URL(bruta)
        return url.origin + sanitizarRota(url.pathname)
      } catch {
        return '[url]'
      }
    })
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [token]')
    .replace(/\b(token|senha|password|secret|api[_-]?key|authorization)\s*[:=]\s*[^\s,;]+/gi, '$1=[redigido]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[token]')
    .replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, '[documento]')
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[documento]')
    .replace(/\(?\b\d{2}\)?\s?9\d{4}[- ]\d{4}\b/g, '[telefone]')
    .replace(/\b[A-Za-z]{3}-?\d[A-Za-z0-9]\d{2}\b/g, '[placa]')
    .replace(/\b\d{10,13}\b/g, '[numero]')
    .replace(/\b[0-9a-f]{20,}\b/gi, '[id]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[token]')
    .slice(0, limite)
}

// A rota entra no payload somente como caminho saneado: sem query string,
// sem fragmento e com segmentos que parecem identificador/token trocados
// por [id]. Isso protege rotas como /orcamento/:token, /os/:id e
// /clientes/:id mesmo se a telemetria for ativada no futuro.
export function sanitizarRota(rota: unknown): string {
  const caminho = String(rota ?? '').split('?')[0].split('#')[0]
  const segmentos = caminho.split('/').filter(Boolean).map((segmento) => {
    let decodificado = segmento
    try {
      decodificado = decodeURIComponent(segmento)
    } catch {
      decodificado = segmento
    }
    if (/^\d{6,}$/.test(decodificado)) return '[id]'
    if (/^[A-Za-z0-9_-]{16,}$/.test(decodificado)) return '[id]'
    if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(decodificado)) return '[id]'
    return sanitizarTexto(decodificado, 60)
  })
  return ('/' + segmentos.join('/')).slice(0, 200)
}

export function propriedadesSeguras(
  propriedades: PropriedadesEvento = {},
): Record<string, string> {
  const seguras: Record<string, string> = {}
  for (const chave of CHAVES_PROPRIEDADES_TELEMETRIA) {
    const valor = propriedades[chave]
    if (typeof valor === 'string' && valor.trim()) {
      seguras[chave] = sanitizarTexto(valor.trim(), 60)
    }
  }
  return seguras
}

export type PayloadEventoTelemetria = {
  evento: EventoFunil
  propriedades: Record<string, string>
  rota: string
  ocorrido_em: string
}

// Monta (sem enviar) o payload exato que sairia do navegador. Retorna null
// para evento fora do catálogo ou data inválida. Usado pelo envio, pelos
// testes e pelo exemplo exibido no painel administrativo.
export function montarPayloadEvento(
  evento: EventoFunil,
  propriedades: PropriedadesEvento = {},
  rota: unknown = '/',
  ocorridoEm: Date | string = new Date(),
): PayloadEventoTelemetria | null {
  if (!EVENTOS_PERMITIDOS.has(evento)) return null
  const data = ocorridoEm instanceof Date ? ocorridoEm : new Date(ocorridoEm)
  if (Number.isNaN(data.getTime())) return null
  const seguras = propriedadesSeguras(propriedades)
  if (evento === 'erro_frontend' && typeof propriedades.status === 'string' && propriedades.status.trim()) {
    // A mensagem de erro saneada pode ser um pouco maior que as demais
    // propriedades; continua sem e-mail/telefone/documento/token.
    seguras.status = sanitizarTexto(propriedades.status.trim(), 200)
  }
  return {
    evento,
    propriedades: seguras,
    rota: sanitizarRota(rota),
    ocorrido_em: data.toISOString(),
  }
}

const PADROES_SENSIVEIS: ReadonlyArray<RegExp> = [
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
  /\bBearer\s+\S+/i,
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/,
  /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/,
  /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/,
  /\b\d{10,13}\b/,
  /\b[A-Za-z0-9_-]{32,}\b/,
]

// Validação de referência para o endpoint que um dia receber os eventos:
// ele DEVE repetir estas checagens no servidor (o navegador não é confiável),
// além de limite de tamanho/rate-limit e CORS restrito à origem do site.
export function validarPayloadTelemetria(payload: unknown): { valido: boolean; erros: string[] } {
  const erros: string[] = []
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valido: false, erros: ['payload_nao_objeto'] }
  }
  const registro = payload as Record<string, unknown>
  const chavesPermitidas = new Set(['evento', 'propriedades', 'rota', 'ocorrido_em'])
  for (const chave of Object.keys(registro)) {
    if (!chavesPermitidas.has(chave)) erros.push(`chave_nao_permitida:${chave}`)
  }
  if (typeof registro.evento !== 'string' || !EVENTOS_PERMITIDOS.has(registro.evento)) {
    erros.push('evento_nao_permitido')
  }
  const propriedades = registro.propriedades
  if (!propriedades || typeof propriedades !== 'object' || Array.isArray(propriedades)) {
    erros.push('propriedades_invalidas')
  } else {
    for (const [chave, valor] of Object.entries(propriedades as Record<string, unknown>)) {
      if (!(CHAVES_PROPRIEDADES_TELEMETRIA as readonly string[]).includes(chave)) {
        erros.push(`propriedade_nao_permitida:${chave}`)
        continue
      }
      const limite = chave === 'status' && registro.evento === 'erro_frontend' ? 200 : 60
      if (typeof valor !== 'string' || valor.length > limite) {
        erros.push(`propriedade_invalida:${chave}`)
      } else if (PADROES_SENSIVEIS.some(padrao => padrao.test(valor))) {
        erros.push(`propriedade_sensivel:${chave}`)
      }
    }
  }
  if (
    typeof registro.rota !== 'string'
    || !registro.rota.startsWith('/')
    || registro.rota.includes('?')
    || registro.rota.includes('#')
    || registro.rota.length > 200
    || sanitizarRota(registro.rota) !== registro.rota
  ) {
    erros.push('rota_invalida')
  }
  if (
    typeof registro.ocorrido_em !== 'string'
    || Number.isNaN(Date.parse(registro.ocorrido_em))
  ) {
    erros.push('ocorrido_em_invalido')
  }
  return { valido: erros.length === 0, erros }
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
    // Somente https, sem credenciais embutidas e sem query/fragmento (onde
    // um token poderia ficar exposto no bundle público).
    if (url.protocol === 'https:' && !url.username && !url.password) {
      url.search = ''
      url.hash = ''
      endpoint = url.toString()
    }
  } catch {
    endpoint = null
  }
  return {
    ativa: env.VITE_TELEMETRIA_ATIVA === 'true' && endpoint !== null,
    endpoint,
  }
}

export type EstadoTelemetria = {
  ativa: boolean
  motivo: 'ativa' | 'flag_desligada' | 'endpoint_ausente' | 'endpoint_invalido'
  // Apenas o host do endpoint configurado (variável pública de build), para
  // o painel administrativo; nunca caminho, query ou credencial.
  endpointHost: string | null
}

export function estadoTelemetria(
  env: Record<string, unknown> = import.meta.env as Record<string, unknown>,
): EstadoTelemetria {
  const config = configuracaoTelemetria(env)
  const endpointHost = config.endpoint ? new URL(config.endpoint).host : null
  if (config.ativa) return { ativa: true, motivo: 'ativa', endpointHost }
  if (env.VITE_TELEMETRIA_ATIVA !== 'true') {
    return { ativa: false, motivo: 'flag_desligada', endpointHost }
  }
  const bruto = typeof env.VITE_TELEMETRIA_ENDPOINT === 'string'
    ? env.VITE_TELEMETRIA_ENDPOINT.trim()
    : ''
  return {
    ativa: false,
    motivo: bruto ? 'endpoint_invalido' : 'endpoint_ausente',
    endpointHost,
  }
}

function enviar(payload: PayloadEventoTelemetria): void {
  const config = configuracaoTelemetria()
  if (!config.ativa || !config.endpoint || typeof window === 'undefined') return
  const corpo = JSON.stringify(payload)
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
  if (!configuracaoTelemetria().ativa || typeof window === 'undefined') return
  const payload = montarPayloadEvento(evento, propriedades, window.location.pathname)
  if (payload) enviar(payload)
}

let capturaInstalada = false

export function instalarCapturaErros(): void {
  if (capturaInstalada || typeof window === 'undefined') return
  if (!configuracaoTelemetria().ativa) return
  capturaInstalada = true
  window.addEventListener('error', (event) => {
    const payload = montarPayloadEvento(
      'erro_frontend',
      { etapa: 'window_error', status: event.message },
      window.location.pathname,
    )
    if (payload) enviar(payload)
  })
  window.addEventListener('unhandledrejection', (event) => {
    const motivo = event.reason instanceof Error ? event.reason.message : String(event.reason ?? '')
    const payload = montarPayloadEvento(
      'erro_frontend',
      { etapa: 'unhandled_rejection', status: motivo },
      window.location.pathname,
    )
    if (payload) enviar(payload)
  })
}
