export type TipoAtendimento = 'moto' | 'carro' | 'ambos'
export type TipoVeiculo = 'moto' | 'carro'

export const TIPOS_ATENDIMENTO: {
  valor: TipoAtendimento
  titulo: string
  descricao: string
  icone: string
}[] = [
  { valor: 'moto', titulo: 'Motos', descricao: 'Atendo motocicletas.', icone: '🏍️' },
  { valor: 'carro', titulo: 'Carros', descricao: 'Atendo automóveis.', icone: '🚗' },
  { valor: 'ambos', titulo: 'Motos e carros', descricao: 'Atendo os dois tipos.', icone: '🚗 🏍️' },
]

export function tiposPermitidos(tipo: TipoAtendimento): TipoVeiculo[] {
  if (tipo === 'ambos') return ['moto', 'carro']
  return [tipo]
}

export function tipoInicial(tipo: TipoAtendimento): TipoVeiculo | '' {
  return tipo === 'ambos' ? '' : tipo
}

export function nomeVeiculo(tipo: TipoVeiculo | null | undefined): string {
  return tipo === 'carro' ? 'carro' : 'moto'
}

export function nomeVeiculoPlural(tipo: TipoAtendimento): string {
  if (tipo === 'moto') return 'motos'
  if (tipo === 'carro') return 'carros'
  return 'veículos'
}

export function aplicavelAoVeiculo(aplicacao: TipoAtendimento, veiculo: TipoVeiculo): boolean {
  return aplicacao === 'ambos' || aplicacao === veiculo
}

export function rotuloAplicacao(tipo: TipoAtendimento): string {
  if (tipo === 'moto') return 'Só motos'
  if (tipo === 'carro') return 'Só carros'
  return 'Motos e carros'
}

export function nomeVeiculoSingular(tipo: TipoAtendimento): string {
  if (tipo === 'moto') return 'moto'
  if (tipo === 'carro') return 'carro'
  return 'veículo'
}
