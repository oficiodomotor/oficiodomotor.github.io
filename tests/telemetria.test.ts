import { describe, expect, it } from 'vitest'
import {
  configuracaoTelemetria,
  propriedadesSeguras,
  sanitizarTexto,
} from '../src/lib/telemetria'

describe('telemetria desligada por padrão', () => {
  it('não ativa sem configuração pública completa', () => {
    expect(configuracaoTelemetria({}).ativa).toBe(false)
    expect(configuracaoTelemetria({ VITE_TELEMETRIA_ATIVA: 'true' }).ativa).toBe(false)
    expect(configuracaoTelemetria({
      VITE_TELEMETRIA_ATIVA: 'true',
      VITE_TELEMETRIA_ENDPOINT: 'http://example.com/eventos',
    }).ativa).toBe(false)
  })

  it('ativa somente com flag e endpoint https', () => {
    const config = configuracaoTelemetria({
      VITE_TELEMETRIA_ATIVA: 'true',
      VITE_TELEMETRIA_ENDPOINT: 'https://example.com/eventos',
    })
    expect(config.ativa).toBe(true)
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
