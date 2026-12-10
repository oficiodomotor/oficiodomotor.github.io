import { describe, expect, it } from 'vitest'
import {
  CATALOGO_EVENTOS_TELEMETRIA,
  configuracaoTelemetria,
  estadoTelemetria,
  montarPayloadEvento,
  propriedadesSeguras,
  sanitizarRota,
  sanitizarTexto,
  validarPayloadTelemetria,
} from '../src/lib/telemetria'

describe('telemetria desligada por padrão', () => {
  it('não ativa sem configuração pública completa', () => {
    expect(configuracaoTelemetria({}).ativa).toBe(false)
    expect(configuracaoTelemetria({ VITE_TELEMETRIA_ATIVA: 'true' }).ativa).toBe(false)
    expect(configuracaoTelemetria({
      VITE_TELEMETRIA_ATIVA: 'true',
      VITE_TELEMETRIA_ENDPOINT: 'http://example.com/eventos',
    }).ativa).toBe(false)
    expect(configuracaoTelemetria({
      VITE_TELEMETRIA_ATIVA: '1',
      VITE_TELEMETRIA_ENDPOINT: 'https://example.com/eventos',
    }).ativa).toBe(false)
  })

  it('ativa somente com flag e endpoint https', () => {
    const config = configuracaoTelemetria({
      VITE_TELEMETRIA_ATIVA: 'true',
      VITE_TELEMETRIA_ENDPOINT: 'https://example.com/eventos',
    })
    expect(config.ativa).toBe(true)
  })

  it('recusa endpoint com credencial embutida e remove query/fragmento', () => {
    expect(configuracaoTelemetria({
      VITE_TELEMETRIA_ATIVA: 'true',
      VITE_TELEMETRIA_ENDPOINT: 'https://usuario:senha@example.com/eventos',
    }).ativa).toBe(false)
    const config = configuracaoTelemetria({
      VITE_TELEMETRIA_ATIVA: 'true',
      VITE_TELEMETRIA_ENDPOINT: 'https://example.com/eventos?chave=publica#x',
    })
    expect(config.endpoint).toBe('https://example.com/eventos')
  })

  it('estado explica o motivo e expõe só o host do endpoint', () => {
    expect(estadoTelemetria({})).toEqual({
      ativa: false, motivo: 'flag_desligada', endpointHost: null,
    })
    expect(estadoTelemetria({ VITE_TELEMETRIA_ATIVA: 'true' }).motivo)
      .toBe('endpoint_ausente')
    expect(estadoTelemetria({
      VITE_TELEMETRIA_ATIVA: 'true',
      VITE_TELEMETRIA_ENDPOINT: 'http://example.com/eventos',
    }).motivo).toBe('endpoint_invalido')
    const ativo = estadoTelemetria({
      VITE_TELEMETRIA_ATIVA: 'true',
      VITE_TELEMETRIA_ENDPOINT: 'https://eventos.example.com/coletar?x=1',
    })
    expect(ativo).toEqual({ ativa: true, motivo: 'ativa', endpointHost: 'eventos.example.com' })
  })
})

describe('redação de dados sensíveis', () => {
  it('remove e-mail, telefone, token e query string', () => {
    const texto = sanitizarTexto(
      'falha para pessoa@example.com tel 11987654321 token abcdefghijklmnopqrstuvwxyz0123456789 em https://example.com/x?token=segredo',
    )
    expect(texto).not.toContain('pessoa@example.com')
    expect(texto).not.toContain('11987654321')
    expect(texto).not.toContain('abcdefghijklmnopqrstuvwxyz0123456789')
    expect(texto).not.toContain('segredo')
  })

  it('remove documento, placa, telefone formatado, Bearer, JWT e chave=valor', () => {
    const texto = sanitizarTexto(
      'cpf 123.456.789-09 cnpj 12.345.678/0001-90 placa ABC1D23 tel (11) 98765-4321 '
      + 'Authorization: Bearer abc.def.ghi senha=nao-pode-vazar '
      + 'jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.assinatura',
    )
    for (const proibido of [
      '123.456.789-09', '12.345.678/0001-90', 'ABC1D23', '98765-4321',
      'abc.def.ghi', 'nao-pode-vazar', 'eyJhbGciOiJIUzI1NiJ9',
    ]) {
      expect(texto).not.toContain(proibido)
    }
  })

  it('mantém somente propriedades permitidas', () => {
    const seguras = propriedadesSeguras({
      plano: 'completo',
      origem: 'contratacao',
      // @ts-expect-error chave fora da lista permitida deve ser descartada
      email: 'pessoa@example.com',
    })
    expect(seguras).toEqual({ plano: 'completo', origem: 'contratacao' })
  })
})

