import { describe, expect, it } from 'vitest'
import {
  formatarPlaca,
  formatarTelefone,
  lerNumero,
  mensagemErro,
  lerNumeroEstrito,
  normalizarPlaca,
  validarAnoFabricacao,
  validarKmEntrada,
  validarPlaca,
  variantesBuscaPlaca,
} from '../src/lib/formatos'
import { linkWhatsApp, msgLembrete, msgOrcamento, msgPronta } from '../src/lib/whatsapp'
import { ROTULO, STATUS } from '../src/lib/status'
import { dataBR, somarDias, TIPOS, validarKmPrevisto } from '../src/lib/lembretes'
import { aplicavelAoVeiculo, rotuloAplicacao, tipoInicial, tiposPermitidos } from '../src/lib/veiculos'

describe('mensagens de erro do banco', () => {
  it('distingue conflito de código de peça, placa e outros registros', () => {
    expect(mensagemErro({ code: '23505', message: 'duplicate key codigo' })).toBe('Já existe uma peça com esse código.')
    expect(mensagemErro({ code: '23505', message: 'duplicate key placa' })).toBe('Já existe um veículo com essa placa.')
    expect(mensagemErro({ code: '23505', message: 'duplicate key nome' })).toBe('Este registro já existe. Confira os dados e tente novamente.')
    expect(mensagemErro({ code: '23503', message: 'foreign key' })).toBe('Não foi possível concluir porque este cadastro está ligado a outro registro.')
  })
})

describe('cadastro de motos e clientes', () => {
  it('normaliza e formata placas antigas e padrão Mercosul', () => {
    expect(normalizarPlaca('abc-1d23')).toBe('ABC1D23')
    expect(formatarPlaca('abc1d23')).toBe('ABC1D23')
    expect(formatarPlaca('ABC1234')).toBe('ABC-1234')
    expect(validarPlaca('ABC-1234')).toBe(true)
    expect(validarPlaca('ABC1D23')).toBe(true)
    expect(validarPlaca('AB12345')).toBe(false)
    expect(validarPlaca('ABC12D34')).toBe(false)
  })

  it('formata telefones brasileiros com DDD', () => {
    expect(formatarTelefone('79999998888')).toBe('(79) 99999-8888')
    expect(formatarTelefone('7933334444')).toBe('(79) 3333-4444')
  })

  it('converte valores digitados no padrão brasileiro', () => {
    expect(lerNumero('1.250,75')).toBe(1250.75)
    expect(lerNumero('49.90')).toBe(49.9)
    expect(lerNumero('1.250')).toBe(1250)
    expect(lerNumero('1234.56')).toBe(1234.56)
    expect(lerNumero('inválido')).toBe(0)
    expect(lerNumeroEstrito('49,90')).toBe(49.9)
    expect(lerNumeroEstrito('')).toBeNull()
    expect(lerNumeroEstrito('inválido')).toBeNull()
  })

  it('valida anos de fabricação antes de cadastrar motos', () => {
    expect(validarAnoFabricacao(null, 2026)).toBeNull()
    expect(validarAnoFabricacao(2026, 2026)).toBeNull()
    expect(validarAnoFabricacao(2027, 2026)).toBeNull()
    expect(validarAnoFabricacao(1884, 2026)).toContain('ano de fabricação')
    expect(validarAnoFabricacao(2028, 2026)).toContain('ano de fabricação')
    expect(validarAnoFabricacao(2020.5, 2026)).toContain('ano de fabricação')
    expect(validarAnoFabricacao(Number.NaN, 2026)).toContain('ano de fabricação')
  })

  it('valida quilometragem antes de criar cliente ou moto', () => {
    expect(validarKmEntrada(null, 12000)).toBeNull()
    expect(validarKmEntrada(12000, 12000)).toBeNull()
    expect(validarKmEntrada(12500, 12000)).toBeNull()
    expect(validarKmEntrada(11999, 12000)).toContain('menor que a última registrada')
    expect(validarKmEntrada(-1, null)).toBe('Informe uma quilometragem válida.')
    expect(validarKmEntrada(1.5, null)).toBe('Informe uma quilometragem válida.')
    expect(validarKmEntrada(Number.NaN, null)).toBe('Informe uma quilometragem válida.')
  })
})

