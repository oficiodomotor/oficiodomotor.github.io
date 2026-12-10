/**
 * Checklist de entrada do veículo, sem schema novo.
 *
 * O registro é gravado como uma observação da OS (coleção os_observacoes,
 * campo texto, endpoint já existente e isolado por oficina), com um cabeçalho
 * reconhecível. Cada salvamento acrescenta um registro novo — nada é editado
 * ou apagado —, o que preserva o histórico de como o veículo entrou.
 * As fotos continuam no fluxo existente de fotos da OS (os_fotos/Google Drive);
 * o checklist apenas anota quantas fotos havia no momento do registro.
 */

export type EstadoItemChecklist = 'ok' | 'atencao' | 'nao_verificado'

export type ItemChecklist = {
  id: string
  rotulo: string
  /** Veículos aos quais o item se aplica; ausente = moto e carro. */
  veiculos?: ('moto' | 'carro')[]
}

export const ITENS_CHECKLIST: ItemChecklist[] = [
  { id: 'pneus_rodas', rotulo: 'Pneus e rodas' },
  { id: 'freios', rotulo: 'Freios (funcionamento aparente)' },
  { id: 'luzes', rotulo: 'Luzes e sinalização' },
  { id: 'vazamentos', rotulo: 'Vazamentos visíveis' },
  { id: 'carenagem_lataria', rotulo: 'Carenagem/lataria e pintura (riscos e amassados)' },
  { id: 'banco', rotulo: 'Banco', veiculos: ['moto'] },
  { id: 'interior', rotulo: 'Interior e estofado', veiculos: ['carro'] },
  { id: 'painel', rotulo: 'Painel e instrumentos' },
  { id: 'retrovisores', rotulo: 'Retrovisores' },
  { id: 'chave_documentos', rotulo: 'Chave entregue' },
]

export const NIVEIS_COMBUSTIVEL = [
  'Não verificado',
  'Reserva',
  '1/4',
  '1/2',
  '3/4',
  'Cheio',
] as const

export const ROTULO_ESTADO: Record<EstadoItemChecklist, string> = {
  ok: 'OK',
  atencao: 'Atenção',
  nao_verificado: 'Não verificado',
}

export const CABECALHO_CHECKLIST = 'CHECKLIST DE ENTRADA'

/** Limite do campo texto das observações no servidor. */
export const LIMITE_TEXTO_CHECKLIST = 2000

export function itensDoVeiculo(tipo: 'moto' | 'carro' | null | undefined): ItemChecklist[] {
  return ITENS_CHECKLIST.filter((item) => !item.veiculos || !tipo || item.veiculos.includes(tipo))
}

export type RegistroChecklist = {
  respostas: Record<string, EstadoItemChecklist>
  combustivel: string
  observacoes: string
  fotosNaOS: number | null
  /** Data/hora legível do registro, ex.: "10/12/2026 14:30". */
  registradoEm: string
}

export function montarTextoChecklist(registro: RegistroChecklist, tipo?: 'moto' | 'carro' | null): string {
  const linhas = [`${CABECALHO_CHECKLIST} — ${registro.registradoEm}`]
  for (const item of itensDoVeiculo(tipo)) {
    const estado = registro.respostas[item.id] ?? 'nao_verificado'
    linhas.push(`• ${item.rotulo}: ${ROTULO_ESTADO[estado]}`)
  }
  linhas.push(`• Combustível: ${registro.combustivel || 'Não verificado'}`)
  if (registro.fotosNaOS !== null) {
    linhas.push(`• Fotos na OS neste registro: ${registro.fotosNaOS}`)
  }
  const observacoes = registro.observacoes.trim()
  if (observacoes) linhas.push(`Observações: ${observacoes}`)
  return linhas.join('\n').slice(0, LIMITE_TEXTO_CHECKLIST)
}

export function ehChecklistEntrada(texto: string): boolean {
  return texto.trimStart().startsWith(CABECALHO_CHECKLIST)
}

export type ChecklistLido = {
  registradoEm: string
  itens: { rotulo: string; estado: string }[]
  observacoes: string
}

/** Lê de volta um checklist gravado como observação (para exibir o último registro). */
export function lerChecklistEntrada(texto: string): ChecklistLido | null {
  if (!ehChecklistEntrada(texto)) return null
  const linhas = texto.split('\n')
  const registradoEm = linhas[0].replace(CABECALHO_CHECKLIST, '').replace(/^\s*—\s*/, '').trim()
  const itens: ChecklistLido['itens'] = []
  let observacoes = ''
  for (const linha of linhas.slice(1)) {
    const item = linha.match(/^•\s*(.+):\s*(.+)$/)
    if (item) itens.push({ rotulo: item[1].trim(), estado: item[2].trim() })
    else if (linha.startsWith('Observações:')) observacoes = linha.slice('Observações:'.length).trim()
    else if (observacoes) observacoes += '\n' + linha
  }
  return { registradoEm, itens, observacoes }
}

/** Último checklist entre as observações da OS (ordem cronológica crescente). */
export function ultimoChecklistEntrada(observacoes: { texto: string }[]): ChecklistLido | null {
  for (let i = observacoes.length - 1; i >= 0; i--) {
    const lido = lerChecklistEntrada(observacoes[i].texto)
    if (lido) return lido
  }
  return null
}
