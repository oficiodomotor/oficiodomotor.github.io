import { formatarMoeda, formatarPlaca, formatarTelefone } from './formatos'
import { ROTULO, type StatusOS } from './status'
import { nomeVeiculo, type TipoVeiculo } from './veiculos'

/**
 * Recibo / ordem de serviço imprimível (Salvar como PDF na janela de impressão).
 *
 * Solução só-frontend, sem dependência nova e sem schema novo: monta um HTML
 * autossuficiente apenas com os dados que a tela da OS já carregou para o dono
 * da oficina e abre a impressão num iframe oculto. Nada é enviado a servidor
 * algum; o documento existe só no aparelho de quem imprime.
 */

export type ItemReciboOS = {
  tipo: 'servico' | 'peca'
  descricao: string
  quantidade: number
  valorUnitario: number
}

export type DadosReciboOS = {
  oficina: {
    nome: string
    telefone?: string | null
    endereco?: string | null
    logoUrl?: string | null
  }
  numero: number
  status: StatusOS
  criadoEm: string
  cliente: { nome: string; telefone?: string | null }
  veiculo?: {
    placa: string
    marca?: string | null
    modelo?: string | null
    tipoVeiculo?: TipoVeiculo | null
  } | null
  kmEntrada?: number | null
  defeitoRelatado?: string | null
  responsavel?: string | null
  itens: ItemReciboOS[]
  /** Total já calculado pelo servidor; quando ausente, soma os itens. */
  valorTotal?: number | null
  /** Data de emissão do documento (injetável para testes). */
  emitidoEm?: Date
}

export type TotaisReciboOS = {
  subtotalServicos: number
  subtotalPecas: number
  totalItens: number
  total: number
}

const numeroSeguro = (v: number | null | undefined) =>
  typeof v === 'number' && Number.isFinite(v) ? v : 0

export function subtotalItem(item: ItemReciboOS): number {
  return numeroSeguro(item.quantidade) * numeroSeguro(item.valorUnitario)
}

export function totaisRecibo(dados: DadosReciboOS): TotaisReciboOS {
  let subtotalServicos = 0
  let subtotalPecas = 0
  for (const item of dados.itens) {
    if (item.tipo === 'peca') subtotalPecas += subtotalItem(item)
    else subtotalServicos += subtotalItem(item)
  }
  const totalItens = subtotalServicos + subtotalPecas
  const total = dados.valorTotal != null && Number.isFinite(dados.valorTotal)
    ? dados.valorTotal
    : totalItens
  return { subtotalServicos, subtotalPecas, totalItens, total }
}

/** Título do documento: entregue vira recibo; nos demais status, ordem de serviço. */
export function tituloRecibo(status: StatusOS): string {
  return status === 'entregue' ? 'Recibo' : 'Ordem de serviço'
}

