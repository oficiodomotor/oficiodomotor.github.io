import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import MolduraPublica, { Seta } from './MolduraPublica'
import { useSeoPagina } from './seoPublico'

type TipoItem = 'servico' | 'peca'
type Item = { id: number; descricao: string; tipo: TipoItem; quantidade: string; valor: string }

const CHAVE_OFICINA = 'oficio:gerador-os:oficina'
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

function numero(texto: string): number {
  const n = Number(texto.replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : 0
}

let proximoId = 3
const itemVazio = (): Item => ({ id: proximoId++, descricao: '', tipo: 'servico', quantidade: '1', valor: '' })

const perguntas: Array<[string, string]> = [
  ['O gerador de ordem de serviço é realmente grátis?', 'Sim. Você preenche os dados, imprime ou salva em PDF quantas vezes quiser, sem cadastro e sem pagar nada. Os dados ficam só no seu navegador — nada é enviado para os nossos servidores.'],
  ['Serve para orçamento também?', 'Serve. No topo do formulário você escolhe entre “Ordem de serviço” e “Orçamento”. O orçamento sai com campo de validade; a ordem de serviço, com previsão de entrega e espaço para assinatura.'],
  ['O que uma ordem de serviço de oficina precisa ter?', 'Nome da oficina e contato, dados do cliente, veículo e placa, descrição de cada serviço e peça com valores separados, total, data e assinatura. É isso que o modelo acima monta para você, já somado.'],
  ['Posso mandar o documento para o cliente pelo WhatsApp?', 'Pode. Clique em “Imprimir / salvar em PDF”, salve o arquivo e anexe na conversa. No sistema Ofício do Motor, o orçamento vai por link e o cliente aprova ou recusa sem criar conta.'],
  ['E se eu quiser guardar o histórico de cada veículo?', 'Aí vale testar o Ofício do Motor por 14 dias grátis, sem cartão: ordens de serviço salvas, histórico por placa, orçamento por link, peças, financeiro e nota fiscal no plano Completo, com preço fixo por oficina.'],
]

export default function GeradorOrdemServico() {
  useSeoPagina({
    titulo: 'Modelo de ordem de serviço para oficina — gerador grátis | Ofício do Motor',
    descricao: 'Gerador gratuito de ordem de serviço e orçamento para oficina de motos e carros: preencha cliente, veículo, serviços e peças, some automático e imprima ou salve em PDF. Sem cadastro.',
    caminho: '/modelo-ordem-de-servico',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: perguntas.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
    },
  })

  const [tipoDoc, setTipoDoc] = useState<'os' | 'orcamento'>('os')
  const [oficina, setOficina] = useState('')
  const [oficinaContato, setOficinaContato] = useState('')
  const [cliente, setCliente] = useState('')
  const [clienteContato, setClienteContato] = useState('')
  const [veiculo, setVeiculo] = useState('')
  const [placa, setPlaca] = useState('')
  const [km, setKm] = useState('')
  const [prazo, setPrazo] = useState('')
  const [desconto, setDesconto] = useState('')
  const [observacoes, setObservacoes] = useState('')
  const [itens, setItens] = useState<Item[]>([
    { id: 1, descricao: '', tipo: 'servico', quantidade: '1', valor: '' },
    { id: 2, descricao: '', tipo: 'peca', quantidade: '1', valor: '' },
  ])

  useEffect(() => {
    try {
      const salvo = localStorage.getItem(CHAVE_OFICINA)
      if (salvo) {
        const dados = JSON.parse(salvo) as { oficina?: string; contato?: string }
        if (dados.oficina) setOficina(dados.oficina)
        if (dados.contato) setOficinaContato(dados.contato)
      }
    } catch { /* navegador sem acesso ao armazenamento: segue sem salvar */ }
  }, [])

  useEffect(() => {
    try { localStorage.setItem(CHAVE_OFICINA, JSON.stringify({ oficina, contato: oficinaContato })) } catch { /* idem */ }
  }, [oficina, oficinaContato])

  const totais = useMemo(() => {
    let servicos = 0
    let pecas = 0
    for (const item of itens) {
      const subtotal = numero(item.quantidade) * numero(item.valor)
      if (item.tipo === 'servico') servicos += subtotal
      else pecas += subtotal
    }
    const descontoValor = Math.min(numero(desconto), servicos + pecas)
    return { servicos, pecas, descontoValor, total: servicos + pecas - descontoValor }
  }, [itens, desconto])

  const atualizarItem = (id: number, campo: keyof Item, valor: string) =>
    setItens((atuais) => atuais.map((i) => (i.id === id ? { ...i, [campo]: valor } : i)))

  const limpar = () => {
    setCliente(''); setClienteContato(''); setVeiculo(''); setPlaca(''); setKm('')
    setPrazo(''); setDesconto(''); setObservacoes('')
    setItens([itemVazio(), { ...itemVazio(), tipo: 'peca' }])
  }

  const hoje = new Date().toLocaleDateString('pt-BR')
  const tituloDoc = tipoDoc === 'os' ? 'Ordem de serviço' : 'Orçamento'
  const itensPreenchidos = itens.filter((i) => i.descricao.trim() || numero(i.valor) > 0)

  return (
    <MolduraPublica>
      <section className="ib-hero nao-imprimir">
        <p className="sp-eyebrow"><span /> FERRAMENTA GRATUITA · SEM CADASTRO</p>
        <h1>Modelo de ordem de serviço <em>para oficina</em></h1>
        <p className="ib-hero-lead">
          Preencha os dados do cliente, do veículo e dos itens: o <strong>gerador de ordem de serviço</strong> soma
          serviços e peças sozinho e monta um documento limpo para <strong>imprimir ou salvar em PDF</strong> e mandar
          para o cliente. Serve para oficina de motos, de carros ou dos dois — e também gera orçamento.
        </p>
        <div className="ib-hero-proof">
          <span><i /> GRÁTIS, SEM CADASTRO</span>
          <span><i /> TOTAL AUTOMÁTICO</span>
          <span><i /> IMPRIME OU SALVA EM PDF</span>
        </div>
      </section>

      <section className="ib-ferramenta" aria-label="Gerador de ordem de serviço">
        <div className="ib-grade">
          <form className="ib-form" onSubmit={(e) => e.preventDefault()}>
            <h2>Monte o documento</h2>
            <p className="ib-form-sub">Os dados da sua oficina ficam salvos neste navegador para a próxima vez. Nada do que você digitar sai do seu aparelho.</p>

            <div className="ib-tipo-doc" role="group" aria-label="Tipo de documento">
              <button type="button" aria-pressed={tipoDoc === 'os'} onClick={() => setTipoDoc('os')}>Ordem de serviço</button>
              <button type="button" aria-pressed={tipoDoc === 'orcamento'} onClick={() => setTipoDoc('orcamento')}>Orçamento</button>
            </div>

            <fieldset className="ib-campo-grupo">
              <legend>Sua oficina</legend>
              <div className="ib-linha">
                <div className="ib-campo">
                  <label htmlFor="g-oficina">Nome da oficina</label>
                  <input id="g-oficina" value={oficina} onChange={(e) => setOficina(e.target.value)} placeholder="Ex.: Oficina do Zé Motos" autoComplete="organization" />
                </div>
                <div className="ib-campo">
                  <label htmlFor="g-oficina-contato">Telefone / WhatsApp e cidade</label>
                  <input id="g-oficina-contato" value={oficinaContato} onChange={(e) => setOficinaContato(e.target.value)} placeholder="Ex.: (11) 99999-0000 · São Paulo/SP" />
                </div>
              </div>
            </fieldset>

            <fieldset className="ib-campo-grupo">
              <legend>Cliente e veículo</legend>
              <div className="ib-linha">
                <div className="ib-campo">
                  <label htmlFor="g-cliente">Nome do cliente</label>
                  <input id="g-cliente" value={cliente} onChange={(e) => setCliente(e.target.value)} placeholder="Ex.: Maria Silva" />
                </div>
                <div className="ib-campo">
                  <label htmlFor="g-cliente-contato">Telefone do cliente</label>
                  <input id="g-cliente-contato" value={clienteContato} onChange={(e) => setClienteContato(e.target.value)} placeholder="Ex.: (11) 98888-0000" inputMode="tel" />
                </div>
              </div>
              <div className="ib-linha-3">
                <div className="ib-campo">
                  <label htmlFor="g-veiculo">Veículo</label>
                  <input id="g-veiculo" value={veiculo} onChange={(e) => setVeiculo(e.target.value)} placeholder="Ex.: Honda CG 160 2022" />
                </div>
                <div className="ib-campo">
                  <label htmlFor="g-placa">Placa</label>
                  <input id="g-placa" value={placa} onChange={(e) => setPlaca(e.target.value.toUpperCase())} placeholder="ABC1D23" autoCapitalize="characters" />
                </div>
                <div className="ib-campo">
                  <label htmlFor="g-km">KM</label>
                  <input id="g-km" value={km} onChange={(e) => setKm(e.target.value)} placeholder="45.320" inputMode="numeric" />
                </div>
              </div>
            </fieldset>

            <fieldset className="ib-campo-grupo">
              <legend>Serviços e peças</legend>
              {itens.map((item, indice) => (
                <div className="ib-item" key={item.id}>
                  <div className="ib-item-topo">
                    <span>Item {indice + 1}</span>
                    {itens.length > 1 && (
                      <button type="button" className="ib-remover" onClick={() => setItens((a) => a.filter((i) => i.id !== item.id))}>
                        Remover
                      </button>
                    )}
                  </div>
                  <div className="ib-item-campos">
                    <div className="ib-campo">
                      <label htmlFor={`g-desc-${item.id}`}>Descrição</label>
                      <input id={`g-desc-${item.id}`} value={item.descricao} onChange={(e) => atualizarItem(item.id, 'descricao', e.target.value)} placeholder={item.tipo === 'servico' ? 'Ex.: Revisão completa' : 'Ex.: Kit relação'} />
                    </div>
                    <div className="ib-campo">
                      <label htmlFor={`g-tipo-${item.id}`}>Tipo</label>
                      <select id={`g-tipo-${item.id}`} value={item.tipo} onChange={(e) => atualizarItem(item.id, 'tipo', e.target.value)}>
                        <option value="servico">Serviço</option>
                        <option value="peca">Peça</option>
                      </select>
                    </div>
                    <div className="ib-campo">
                      <label htmlFor={`g-qtd-${item.id}`}>Qtd.</label>
                      <input id={`g-qtd-${item.id}`} value={item.quantidade} onChange={(e) => atualizarItem(item.id, 'quantidade', e.target.value)} inputMode="decimal" />
                    </div>
                    <div className="ib-campo">
                      <label htmlFor={`g-valor-${item.id}`}>Valor (R$)</label>
                      <input id={`g-valor-${item.id}`} value={item.valor} onChange={(e) => atualizarItem(item.id, 'valor', e.target.value)} placeholder="0,00" inputMode="decimal" />
                    </div>
                  </div>
                </div>
              ))}
              <button type="button" className="ib-adicionar" onClick={() => setItens((a) => [...a, itemVazio()])}>
                + Adicionar item
              </button>
            </fieldset>

            <fieldset className="ib-campo-grupo">
              <legend>Fechamento</legend>
              <div className="ib-linha">
                <div className="ib-campo">
                  <label htmlFor="g-desconto">Desconto (R$)</label>
                  <input id="g-desconto" value={desconto} onChange={(e) => setDesconto(e.target.value)} placeholder="0,00" inputMode="decimal" />
                </div>
                <div className="ib-campo">
                  <label htmlFor="g-prazo">{tipoDoc === 'os' ? 'Previsão de entrega' : 'Validade do orçamento'}</label>
                  <input id="g-prazo" value={prazo} onChange={(e) => setPrazo(e.target.value)} placeholder={tipoDoc === 'os' ? 'Ex.: amanhã, 18h' : 'Ex.: 14 dias'} />
                </div>
              </div>
              <div className="ib-campo">
                <label htmlFor="g-obs">Observações</label>
                <textarea id="g-obs" value={observacoes} onChange={(e) => setObservacoes(e.target.value)} placeholder="Ex.: Garantia de 90 dias na mão de obra. Pagamento no Pix ou cartão." />
              </div>
            </fieldset>

            <div className="ib-totais" aria-live="polite">
              <div><span>Serviços</span><span>{brl.format(totais.servicos)}</span></div>
              <div><span>Peças</span><span>{brl.format(totais.pecas)}</span></div>
              {totais.descontoValor > 0 && <div><span>Desconto</span><span>− {brl.format(totais.descontoValor)}</span></div>}
              <div className="ib-total-geral"><span>Total</span><b>{brl.format(totais.total)}</b></div>
            </div>

            <div className="ib-acoes">
              <button type="button" className="sp-button sp-button-primary" onClick={() => window.print()}>
                Imprimir / salvar em PDF <Seta />
              </button>
              <button type="button" className="sp-button sp-button-ghost" onClick={limpar}>
                Limpar formulário
              </button>
            </div>
            <p className="ib-nota-form">Na janela de impressão, escolha “Salvar como PDF” para gerar o arquivo e enviar pelo WhatsApp.</p>
          </form>

          <div className="ib-doc-envoltorio">
            <p className="ib-doc-rotulo nao-imprimir">Pré-visualização do documento</p>
            <article className="ib-doc" aria-label={`${tituloDoc} gerada`}>
              <div className="ib-doc-cabeca">
                <div>
                  <div className="ib-doc-oficina">{oficina.trim() || 'Sua oficina'}</div>
                  {oficinaContato.trim() && <div className="ib-doc-oficina-sub">{oficinaContato}</div>}
                </div>
                <div className="ib-doc-titulo">
                  <b>{tituloDoc}</b>
                  <span>{hoje}</span>
                </div>
              </div>

              <div className="ib-doc-blocos">
                <div className="ib-doc-bloco">
                  <h3>Cliente</h3>
                  <p>{cliente.trim() || '—'}{clienteContato.trim() ? <><br />{clienteContato}</> : null}</p>
                </div>
                <div className="ib-doc-bloco">
                  <h3>Veículo</h3>
                  <p>
                    {veiculo.trim() || '—'}
                    {placa.trim() ? <><br />Placa: {placa}</> : null}
                    {km.trim() ? <><br />KM: {km}</> : null}
                  </p>
                </div>
              </div>

              <table>
                <thead>
                  <tr><th>Descrição</th><th className="num">Qtd.</th><th className="num">Valor</th><th className="num">Subtotal</th></tr>
                </thead>
                <tbody>
                  {itensPreenchidos.length === 0 ? (
                    <tr><td colSpan={4} style={{ color: '#78838d' }}>Preencha os itens ao lado para montar o documento.</td></tr>
                  ) : itensPreenchidos.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <span className="ib-doc-tipo">{item.tipo === 'servico' ? 'Serviço' : 'Peça'}</span><br />
                        {item.descricao.trim() || '—'}
                      </td>
                      <td className="num">{numero(item.quantidade) || 0}</td>
                      <td className="num">{brl.format(numero(item.valor))}</td>
                      <td className="num">{brl.format(numero(item.quantidade) * numero(item.valor))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="ib-doc-somas">
                <div><span>Serviços</span><span>{brl.format(totais.servicos)}</span></div>
                <div><span>Peças</span><span>{brl.format(totais.pecas)}</span></div>
                {totais.descontoValor > 0 && <div><span>Desconto</span><span>− {brl.format(totais.descontoValor)}</span></div>}
                <div className="ib-doc-total"><span>Total</span><span>{brl.format(totais.total)}</span></div>
              </div>

              {prazo.trim() && (
                <p style={{ marginTop: 16 }}>
                  <strong>{tipoDoc === 'os' ? 'Previsão de entrega:' : 'Validade do orçamento:'}</strong> {prazo}
                </p>
              )}
              {observacoes.trim() && <div className="ib-doc-obs">{observacoes}</div>}

              {tipoDoc === 'os' && (
                <div className="ib-doc-assinaturas">
                  <div>Assinatura da oficina</div>
                  <div>Assinatura do cliente</div>
                </div>
              )}
              <p className="ib-doc-rodape">Documento gerado gratuitamente em oficiodomotor.pages.dev/modelo-ordem-de-servico</p>
            </article>
          </div>
        </div>
      </section>

      <section className="ib-cta nao-imprimir">
        <div>
          <h2>Cansou de fazer <em>na mão?</em></h2>
          <p>
            No Ofício do Motor, essa ordem de serviço fica salva com o histórico do veículo pela placa, o orçamento
            vai por link para o cliente aprovar no WhatsApp e o financeiro se organiza sozinho. Preço fixo por
            oficina, sem cobrança por funcionário.
          </p>
        </div>
        <div className="ib-cta-acoes">
          <Link to="/cadastro" className="sp-button sp-button-primary">Testar o Ofício do Motor 14 dias grátis <Seta /></Link>
          <small>Sem cartão · Básico R$ 49,90/mês</small>
        </div>
      </section>

      <section className="ib-secao nao-imprimir">
        <div className="sp-section-kicker"><span>GUIA RÁPIDO</span> ORDEM DE SERVIÇO SEM ERRO</div>
        <h2>O que é uma ordem de serviço <em>e o que ela precisa ter</em></h2>
        <div className="ib-texto">
          <p>
            A <strong>ordem de serviço (OS)</strong> é o documento que registra o que foi combinado entre a oficina e o
            cliente: qual veículo entrou, o que será feito, quanto custa cada serviço e cada peça e quando o veículo
            fica pronto. É ela que evita a discussão clássica na entrega — “mas você não tinha falado esse valor” — e
            que protege a oficina quando o cliente questiona um item.
          </p>
          <p>Um modelo de ordem de serviço completo para oficina de motos ou carros inclui:</p>
          <ul>
            <li><strong>Identificação da oficina</strong> — nome, telefone/WhatsApp e cidade, para o cliente saber com quem falar.</li>
            <li><strong>Dados do cliente</strong> — nome e telefone de contato.</li>
            <li><strong>Dados do veículo</strong> — modelo, placa e quilometragem na entrada.</li>
            <li><strong>Itens separados</strong> — mão de obra de um lado, peças do outro, cada um com quantidade e valor. Essa separação também é a base da nota fiscal: NFS-e para o serviço e NF-e para as peças.</li>
            <li><strong>Total fechado</strong>, desconto se houver, previsão de entrega e observações como garantia e forma de pagamento.</li>
            <li><strong>Assinaturas</strong> da oficina e do cliente, quando o documento é impresso.</li>
          </ul>
          <p>
            O gerador acima monta tudo isso em menos de um minuto, direto no celular. E se a dúvida é quanto cobrar
            pela mão de obra que entra no documento, a{' '}
            <Link to="/calculadora-preco-hora-oficina">calculadora de preço da hora da oficina</Link> mostra o preço
            mínimo a partir dos seus custos. Quando o volume cresce e o papel
            começa a se perder, o próximo passo é guardar cada OS no sistema, com histórico por placa e orçamento por
            link — veja como funciona o <Link to="/sistema-para-oficina-de-motos-e-carros">sistema para oficina de motos e carros</Link> ou
            conheça o <Link to="/">Ofício do Motor</Link> e teste por 14 dias grátis, sem cartão.
          </p>
        </div>
      </section>

      <section className="ib-faq nao-imprimir">
        <div className="sp-section-kicker"><span>PERGUNTAS FREQUENTES</span> GERADOR DE OS</div>
        <div className="sp-faq-grid" style={{ marginTop: 28 }}>
          <h2 style={{ font: '800 clamp(30px,4vw,48px)/1.05 var(--fonte-titulo)', textTransform: 'uppercase', margin: 0 }}>
            Dúvidas <em style={{ fontStyle: 'normal', color: 'var(--sp-accent)' }}>comuns</em>
          </h2>
          <div className="sp-faq-list">
            {perguntas.map(([q, a]) => (
              <details key={q}><summary>{q}<span>＋</span></summary><p>{a}</p></details>
            ))}
          </div>
        </div>
      </section>
    </MolduraPublica>
  )
}