describe('rota saneada', () => {
  it('não vaza token do orçamento, id de OS/cliente nem query string', () => {
    expect(sanitizarRota('/orcamento/token-publico-muito-longo-123?origem=whats'))
      .toBe('/orcamento/[id]')
    expect(sanitizarRota('/os/6b15f1490026afaa0c2c')).toBe('/os/[id]')
    expect(sanitizarRota('/clientes/123456')).toBe('/clientes/[id]')
    expect(sanitizarRota('/contratar?plano=completo#topo')).toBe('/contratar')
    expect(sanitizarRota('/')).toBe('/')
    expect(sanitizarRota('')).toBe('/')
  })
})

describe('payload do evento', () => {
  it('monta payload fechado e válido para cada evento do catálogo', () => {
    for (const item of CATALOGO_EVENTOS_TELEMETRIA) {
      const payload = montarPayloadEvento(
        item.evento, { plano: 'completo' }, '/contratar', '2026-01-01T12:00:00.000Z',
      )
      expect(payload).not.toBeNull()
      expect(validarPayloadTelemetria(payload)).toEqual({ valido: true, erros: [] })
    }
  })

  it('recusa evento fora do catálogo e data inválida', () => {
    // @ts-expect-error evento fora do catálogo deve ser recusado em runtime
    expect(montarPayloadEvento('pagina_vista', {}, '/')).toBeNull()
    expect(montarPayloadEvento('checkout_visualizado', {}, '/', 'não é data')).toBeNull()
  })

  it('erro_frontend leva mensagem saneada limitada, sem dados pessoais', () => {
    const payload = montarPayloadEvento(
      'erro_frontend',
      { etapa: 'window_error', status: `falha de pessoa@example.com ${'x'.repeat(300)}` },
      '/orcamento/token-publico-muito-longo-123',
      '2026-01-01T12:00:00.000Z',
    )
    expect(payload?.rota).toBe('/orcamento/[id]')
    expect(payload?.propriedades.status).not.toContain('pessoa@example.com')
    expect(payload?.propriedades.status.length).toBeLessThanOrEqual(200)
    expect(validarPayloadTelemetria(payload).valido).toBe(true)
  })

  it('validação rejeita payload adulterado', () => {
    const base = montarPayloadEvento(
      'checkout_visualizado', { plano: 'completo' }, '/contratar', '2026-01-01T12:00:00.000Z',
    )
    expect(validarPayloadTelemetria({ ...base, email: 'pessoa@example.com' }).valido).toBe(false)
    expect(validarPayloadTelemetria({
      ...base, propriedades: { plano: 'completo', email: 'pessoa@example.com' },
    }).valido).toBe(false)
    expect(validarPayloadTelemetria({
      ...base, propriedades: { status: 'pessoa@example.com' },
    }).valido).toBe(false)
    expect(validarPayloadTelemetria({ ...base, rota: '/orcamento/token-publico-muito-longo-123' }).valido)
      .toBe(false)
    expect(validarPayloadTelemetria({ ...base, rota: '/contratar?plano=completo' }).valido)
      .toBe(false)
    expect(validarPayloadTelemetria({ ...base, evento: 'outro' }).valido).toBe(false)
    expect(validarPayloadTelemetria(null).valido).toBe(false)
  })
})