export function escaparHtml(valor: string): string {
  return valor
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Só aceita logo http(s) ou data:image — nunca javascript:/outros esquemas. */
export function logoSegura(url: string | null | undefined): string | null {
  const texto = (url ?? '').trim()
  if (/^https?:\/\//i.test(texto) || /^data:image\//i.test(texto)) return texto
  return null
}

function dataBR(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR')
}

function linha(rotulo: string, valor: string | null | undefined): string {
  const texto = (valor ?? '').trim()
  if (!texto) return ''
  return `<div class="campo"><span>${escaparHtml(rotulo)}</span><strong>${escaparHtml(texto)}</strong></div>`
}

export function gerarHtmlRecibo(dados: DadosReciboOS): string {
  const totais = totaisRecibo(dados)
  const titulo = tituloRecibo(dados.status)
  const emitidoEm = dados.emitidoEm ?? new Date()
  const logo = logoSegura(dados.oficina.logoUrl)
  const telefoneOficina = formatarTelefone(dados.oficina.telefone)
  const telefoneCliente = formatarTelefone(dados.cliente.telefone)
  const veiculo = dados.veiculo
    ? [
        dados.veiculo.tipoVeiculo ? nomeVeiculo(dados.veiculo.tipoVeiculo) : '',
        [dados.veiculo.marca, dados.veiculo.modelo].filter(Boolean).join(' '),
        formatarPlaca(dados.veiculo.placa),
      ].filter(Boolean).join(' · ')
    : ''

  const linhasItens = dados.itens.length
    ? dados.itens.map((item) => `<tr>
        <td>${escaparHtml(item.descricao)}<small>${item.tipo === 'peca' ? 'Peça' : 'Serviço'}</small></td>
        <td class="num">${escaparHtml(String(numeroSeguro(item.quantidade)))}</td>
        <td class="num">${escaparHtml(formatarMoeda(numeroSeguro(item.valorUnitario)))}</td>
        <td class="num">${escaparHtml(formatarMoeda(subtotalItem(item)))}</td>
      </tr>`).join('')
    : '<tr><td colspan="4" class="vazio">Nenhum item registrado.</td></tr>'

  const subtotais = [
    totais.subtotalServicos > 0
      ? `<div class="soma"><span>Serviços</span><span>${escaparHtml(formatarMoeda(totais.subtotalServicos))}</span></div>`
      : '',
    totais.subtotalPecas > 0
      ? `<div class="soma"><span>Peças</span><span>${escaparHtml(formatarMoeda(totais.subtotalPecas))}</span></div>`
      : '',
  ].join('')

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>${escaparHtml(titulo)} #${escaparHtml(String(dados.numero))} — ${escaparHtml(dados.oficina.nome)}</title>
<style>
  @page { size: A4; margin: 16mm 14mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #1f2937; font-size: 13px; line-height: 1.45; }
  header { display: flex; align-items: center; gap: 14px; border-bottom: 3px solid #f97316; padding-bottom: 12px; }
  header img { max-width: 96px; max-height: 64px; object-fit: contain; }
  header h1 { margin: 0; font-size: 20px; }
  header p { margin: 2px 0 0; color: #4b5563; }
  .doc { display: flex; justify-content: space-between; align-items: baseline; margin: 16px 0 4px; }
  .doc h2 { margin: 0; font-size: 18px; text-transform: uppercase; letter-spacing: .04em; }
  .doc p { margin: 0; color: #4b5563; }
  .grade { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 24px; margin: 12px 0; }
  .campo span { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: #6b7280; }
  .campo strong { font-weight: 600; }
  .defeito { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px 12px; margin: 12px 0; white-space: pre-wrap; }
  .defeito span { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: #6b7280; margin-bottom: 4px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { padding: 8px 6px; border-bottom: 1px solid #e5e7eb; text-align: left; vertical-align: top; }
  th { font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: #6b7280; }
  td small { display: block; color: #6b7280; }
  .num { text-align: right; white-space: nowrap; }
  th.num { text-align: right; }
  .vazio { color: #6b7280; }
  .totais { margin-left: auto; width: 260px; margin-top: 12px; }
  .soma, .total { display: flex; justify-content: space-between; padding: 4px 6px; }
  .total { border-top: 2px solid #1f2937; font-size: 17px; font-weight: 700; margin-top: 6px; padding-top: 8px; }
  .assinaturas { display: grid; grid-template-columns: 1fr 1fr; gap: 32px; margin-top: 56px; }
  .assinaturas div { border-top: 1px solid #9ca3af; padding-top: 6px; text-align: center; color: #4b5563; font-size: 12px; }
  footer { margin-top: 28px; border-top: 1px solid #e5e7eb; padding-top: 8px; color: #6b7280; font-size: 11px; }
  tr, .campo, .defeito { break-inside: avoid; }
</style>
</head>
<body>
  <header>
    ${logo ? `<img src="${escaparHtml(logo)}" alt="">` : ''}
    <div>
      <h1>${escaparHtml(dados.oficina.nome)}</h1>
      ${dados.oficina.endereco ? `<p>${escaparHtml(dados.oficina.endereco)}</p>` : ''}
      ${telefoneOficina ? `<p>${escaparHtml(telefoneOficina)}</p>` : ''}
    </div>
  </header>

  <div class="doc">
    <h2>${escaparHtml(titulo)} #${escaparHtml(String(dados.numero))}</h2>
    <p>Emitido em ${escaparHtml(emitidoEm.toLocaleDateString('pt-BR'))}</p>
  </div>

  <div class="grade">
    ${linha('Cliente', dados.cliente.nome)}
    ${linha('Telefone do cliente', telefoneCliente)}
    ${linha('Veículo', veiculo)}
    ${linha('Entrada', dataBR(dados.criadoEm))}
    ${linha('Situação', ROTULO[dados.status])}
    ${dados.kmEntrada ? linha('Quilometragem de entrada', `${dados.kmEntrada} km`) : ''}
    ${linha('Responsável', dados.responsavel)}
  </div>

  ${dados.defeitoRelatado?.trim()
    ? `<div class="defeito"><span>Problema relatado</span>${escaparHtml(dados.defeitoRelatado.trim())}</div>`
    : ''}

  <table>
    <thead><tr><th>Descrição</th><th class="num">Qtd.</th><th class="num">Valor unitário</th><th class="num">Subtotal</th></tr></thead>
    <tbody>${linhasItens}</tbody>
  </table>

  <div class="totais">
    ${subtotais}
    <div class="total"><span>Total</span><span>${escaparHtml(formatarMoeda(totais.total))}</span></div>
  </div>

  <div class="assinaturas">
    <div>${escaparHtml(dados.oficina.nome)}</div>
    <div>${escaparHtml(dados.cliente.nome)}</div>
  </div>

  <footer>Documento gerado pelo Ofício do Motor a partir dos dados desta ordem de serviço. Não é nota fiscal.</footer>
</body>
</html>`
}

/**
 * Abre a janela de impressão do navegador (onde "Salvar como PDF" é uma das
 * opções) com o recibo/OS, usando um iframe oculto para não depender de
 * pop-up. Retorna false quando o ambiente não permite imprimir.
 */
export function imprimirReciboOS(dados: DadosReciboOS): boolean {
  if (typeof document === 'undefined') return false
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  iframe.srcdoc = gerarHtmlRecibo(dados)

  let impresso = false
  const limpar = () => window.setTimeout(() => iframe.remove(), 1000)
  iframe.onload = () => {
    if (impresso) return
    impresso = true
    try {
      const janela = iframe.contentWindow
      if (!janela) throw new Error('sem janela de impressão')
      janela.focus()
      janela.print()
    } catch {
      // O chamador decide a mensagem; aqui só garantimos a limpeza.
      iframe.dataset.falhou = '1'
    } finally {
      limpar()
    }
  }
  document.body.appendChild(iframe)
  return true
}
