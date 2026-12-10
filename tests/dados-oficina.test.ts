import { describe, expect, it } from 'vitest'
import {
  celulaCsvSegura,
  lerCsv,
  linhasParaCsv,
  onboardingConcluido,
  passosOnboarding,
} from '../src/lib/dadosOficina'

describe('exportação CSV', () => {
  it('usa ponto e vírgula, BOM e escapa aspas', () => {
    const csv = linhasParaCsv([{ nome: 'Maria "M"', telefone: '79999998888' }], ['nome', 'telefone'])
    expect(csv.startsWith('\uFEFFnome;telefone')).toBe(true)
    expect(csv).toContain('"Maria ""M""";79999998888')
  })

  it('neutraliza fórmula de planilha no início da célula', () => {
    expect(celulaCsvSegura('=1+1')).toBe("'=1+1")
    expect(celulaCsvSegura('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(celulaCsvSegura('normal')).toBe('normal')
    expect(celulaCsvSegura(null)).toBe('')
  })
})

describe('leitura de CSV para importação', () => {
  it('lê modelo com ponto e vírgula e normaliza cabeçalhos', () => {
    const { cabecalhos, linhas } = lerCsv('Nome Cliente;Telefone;Placa\nMaria;79999998888;ABC1D23\n')
    expect(cabecalhos).toEqual(['nome_cliente', 'telefone', 'placa'])
    expect(linhas).toEqual([{ nome_cliente: 'Maria', telefone: '79999998888', placa: 'ABC1D23' }])
  })

  it('lê vírgula, aspas com delimitador dentro e ignora linhas vazias', () => {
    const { linhas } = lerCsv('nome,observacoes\n"João, Jr","disse ""ok"""\n\n')
    expect(linhas).toEqual([{ nome: 'João, Jr', observacoes: 'disse "ok"' }])
  })

  it('arquivo vazio não gera linhas', () => {
    expect(lerCsv('').linhas).toEqual([])
    expect(lerCsv('nome;telefone\n').linhas).toEqual([])
  })
})

describe('checklist de onboarding', () => {
  const vazio = {
    dadosOficinaCompletos: false,
    temCliente: false,
    temVeiculo: false,
    temOrdemServico: false,
    enviouOrcamento: false,
  }

  it('oficina nova tem todos os passos pendentes com destino', () => {
    const passos = passosOnboarding(vazio)
    expect(passos).toHaveLength(5)
    expect(passos.every((p) => !p.concluido && p.destino.startsWith('/'))).toBe(true)
    expect(onboardingConcluido(vazio)).toBe(false)
  })

  it('conclui quando todos os estados existem', () => {
    const cheio = {
      dadosOficinaCompletos: true,
      temCliente: true,
      temVeiculo: true,
      temOrdemServico: true,
      enviouOrcamento: true,
    }
    expect(onboardingConcluido(cheio)).toBe(true)
  })
})
