import { describe, expect, it } from 'vitest'
import { calcularAssinatura, temAcessoCompleto } from '../src/lib/assinatura'

describe('estado de acesso por vencimento da assinatura', () => {
  it('preserva acesso legado ativo sem vencimento cadastrado', () => {
    const estado = calcularAssinatura('ativo', null, null, false, '2026-11-25')
    expect(estado.ativa).toBe(true)
    expect(estado.vencimentoPendente).toBe(true)
  })

  it('mantém acesso completo até o dia do vencimento', () => {
    const estado = calcularAssinatura('ativo', null, '2026-11-25', false, '2026-11-25')
    expect(estado.ativa).toBe(true)
    expect(estado.emTolerancia).toBe(false)
  })

  it('permite os cinco dias corridos de tolerância', () => {
    const estado = calcularAssinatura('ativo', null, '2026-11-25', false, '2026-11-30')
    expect(estado.ativa).toBe(true)
    expect(estado.emTolerancia).toBe(true)
    expect(estado.diasRestantes).toBe(1)
  })

  it('bloqueia alterações no sexto dia após o vencimento', () => {
    const estado = calcularAssinatura('ativo', null, '2026-11-25', false, '2026-12-01')
    expect(estado.ativa).toBe(false)
    expect(estado.status).toBe('bloqueado')
  })

  it('não concede tolerância depois de cancelamento agendado', () => {
    const estado = calcularAssinatura('ativo', null, '2026-11-25', true, '2026-11-26')
    expect(estado.ativa).toBe(false)
  })

  it('preserva o trial até a data final inclusive', () => {
    const estado = calcularAssinatura('teste', '2026-11-25', null, false, '2026-11-25')
    expect(estado.status).toBe('teste')
    expect(estado.diasRestantes).toBe(1)
  })

  it('bloqueia status bloqueado', () => {
    expect(calcularAssinatura('bloqueado', null, null, false, '2026-11-25').ativa).toBe(false)
  })
})

describe('acesso completo no teste grátis', () => {
  it('libera oficina Básico durante o teste e preserva até o fim se pagar antes', () => {
    expect(temAcessoCompleto({ plano: 'basico', status_assinatura: 'teste', teste_ate: '2026-12-22' }, '2026-12-22')).toBe(true)
    expect(temAcessoCompleto({ plano: 'basico', status_assinatura: 'ativo', teste_ate: '2026-12-25' }, '2026-12-22')).toBe(true)
  })

  it('volta a respeitar o Básico depois do teste', () => {
    expect(temAcessoCompleto({ plano: 'basico', status_assinatura: 'teste', teste_ate: '2026-12-21' }, '2026-12-22')).toBe(false)
    expect(temAcessoCompleto({ plano: 'basico', status_assinatura: 'ativo', teste_ate: '2026-12-21' }, '2026-12-22')).toBe(false)
    expect(temAcessoCompleto({ plano: 'completo', status_assinatura: 'ativo', teste_ate: null }, '2026-12-22')).toBe(true)
  })
})
