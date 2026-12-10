import type { StatusOS } from './status'

/**
 * Pátio/Kanban simples: colunas são os status já existentes da OS.
 * Entregue/cancelado ficam fora do pátio (veículo já saiu / atendimento encerrado).
 * Nenhuma transição nova é criada aqui: mover um cartão usa o mesmo
 * endpoint de status já validado no servidor.
 */
export const COLUNAS_PATIO: StatusOS[] = [
  'orcamento',
  'aguardando_aprovacao',
  'aprovado',
  'em_andamento',
  'pronto',
]

export function proximoStatusPatio(status: StatusOS): StatusOS | null {
  const indice = COLUNAS_PATIO.indexOf(status)
  if (indice < 0 || indice >= COLUNAS_PATIO.length - 1) return null
  return COLUNAS_PATIO[indice + 1]
}

export function statusAnteriorPatio(status: StatusOS): StatusOS | null {
  const indice = COLUNAS_PATIO.indexOf(status)
  if (indice <= 0) return null
  return COLUNAS_PATIO[indice - 1]
}

/**
 * Quem pode mover pelo pátio, espelhando as regras já aplicadas no servidor:
 * - dono: avança/volta uma etapa entre as colunas do pátio (a entrega, com
 *   seus efeitos financeiros, continua sendo confirmada na tela da OS);
 * - funcionário: só inicia um atendimento aprovado e só marca como pronto
 *   um atendimento em andamento (o servidor recusa qualquer outra transição).
 */
export function podeMoverNoPatio(funcionario: boolean, de: StatusOS, para: StatusOS): boolean {
  if (!COLUNAS_PATIO.includes(de) || !COLUNAS_PATIO.includes(para) || de === para) return false
  if (funcionario) {
    return (de === 'aprovado' && para === 'em_andamento')
      || (de === 'em_andamento' && para === 'pronto')
  }
  return proximoStatusPatio(de) === para || statusAnteriorPatio(de) === para
}

export function agruparPorColuna<T extends { status: StatusOS }>(lista: T[]): Record<StatusOS, T[]> {
  const grupos = Object.fromEntries(COLUNAS_PATIO.map((s) => [s, [] as T[]])) as Record<StatusOS, T[]>
  for (const item of lista) {
    if (COLUNAS_PATIO.includes(item.status)) grupos[item.status].push(item)
  }
  return grupos
}
