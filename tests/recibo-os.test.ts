import { describe, expect, it } from 'vitest'
import {
  escaparHtml,
  gerarHtmlRecibo,
  logoSegura,
  tituloRecibo,
  totaisRecibo,
  type DadosReciboOS,
} from '../src/lib/reciboOS'

const base: DadosReciboOS = {
  oficina: {
    nome: 'Oficina Exemplo',
    telefone: '79999998888',
    endereco: 'Rua das Motos, 10',
    logoUrl: 'https://exemplo.test/logo.png',
  },
  numero: 42,
  status: 'entregue',
  criadoEm: '2026-12-01T12:00:00.000Z',
  cliente: { nome: 'Cliente Exemplo', telefone: '79988887777' },
  veiculo: { placa: 'ABC1D23', marca: 'Marca', modelo: 'Modelo', tipoVeiculo: 'moto' },
  kmEntrada: 12345,
  defeitoRelatado: 'Barulho na corrente',
  responsavel: 'Mecânico Exemplo',
  itens: [
    { tipo: 'servico', descricao: 'Troca de óleo', quantidade: 1, valorUnitario: 80 },
    { tipo: 'peca', descricao: 'Óleo 10W-40', quantidade: 2, valorUnitario: 45.5 },
  ],
  valorTotal: 171,
  emitidoEm: new Date('2026-12-10T12:00:00.000Z'),
}

describe('recibo/OS imprimível', () => {
  it('calcula subtotais por tipo e usa o total do servidor', () => {
    expect(totaisRecibo(base)).toEqual({
      subtotalServicos: 80,
      subtotalPecas: 91,
      totalItens: 171,
      total: 171,
    })
    expect(totaisRecibo({ ...base, valorTotal: null }).total).toBe(171)
  })

  it('entregue vira recibo; demais status, ordem de serviço', () => {
    expect(tituloRecibo('entregue')).toBe('Recibo')
    expect(tituloRecibo('orcamento')).toBe('Ordem de serviço')
    expect(tituloRecibo('em_andamento')).toBe('Ordem de serviço')
  })

  it('monta o documento com oficina, cliente, veículo, itens e total', () => {
    const html = gerarHtmlRecibo(base)
    expect(html).toContain('Oficina Exemplo')
    expect(html).toContain('Recibo #42')
    expect(html).toContain('Cliente Exemplo')
    expect(html).toContain('ABC1D23')
    expect(html).toContain('Troca de óleo')
    expect(html).toContain('Óleo 10W-40')
    expect(html).toContain('171,00')
    expect(html).toContain('Não é nota fiscal')
    expect(html).toContain('@page')
  })

  it('escapa HTML vindo dos cadastros (sem injeção no documento)', () => {
    const html = gerarHtmlRecibo({
      ...base,
      oficina: { nome: '<script>alert(1)</script>' },
      cliente: { nome: '"><img src=x onerror=alert(1)>' },
      itens: [{ tipo: 'servico', descricao: '<b>negrito</b>', quantidade: 1, valorUnitario: 10 }],
      valorTotal: 10,
    })
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).not.toContain('onerror=alert(1)>')
    expect(html).toContain('&lt;script&gt;')
    expect(escaparHtml(`a&<>"'`)).toBe('a&amp;&lt;&gt;&quot;&#39;')
  })

  it('omite campos ausentes e aceita OS sem itens', () => {
    const html = gerarHtmlRecibo({
      oficina: { nome: 'Oficina Exemplo' },
      numero: 7,
      status: 'orcamento',
      criadoEm: '2026-12-01T12:00:00.000Z',
      cliente: { nome: 'Cliente Exemplo' },
      itens: [],
      emitidoEm: new Date('2026-12-10T12:00:00.000Z'),
    })
    expect(html).toContain('Ordem de serviço #7')
    expect(html).toContain('Nenhum item registrado.')
    expect(html).not.toContain('Problema relatado')
    expect(html).not.toContain('<img')
    expect(html).toContain('0,00')
  })

  it('só aceita logo http(s) ou data:image', () => {
    expect(logoSegura('https://exemplo.test/logo.png')).toBe('https://exemplo.test/logo.png')
    expect(logoSegura('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA')
    expect(logoSegura('javascript:alert(1)')).toBeNull()
    expect(logoSegura('')).toBeNull()
    expect(logoSegura(null)).toBeNull()
  })
})
