import { describe, expect, it } from 'vitest'
import {
  agruparPorColuna,
  COLUNAS_PATIO,
  podeMoverNoPatio,
  proximoStatusPatio,
  statusAnteriorPatio,
} from '../src/lib/patio'
import {
  ehChecklistEntrada,
  itensDoVeiculo,
  lerChecklistEntrada,
  LIMITE_TEXTO_CHECKLIST,
  montarTextoChecklist,
  ultimoChecklistEntrada,
} from '../src/lib/checklistEntrada'

describe('pátio/Kanban', () => {
  it('colunas são os status abertos existentes, sem entregue/cancelado', () => {
    expect(COLUNAS_PATIO).toEqual(['orcamento', 'aguardando_aprovacao', 'aprovado', 'em_andamento', 'pronto'])
  })

  it('avançar/voltar anda uma etapa e para nas pontas', () => {
    expect(proximoStatusPatio('orcamento')).toBe('aguardando_aprovacao')
    expect(proximoStatusPatio('pronto')).toBeNull()
    expect(proximoStatusPatio('entregue')).toBeNull()
    expect(statusAnteriorPatio('em_andamento')).toBe('aprovado')
    expect(statusAnteriorPatio('orcamento')).toBeNull()
  })

  it('dono move uma etapa; entrega não é feita pelo pátio', () => {
    expect(podeMoverNoPatio(false, 'aprovado', 'em_andamento')).toBe(true)
    expect(podeMoverNoPatio(false, 'em_andamento', 'aprovado')).toBe(true)
    expect(podeMoverNoPatio(false, 'pronto', 'entregue')).toBe(false)
    expect(podeMoverNoPatio(false, 'orcamento', 'aprovado')).toBe(false)
    expect(podeMoverNoPatio(false, 'aprovado', 'aprovado')).toBe(false)
  })

  it('funcionário só inicia aprovado e marca pronto, como o servidor exige', () => {
    expect(podeMoverNoPatio(true, 'aprovado', 'em_andamento')).toBe(true)
    expect(podeMoverNoPatio(true, 'em_andamento', 'pronto')).toBe(true)
    expect(podeMoverNoPatio(true, 'em_andamento', 'aprovado')).toBe(false)
    expect(podeMoverNoPatio(true, 'orcamento', 'aguardando_aprovacao')).toBe(false)
    expect(podeMoverNoPatio(true, 'pronto', 'em_andamento')).toBe(false)
  })

  it('agrupa por coluna e ignora encerradas', () => {
    const grupos = agruparPorColuna([
      { id: '1', status: 'aprovado' as const },
      { id: '2', status: 'aprovado' as const },
      { id: '3', status: 'entregue' as const },
      { id: '4', status: 'cancelado' as const },
      { id: '5', status: 'pronto' as const },
    ])
    expect(grupos.aprovado.map((o) => o.id)).toEqual(['1', '2'])
    expect(grupos.pronto.map((o) => o.id)).toEqual(['5'])
    expect(grupos.orcamento).toEqual([])
  })
})

describe('checklist de entrada', () => {
  it('itens respeitam moto/carro', () => {
    const moto = itensDoVeiculo('moto').map((i) => i.id)
    const carro = itensDoVeiculo('carro').map((i) => i.id)
    expect(moto).toContain('banco')
    expect(moto).not.toContain('interior')
    expect(carro).toContain('interior')
    expect(carro).not.toContain('banco')
  })

  it('monta texto datado com estados, combustível, fotos e avarias', () => {
    const texto = montarTextoChecklist({
      respostas: { pneus_rodas: 'ok', carenagem_lataria: 'atencao' },
      combustivel: '1/2',
      observacoes: 'Risco no tanque (fictício).',
      fotosNaOS: 3,
      registradoEm: '10/12/2026 14:30',
    }, 'moto')
    expect(texto).toContain('CHECKLIST DE ENTRADA — 10/12/2026 14:30')
    expect(texto).toContain('• Pneus e rodas: OK')
    expect(texto).toContain('• Carenagem/lataria e pintura (riscos e amassados): Atenção')
    expect(texto).toContain('• Freios (funcionamento aparente): Não verificado')
    expect(texto).toContain('• Combustível: 1/2')
    expect(texto).toContain('• Fotos na OS neste registro: 3')
    expect(texto).toContain('Observações: Risco no tanque (fictício).')
    expect(texto.length).toBeLessThanOrEqual(LIMITE_TEXTO_CHECKLIST)
  })

  it('sem fotos visíveis, não inventa quantidade', () => {
    const texto = montarTextoChecklist({
      respostas: {}, combustivel: '', observacoes: '', fotosNaOS: null, registradoEm: '10/12/2026 09:00',
    }, 'carro')
    expect(texto).not.toContain('Fotos na OS')
    expect(texto).toContain('• Combustível: Não verificado')
  })

  it('lê de volta e encontra o último registro entre observações comuns', () => {
    const primeiro = montarTextoChecklist({
      respostas: { pneus_rodas: 'atencao' }, combustivel: 'Reserva', observacoes: '', fotosNaOS: 0, registradoEm: '09/12/2026 08:00',
    }, 'moto')
    const segundo = montarTextoChecklist({
      respostas: { pneus_rodas: 'ok' }, combustivel: 'Cheio', observacoes: 'Sem avarias.', fotosNaOS: 2, registradoEm: '10/12/2026 14:30',
    }, 'moto')
    expect(ehChecklistEntrada('observação comum')).toBe(false)
    expect(lerChecklistEntrada('observação comum')).toBeNull()
    const ultimo = ultimoChecklistEntrada([{ texto: primeiro }, { texto: 'nota qualquer' }, { texto: segundo }])
    expect(ultimo?.registradoEm).toBe('10/12/2026 14:30')
    expect(ultimo?.itens).toContainEqual({ rotulo: 'Pneus e rodas', estado: 'OK' })
    expect(ultimo?.observacoes).toBe('Sem avarias.')
    expect(ultimoChecklistEntrada([{ texto: 'só nota' }])).toBeNull()
  })
})
