import { formatarMoeda, formatarPlaca, soDigitos } from './formatos'
import { nomeVeiculo, type TipoVeiculo } from './veiculos'

// Telefone salvo só com dígitos e DDD. O link do WhatsApp leva o prefixo 55.
export function linkWhatsApp(telefone: string | null | undefined, texto: string): string | null {
  let d = soDigitos(telefone ?? '')
  if (d.length === 10 || d.length === 11) d = '55' + d
  if (!(d.length === 12 || d.length === 13) || !d.startsWith('55')) return null
  return `https://wa.me/${d}?text=${encodeURIComponent(texto)}`
}

type Dados = {
  cliente: string
  marca?: string | null
  modelo?: string | null
  placa: string
  tipoVeiculo?: TipoVeiculo
}

const descricaoVeiculo = (d: Dados) => [d.marca, d.modelo].filter(Boolean).join(' ') || nomeVeiculo(d.tipoVeiculo)
const nomeComArtigo = (d: Dados) => `${d.tipoVeiculo === 'carro' ? 'seu' : 'sua'} ${descricaoVeiculo(d)}`
const nomeComArtigoCapitalizado = (d: Dados) => {
  const nome = nomeComArtigo(d)
  return nome.charAt(0).toLocaleUpperCase('pt-BR') + nome.slice(1)
}
const nomeComPreposicao = (d: Dados) => `${d.tipoVeiculo === 'carro' ? 'do' : 'da'} ${nomeComArtigo(d)}`
const normalizarNome = (n: string) => n.trim().replace(/\s+/g, ' ')
const primeiroNome = (n: string) => {
  const nome = normalizarNome(n)
  if (!nome || /^cliente$/i.test(nome) || /^(sem nome|não informado|nao informado|não cadastrado|nao cadastrado)$/i.test(nome)) return ''
  // Cadastros de demonstração têm um rótulo, não um nome de pessoa.
  // Mantém o identificador completo para que a mensagem não diga apenas "Olá, Cliente!".
  if (/^cliente teste(?:\s+\d+)?$/i.test(nome)) return nome
  return nome.split(/\s+/)[0]
}

// Variáveis: {cliente} (primeiro nome), {nomeCompleto}, {veiculo}, {tipoVeiculo},
// {veiculoComArtigo}, {veiculoComArtigoInicial}, {veiculoComPreposicao},
// {moto}, {placa}, {link}, {total} e {tipo}.
// A variável {moto} continua disponível para mensagens personalizadas antigas.
export const MODELO_ORCAMENTO =
  'Olá, {cliente}! O orçamento {veiculoComPreposicao} ({placa}) está pronto. Veja os detalhes e aprove por aqui: {link}'
export const MODELO_PRONTA =
  'Olá, {cliente}! {veiculoComArtigoInicial} ({placa}) está disponível para retirada. Valor: {total}.'
export const MODELO_LEMBRETE =
  'Olá, {cliente}! Está na hora de programar a {tipo} {veiculoComPreposicao} ({placa}). Quer agendar um horário?'

export function aplicarModelo(modelo: string, vars: Record<string, string>): string {
  return modelo.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m))
}

function saudarCliente(modelo: string, vars: Record<string, string>): string {
  const texto = aplicarModelo(modelo, vars).trim()
  const cliente = (vars.cliente ?? '').trim()
  const temNomeNoModelo = /\{(?:cliente|nomeCompleto)\}/i.test(modelo)
  const saudacao = /^(olá|ola|oi|bom dia|boa tarde|boa noite)\b/i

  if (!cliente) {
    // Evita deixar pontuação solta quando o cadastro não tem um nome utilizável.
    const inicio = texto.match(saudacao)
    if (inicio) {
      const restante = texto.slice(inicio[0].length).replace(/^[\s,!;:—-]*/, '')
      return \`\${inicio[0]}!\${restante ? \` \${restante}\` : ''}\`
    }
    return texto ? \`Olá!\n\n\${texto}\` : 'Olá!'
  }

  // Mensagens que já usam uma variável de nome preservam exatamente o texto configurado.
  if (temNomeNoModelo) return texto

  // Mesmo nos modelos antigos ou personalizados, a saudação sempre identifica a pessoa.
  const encontrada = texto.match(/^(olá|ola|oi|bom dia|boa tarde|boa noite)(?:\s*[,!:;—-]\s*|\s+)/i)
  if (encontrada) {
    const restante = texto.slice(encontrada[0].length).trimStart()
    return \`\${encontrada[1]}, \${cliente}!\${restante ? \` \${restante}\` : ''}\`
  }

  return \`Olá, \${cliente}!\n\n\${texto}\`
}

const base = (d: Dados) => ({
  cliente: primeiroNome(d.cliente),
  nomeCompleto: normalizarNome(d.cliente),
  veiculo: descricaoVeiculo(d),
  tipoVeiculo: nomeVeiculo(d.tipoVeiculo),
  veiculoComArtigo: nomeComArtigo(d),
  veiculoComArtigoInicial: nomeComArtigoCapitalizado(d),
  veiculoComPreposicao: nomeComPreposicao(d),
  // Compatibilidade com mensagens antigas personalizadas.
  moto: descricaoVeiculo(d),
  placa: formatarPlaca(d.placa),
})

export const msgOrcamento = (d: Dados, link: string, modelo?: string | null) =>
  saudarCliente(modelo?.trim() || MODELO_ORCAMENTO, { ...base(d), link })

export const msgPronta = (d: Dados, total: number, modelo?: string | null) =>
  saudarCliente(modelo?.trim() || MODELO_PRONTA, { ...base(d), total: formatarMoeda(total) })

export const msgLembrete = (d: Dados, tipo: string, modelo?: string | null) =>
  saudarCliente(modelo?.trim() || MODELO_LEMBRETE, { ...base(d), tipo })