describe('orçamento e comunicação por WhatsApp', () => {
  const moto = { cliente: 'Carlos Luan', marca: 'Honda', modelo: 'CG 160', placa: 'ABC1D23' }

  it('gera link de WhatsApp apenas para telefone válido', () => {
    expect(linkWhatsApp('79999998888', 'Olá')).toContain('https://wa.me/5579999998888?text=')
    expect(linkWhatsApp('12345', 'Olá')).toBeNull()
  })

  it('personaliza o orçamento com primeiro nome, moto, placa e link', () => {
    const texto = msgOrcamento(moto, 'https://exemplo.com/orcamento/abc')
    expect(texto).toContain('Olá, Carlos!')
    expect(texto).toContain('Honda CG 160')
    expect(texto).toContain('ABC1D23')
    expect(texto).toContain('https://exemplo.com/orcamento/abc')
  })

  it('monta mensagens naturais para oficinas que atendem carros', () => {
    const carro = { cliente: 'Ana Paula', marca: 'Fiat', modelo: 'Argo', placa: 'DEF4G56', tipoVeiculo: 'carro' as const }
    expect(msgOrcamento(carro, 'https://exemplo.com/orcamento/carro')).toContain('do seu Fiat Argo')
    expect(msgPronta(carro, 220).toLowerCase()).toContain('seu fiat argo')
    expect(msgLembrete(carro, 'revisão').toLowerCase()).toContain('do seu fiat argo')
  })

  it('monta mensagens de entrega e lembrete com modelos personalizados', () => {
    expect(msgPronta(moto, 150).toLowerCase()).toContain('sua honda cg 160')
    expect(msgPronta(moto, 150, 'Oi {cliente}: total {total}')).toContain('Oi Carlos: total')
    expect(msgLembrete(moto, 'troca de óleo', 'Olá {cliente}, {tipo}')).toBe('Olá Carlos, troca de óleo')
  })

  it('inclui o nome mesmo quando o modelo personalizado não usa a variável {cliente}', () => {
    expect(msgOrcamento(moto, 'https://exemplo.com/os/1', 'Seu orçamento está pronto: {link}'))
      .toContain('Olá, Carlos!\n\nSeu orçamento está pronto:')
    expect(msgPronta(moto, 150, 'Bom dia! Seu veículo está pronto.'))
      .toBe('Bom dia, Carlos! Seu veículo está pronto.')
    expect(msgLembrete(moto, 'troca de óleo', 'A manutenção está próxima.'))
      .toBe('Olá, Carlos!\n\nA manutenção está próxima.')
  })

  it('trata identificadores de QA sem reduzir para o termo genérico Cliente', () => {
    const qa = { ...moto, cliente: 'Cliente teste 2' }
    expect(msgPronta(qa, 150)).toContain('Olá, Cliente teste 2!')
  })

  it('permite usar o nome completo e evita uma saudação quebrada quando não há nome', () => {
    expect(msgPronta(moto, 150, 'Olá, {nomeCompleto}! Total: {total}'))
      .toContain('Olá, Carlos Luan!')
    const semNome = { ...moto, cliente: '' }
    expect(msgOrcamento(semNome, 'https://exemplo.com/os/sem-nome'))
      .toMatch(/^Olá!/)
    expect(msgPronta(semNome, 150)).not.toContain('Olá, !')
  })

  it('cita o serviço específico no lembrete padrão', () => {
    expect(msgLembrete(moto, 'troca de óleo'))
      .toContain('programar a troca de óleo da sua Honda CG 160')
    expect(msgLembrete(moto, 'revisão'))
      .toContain('programar a revisão da sua Honda CG 160')
  })
})

describe('busca de veículos por placa', () => {
  it('considera a placa normalizada e também a grafia antiga com hífen', () => {
    expect(variantesBuscaPlaca('NVL7181')).toEqual(['NVL7181', 'NVL-7181'])
    expect(variantesBuscaPlaca('ABC1D23')).toEqual(['ABC1D23'])
  })
})

describe('configuração da oficina por tipo de veículo', () => {
  it('filtra novos atendimentos conforme o tipo habilitado', () => {
    expect(tiposPermitidos('moto')).toEqual(['moto'])
    expect(tiposPermitidos('carro')).toEqual(['carro'])
    expect(tiposPermitidos('ambos')).toEqual(['moto', 'carro'])
  })

  it('define uma escolha inicial segura para cada modo da oficina', () => {
    expect(tipoInicial('moto')).toBe('moto')
    expect(tipoInicial('carro')).toBe('carro')
    expect(tipoInicial('ambos')).toBe('')
  })
})

describe('catálogo por tipo de veículo', () => {
  it('separa itens de motos e carros e mantém itens universais', () => {
    expect(aplicavelAoVeiculo('moto', 'moto')).toBe(true)
    expect(aplicavelAoVeiculo('moto', 'carro')).toBe(false)
    expect(aplicavelAoVeiculo('carro', 'carro')).toBe(true)
    expect(aplicavelAoVeiculo('carro', 'moto')).toBe(false)
    expect(aplicavelAoVeiculo('ambos', 'moto')).toBe(true)
    expect(aplicavelAoVeiculo('ambos', 'carro')).toBe(true)
    expect(rotuloAplicacao('moto')).toBe('Só motos')
    expect(rotuloAplicacao('carro')).toBe('Só carros')
    expect(rotuloAplicacao('ambos')).toBe('Motos e carros')
  })
})

describe('fluxo de OS e lembretes', () => {
  it('mantém todos os estados da ordem de serviço com rótulos', () => {
    expect(STATUS).toHaveLength(7)
    for (const status of STATUS) expect(ROTULO[status]).toBeTruthy()
  })

  it('valida quilometragem prevista sem truncar valores inválidos', () => {
    expect(validarKmPrevisto('')).toBeNull()
    expect(validarKmPrevisto('1500')).toBe(1500)
    expect(validarKmPrevisto('1.500')).toBe(1500)
    expect(validarKmPrevisto('1,5')).toBeNull()
    expect(validarKmPrevisto('-10')).toBeNull()
    expect(validarKmPrevisto('inválido')).toBeNull()
  })

  it('mantém tipos de lembrete e calcula datas sem perder o dia', () => {
    expect(TIPOS).toEqual(['oleo', 'revisao', 'pneu', 'outro'])
    expect(somarDias('2026-01-31', 1)).toBe('2026-02-01')
    expect(somarDias('2024-02-28', 1)).toBe('2024-02-29')
    expect(dataBR('2026-11-24')).toBe('24/11/2026')
  })
})
