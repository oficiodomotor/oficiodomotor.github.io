/**
 * Portabilidade de dados da própria oficina (exportação/importação CSV) e
 * checklist de onboarding. Funções puras, sem rede: a autorização, o
 * isolamento entre oficinas e o gate de plano são sempre do servidor
 * (Function oficiomotor-api, rotas /workshop/export e /workshop/import).
 */

export type ConjuntoExportavel =
  | 'clientes'
  | 'veiculos'
  | 'ordens_servico'
  | 'servicos'
  | 'pecas'
  | 'financeiro'

export const CONJUNTOS_EXPORTAVEIS: { id: ConjuntoExportavel; rotulo: string; completo?: boolean }[] = [
  { id: 'clientes', rotulo: 'Clientes' },
  { id: 'veiculos', rotulo: 'Veículos' },
  { id: 'ordens_servico', rotulo: 'Ordens de serviço' },
  { id: 'servicos', rotulo: 'Serviços do catálogo' },
  { id: 'pecas', rotulo: 'Peças e estoque', completo: true },
  { id: 'financeiro', rotulo: 'Financeiro', completo: true },
]

export type LinhaDados = Record<string, string | number | boolean | null | undefined>

/** Neutraliza fórmulas de planilha (=, +, -, @ no início) ao exportar CSV. */
export function celulaCsvSegura(valor: unknown): string {
  let texto = valor == null ? '' : String(valor)
  if (/^[=+\-@\t\r]/.test(texto)) texto = "'" + texto
  if (/[";\n\r]/.test(texto)) texto = '"' + texto.replace(/"/g, '""') + '"'
  return texto
}

/** CSV com ponto e vírgula (padrão de planilhas no Brasil) e BOM UTF-8. */
export function linhasParaCsv(linhas: LinhaDados[], colunas?: string[]): string {
  const cols = colunas ?? [...new Set(linhas.flatMap((l) => Object.keys(l)))]
  const cabecalho = cols.map(celulaCsvSegura).join(';')
  const corpo = linhas.map((l) => cols.map((c) => celulaCsvSegura(l[c])).join(';'))
  return '\uFEFF' + [cabecalho, ...corpo].join('\r\n') + '\r\n'
}

function detectarDelimitador(primeiraLinha: string): ';' | ',' | '\t' {
  const contagens: [';' | ',' | '\t', number][] = [
    [';', (primeiraLinha.match(/;/g) ?? []).length],
    [',', (primeiraLinha.match(/,/g) ?? []).length],
    ['\t', (primeiraLinha.match(/\t/g) ?? []).length],
  ]
  contagens.sort((a, b) => b[1] - a[1])
  return contagens[0][1] > 0 ? contagens[0][0] : ';'
}

/** Divide uma linha CSV respeitando aspas duplas ("" = aspas literal). */
export function dividirLinhaCsv(linha: string, delimitador: string): string[] {
  const campos: string[] = []
  let atual = ''
  let dentroAspas = false
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i]
    if (dentroAspas) {
      if (c === '"') {
        if (linha[i + 1] === '"') { atual += '"'; i++ } else dentroAspas = false
      } else atual += c
    } else if (c === '"') {
      dentroAspas = true
    } else if (c === delimitador) {
      campos.push(atual); atual = ''
    } else atual += c
  }
  campos.push(atual)
  return campos.map((c) => c.trim())
}

export function normalizarCabecalho(valor: string): string {
  return valor
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
}

export type CsvLido = { cabecalhos: string[]; linhas: Record<string, string>[] }

/** Lê CSV (;, , ou tab) com cabeçalho na primeira linha; ignora linhas vazias. */
export function lerCsv(texto: string): CsvLido {
  const limpo = texto.replace(/^\uFEFF/, '')
  const linhasBrutas = limpo.split(/\r\n|\r|\n/).filter((l) => l.trim() !== '')
  if (!linhasBrutas.length) return { cabecalhos: [], linhas: [] }
  const delimitador = detectarDelimitador(linhasBrutas[0])
  const cabecalhos = dividirLinhaCsv(linhasBrutas[0], delimitador).map(normalizarCabecalho)
  const linhas = linhasBrutas.slice(1).map((bruta) => {
    const campos = dividirLinhaCsv(bruta, delimitador)
    const linha: Record<string, string> = {}
    cabecalhos.forEach((h, i) => { if (h) linha[h] = campos[i] ?? '' })
    return linha
  })
  return { cabecalhos, linhas }
}

export const MODELO_CSV_CLIENTES_VEICULOS =
  'nome_cliente;telefone;observacoes;placa;tipo_veiculo;marca;modelo;ano;cor;km_atual\r\n' +
  'Maria Silva;79999998888;;ABC1D23;moto;Honda;CG 160;2022;Vermelha;15000\r\n'

export const MODELO_CSV_PECAS =
  'nome;codigo;tipo_veiculo;preco_venda;quantidade_estoque;estoque_minimo\r\n' +
  'Kit relação;KIT-001;moto;189,90;5;2\r\n'

export function baixarArquivo(nome: string, conteudo: string, tipo: string) {
  const blob = new Blob([conteudo], { type: tipo })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// --- Checklist de onboarding (derivado de estado existente, sem schema novo) ---

export type EstadoOnboarding = {
  dadosOficinaCompletos: boolean
  temCliente: boolean
  temVeiculo: boolean
  temOrdemServico: boolean
  enviouOrcamento: boolean
}

export type PassoOnboarding = {
  id: keyof EstadoOnboarding
  titulo: string
  descricao: string
  destino: string
  concluido: boolean
}

export function passosOnboarding(estado: EstadoOnboarding): PassoOnboarding[] {
  return [
    {
      id: 'dadosOficinaCompletos',
      titulo: 'Complete os dados da oficina',
      descricao: 'Telefone e endereço aparecem no orçamento e no recibo do cliente.',
      destino: '/configuracoes',
      concluido: estado.dadosOficinaCompletos,
    },
    {
      id: 'temCliente',
      titulo: 'Cadastre o primeiro cliente',
      descricao: 'Você também pode importar clientes de uma planilha em Ajustes.',
      destino: '/clientes',
      concluido: estado.temCliente,
    },
    {
      id: 'temVeiculo',
      titulo: 'Cadastre o primeiro veículo',
      descricao: 'O histórico do veículo fica guardado pela placa.',
      destino: '/clientes',
      concluido: estado.temVeiculo,
    },
    {
      id: 'temOrdemServico',
      titulo: 'Crie a primeira ordem de serviço',
      descricao: 'Monte o orçamento com serviços e peças.',
      destino: '/os/nova',
      concluido: estado.temOrdemServico,
    },
    {
      id: 'enviouOrcamento',
      titulo: 'Envie um orçamento por link',
      descricao: 'O cliente aprova pelo celular, sem precisar criar conta.',
      destino: '/os',
      concluido: estado.enviouOrcamento,
    },
  ]
}

export function onboardingConcluido(estado: EstadoOnboarding): boolean {
  return passosOnboarding(estado).every((p) => p.concluido)
}

export function chaveDispensaOnboarding(oficinaId: string): string {
  return 'oficio:onboarding-dispensado:' + oficinaId
}
