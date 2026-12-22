import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import MolduraPublica, { Seta } from './MolduraPublica'
import { useSeoPagina } from './seoPublico'

const CHAVE = 'oficio:calculadora-hora:dados'
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const num1 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

function numero(texto: string): number {
  const n = Number(texto.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : 0
}

type Campos = {
  aluguel: string
  funcionarios: string
  contas: string
  ferramentas: string
  impostosFixos: string
  outros: string
  mecanicos: string
  horasDia: string
  diasMes: string
  margem: string
  impostoServico: string
  precoHoje: string
  horasServico: string
}

const padrao: Campos = {
  aluguel: '2500',
  funcionarios: '6000',
  contas: '800',
  ferramentas: '500',
  impostosFixos: '700',
  outros: '500',
  mecanicos: '2',
  horasDia: '6',
  diasMes: '22',
  margem: '30',
  impostoServico: '6',
  precoHoje: '50',
  horasServico: '2',
}

const perguntas: Array<[string, string]> = [
  ['Como calcular o preço da hora de mão de obra da oficina?', 'Some todos os custos mensais da oficina (aluguel, salários com encargos, contas, ferramentas, impostos e o seu próprio salário) e divida pelas horas produtivas do mês — só as horas em que o mecânico está de fato trabalhando num veículo, não as horas de relógio. Isso dá o custo da hora. Depois divida esse custo por (1 − margem desejada − imposto sobre o serviço) para chegar ao preço mínimo de venda da hora. A calculadora acima faz essa conta com os seus números.'],
  ['Quantas horas produtivas um mecânico rende por dia?', 'Menos do que parece. Num dia de 8 horas, entre espera de peça, orçamento, conversa com cliente, limpeza e retrabalho, uma oficina organizada aproveita de 5 a 6,5 horas produtivas por mecânico. Usar 8 horas na conta é o erro mais comum: o custo da hora sai artificialmente baixo e o preço cobrado não fecha o mês.'],
  ['Devo incluir o meu salário nos custos?', 'Deve. Se você trabalha na oficina e não coloca o seu pró-labore na conta, a “margem” que sobra é só o seu salário disfarçado — e qualquer mês fraco vira prejuízo. Coloque um valor de mercado para o seu trabalho no campo de funcionários, mesmo que hoje você retire menos.'],
  ['Margem de 30% é muito ou pouco?', 'Para mão de obra de oficina, margem entre 25% e 40% sobre o preço de venda é uma faixa saudável: cobre imprevisto, garantia, investimento em ferramenta e o lucro do negócio. Abaixo de 20%, qualquer retrabalho ou mês parado come o resultado. Ajuste o campo e veja o preço mínimo mudar na hora.'],
  ['O preço da hora vale para peça também?', 'Não. Peça tem custo e margem próprios — normalmente uma margem menor sobre o custo da peça, porque o valor gira rápido. O preço calculado aqui é só da mão de obra. No orçamento, separe os dois: é assim que o cliente entende o valor e que a nota fiscal sai certa (serviço numa nota, peça em outra).'],
  ['E se o meu preço atual estiver abaixo do mínimo?', 'Significa que cada hora vendida não paga os custos da oficina — o mês fecha no vermelho mesmo com a oficina cheia. As saídas são subir o preço aos poucos (começando pelos serviços de diagnóstico e revisão), aumentar as horas produtivas com agenda e orçamento mais rápidos, ou cortar custo fixo. A calculadora mostra quanto falta por mês no seu preço atual.'],
]

const exemplos: Array<[string, number]> = [
  ['Diagnóstico com scanner', 1],
  ['Revisão completa', 2],
  ['Freio (pastilhas e discos)', 1.5],
  ['Troca de embreagem', 5],
]

export default function CalculadoraPrecoHora() {
  useSeoPagina({
    titulo: 'Calculadora de preço da hora da oficina — quanto cobrar de mão de obra | Ofício do Motor',
    descricao: 'Calcule grátis o custo e o preço mínimo da hora de mão de obra da sua oficina de motos ou carros: custos mensais, horas produtivas e margem. Sem cadastro, resultado na hora.',
    caminho: '/calculadora-preco-hora-oficina',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: perguntas.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
    },
  })

  const [campos, setCampos] = useState<Campos>(padrao)

  useEffect(() => {
    try {
      const salvo = localStorage.getItem(CHAVE)
      if (salvo) setCampos({ ...padrao, ...(JSON.parse(salvo) as Partial<Campos>) })
    } catch { /* navegador sem acesso ao armazenamento: segue com o padrão */ }
  }, [])

  useEffect(() => {
    try { localStorage.setItem(CHAVE, JSON.stringify(campos)) } catch { /* idem */ }
  }, [campos])

  const definir = (campo: keyof Campos) => (e: { target: { value: string } }) =>
    setCampos((atuais) => ({ ...atuais, [campo]: e.target.value }))

  const r = useMemo(() => {
    const custos =
      numero(campos.aluguel) + numero(campos.funcionarios) + numero(campos.contas) +
      numero(campos.ferramentas) + numero(campos.impostosFixos) + numero(campos.outros)
    const horasMes = numero(campos.mecanicos) * numero(campos.horasDia) * numero(campos.diasMes)
    const margem = Math.min(numero(campos.margem), 90) / 100
    const imposto = Math.min(numero(campos.impostoServico), 50) / 100
    const divisor = 1 - margem - imposto
    const custoHora = horasMes > 0 ? custos / horasMes : 0
    const precoMinimo = divisor > 0.05 ? custoHora / divisor : 0
    const faturamentoNecessario = divisor > 0.05 ? custos / divisor : 0
    const lucroMes = faturamentoNecessario * margem
    const precoHoje = numero(campos.precoHoje)
    const diferencaHora = precoHoje - precoMinimo
    const impactoMes = diferencaHora * horasMes
    const valorServico = precoMinimo * numero(campos.horasServico)
    return { custos, horasMes, custoHora, precoMinimo, faturamentoNecessario, lucroMes, precoHoje, diferencaHora, impactoMes, valorServico }
  }, [campos])

  const campo = (rotulo: string, chave: keyof Campos, ajuda?: string) => (
    <div className="ib-campo">
      <label htmlFor={`calc-${chave}`}>{rotulo}</label>
      <input id={`calc-${chave}`} inputMode="decimal" value={campos[chave]} onChange={definir(chave)} />
      {ajuda && <small className="ib-campo-ajuda">{ajuda}</small>}
    </div>
  )

  return (
    <MolduraPublica>
      <section className="ib-hero">
        <p className="sp-eyebrow"><span /> FERRAMENTA GRATUITA · SEM CADASTRO</p>
        <h1>Quanto cobrar de <em>mão de obra</em> na oficina?</h1>
        <p className="ib-hero-lead">
          A <strong>calculadora de preço da hora</strong> soma os custos reais da sua oficina, divide pelas horas
          produtivas do mês e mostra o <strong>custo da hora</strong> e o <strong>preço mínimo</strong> que você
          precisa cobrar para sobrar margem. Ajuste os valores para a sua realidade — o resultado muda na hora.
        </p>
        <div className="ib-hero-proof">
          <span><i /> GRÁTIS, SEM CADASTRO</span>
          <span><i /> RESULTADO NA HORA</span>
          <span><i /> MOTO, CARRO OU OS DOIS</span>
        </div>
      </section>

      <section className="ib-ferramenta" aria-label="Calculadora de preço da hora da oficina">
        <div className="ib-grade">
          <form className="ib-form" onSubmit={(e) => e.preventDefault()}>
            <h2>Os números da sua oficina</h2>
            <p className="ib-form-sub">
              Os valores abaixo são um exemplo de oficina pequena — troque pelos seus. Ficam salvos neste navegador;
              nada do que você digitar sai do seu aparelho.
            </p>

            <fieldset className="ib-campo-grupo">
              <legend>Custos mensais (R$)</legend>
              <div className="ib-linha">
                {campo('Aluguel', 'aluguel')}
                {campo('Funcionários (salários + encargos)', 'funcionarios', 'Inclua o seu pró-labore aqui.')}
              </div>
              <div className="ib-linha">
                {campo('Contas (luz, água, internet…)', 'contas')}
                {campo('Ferramentas e manutenção', 'ferramentas')}
              </div>
              <div className="ib-linha">
                {campo('Impostos fixos, contador e taxas', 'impostosFixos')}
                {campo('Outros custos', 'outros')}
              </div>
            </fieldset>

            <fieldset className="ib-campo-grupo">
              <legend>Capacidade produtiva</legend>
              <div className="ib-linha-3">
                {campo('Mecânicos que produzem', 'mecanicos', 'Conte você, se também trabalha nos veículos.')}
                {campo('Horas produtivas por dia', 'horasDia', 'Hora de chave na mão, não de relógio. 5 a 6,5 é o normal.')}
                {campo('Dias trabalhados no mês', 'diasMes')}
              </div>
            </fieldset>

            <fieldset className="ib-campo-grupo">
              <legend>Margem e imposto</legend>
              <div className="ib-linha">
                {campo('Margem desejada sobre o preço (%)', 'margem', 'Entre 25% e 40% é a faixa saudável da mão de obra.')}
                {campo('Imposto sobre o serviço (%)', 'impostoServico', 'No Simples Nacional, costuma ficar perto de 6%.')}
              </div>
              <div className="ib-linha">
                {campo('Quanto você cobra hoje por hora (R$)', 'precoHoje', 'Para comparar com o preço mínimo calculado.')}
                {campo('Horas de um serviço de exemplo', 'horasServico', 'Ex.: uma revisão completa leva umas 2 horas.')}
              </div>
            </fieldset>
          </form>

          <div className="ib-doc-envoltorio">
            <p className="ib-doc-rotulo">RESULTADO</p>
            <div className="ib-resultado" aria-live="polite">
              <p className="ib-resultado-rotulo">Preço mínimo da sua hora de mão de obra</p>
              <p className="ib-resultado-valor">{r.precoMinimo > 0 ? brl.format(r.precoMinimo) : '—'}</p>
              <p className="ib-resultado-sub">
                Cobrando isso, cada hora paga os custos da oficina, o imposto e ainda deixa a margem que você escolheu.
              </p>
              <div className="ib-resultado-linhas">
                <div><span>Custos mensais da oficina</span><b>{brl.format(r.custos)}</b></div>
                <div><span>Horas produtivas no mês</span><b>{num1.format(r.horasMes)} h</b></div>
                <div><span>Custo da hora (antes da margem)</span><b>{r.custoHora > 0 ? brl.format(r.custoHora) : '—'}</b></div>
                <div><span>Faturamento de mão de obra para fechar a conta</span><b>{brl.format(r.faturamentoNecessario)}/mês</b></div>
                <div><span>Lucro estimado nessa margem</span><b>{brl.format(r.lucroMes)}/mês</b></div>
              </div>

              {r.precoHoje > 0 && r.precoMinimo > 0 && (
                r.diferencaHora >= 0 ? (
                  <p className="ib-resultado-alerta ib-resultado-ok">
                    Você cobra {brl.format(r.precoHoje)} por hora — {brl.format(r.diferencaHora)} acima do mínimo.
                    Mantendo as horas produtivas, isso representa cerca de {brl.format(r.impactoMes)} a mais por mês.
                  </p>
                ) : (
                  <p className="ib-resultado-alerta">
                    Atenção: você cobra {brl.format(r.precoHoje)} por hora, mas o mínimo é {brl.format(r.precoMinimo)}.
                    Faltam {brl.format(Math.abs(r.diferencaHora))} em cada hora — cerca de{' '}
                    {brl.format(Math.abs(r.impactoMes))} por mês que a oficina deixa na mesa.
                  </p>
                )
              )}

              <h3 className="ib-resultado-titulo">Exemplos com o seu preço mínimo</h3>
              <div className="ib-resultado-linhas">
                {exemplos.map(([servico, horas]) => (
                  <div key={servico}>
                    <span>{servico} ({num1.format(horas)} h)</span>
                    <b>{brl.format(r.precoMinimo * horas)}</b>
                  </div>
                ))}
                <div className="ib-resultado-destaque">
                  <span>Seu serviço de exemplo ({num1.format(numero(campos.horasServico))} h)</span>
                  <b>{brl.format(r.valorServico)}</b>
                </div>
              </div>
              <p className="ib-resultado-nota">
                Só mão de obra, sem peças. Os tempos são exemplos — cada oficina e cada veículo têm o seu ritmo.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="ib-cta">
        <div>
          <h2>Preço certo, <em>orçamento rápido</em></h2>
          <p>
            Saber o preço da hora é metade do caminho. A outra metade é orçar sem demorar e sem perder o histórico:
            no Ofício do Motor o orçamento vai por link para o cliente aprovar no WhatsApp, a ordem de serviço fica
            salva com o histórico do veículo pela placa e o financeiro se organiza sozinho. Preço fixo por oficina,
            sem cobrança por funcionário.
          </p>
        </div>
        <div className="ib-cta-acoes">
          <Link to="/cadastro" className="sp-button sp-button-primary">Testar tudo grátis por 14 dias <Seta /></Link>
          <small>Sem cartão · Sistema completo liberado no teste</small>
        </div>
      </section>

      <section className="ib-secao">
        <div className="sp-section-kicker"><span>GUIA RÁPIDO</span> PREÇO DA HORA SEM ACHISMO</div>
        <h2>Como calcular o preço da hora <em>da sua oficina</em></h2>
        <div className="ib-texto">
          <p>
            A pergunta “<strong>quanto cobrar de mão de obra</strong>” é a que mais tira o sono de dono de oficina —
            e a resposta não está no preço do concorrente da esquina. Está nos seus custos. A conta tem três passos:
          </p>
          <ul>
            <li><strong>Some os custos do mês.</strong> Aluguel, salários com encargos (incluindo o seu pró-labore), contas, ferramentas, impostos fixos, contador e tudo o que a oficina gasta para existir, tenha carro no elevador ou não.</li>
            <li><strong>Divida pelas horas produtivas.</strong> Não pelas horas de relógio: pelas horas em que o mecânico está de fato produzindo. Dois mecânicos, 6 horas produtivas por dia, 22 dias no mês = 264 horas. É esse número que paga a conta.</li>
            <li><strong>Some margem e imposto por cima do custo.</strong> Preço mínimo = custo da hora ÷ (1 − margem − imposto sobre o serviço). É divisão, não soma: somar 30% em cima do custo deixa margem menor do que você imagina.</li>
          </ul>
          <p>
            <strong>Exemplo completo:</strong> uma oficina pequena com R$ 11.000 de custos mensais (R$ 2.500 de
            aluguel, R$ 6.000 de equipe, R$ 2.500 de contas, ferramentas, impostos e outros) e 264 horas produtivas
            no mês tem custo de <strong>R$ 41,67 por hora</strong>. Com margem de 30% e imposto de 6% sobre o
            serviço, o preço mínimo da hora é R$ 41,67 ÷ 0,64 = <strong>R$ 65,10</strong>. Uma revisão de 2 horas,
            então, precisa custar pelo menos <strong>R$ 130,21</strong> só de mão de obra. Se essa oficina cobra
            R$ 50 por hora “porque o vizinho cobra”, ela perde cerca de R$ 3.987 por mês mesmo trabalhando cheia.
          </p>
          <p>
            Com o preço da hora definido, monte o orçamento separando mão de obra e peças — o{' '}
            <Link to="/modelo-ordem-de-servico">gerador gratuito de ordem de serviço e orçamento</Link> faz isso em
            menos de um minuto. E quando quiser guardar cada serviço com histórico por placa e aprovação por link,
            veja o <Link to="/sistema-para-oficina-de-motos-e-carros">sistema para oficina de motos e carros</Link>{' '}
            ou conheça o <Link to="/">Ofício do Motor</Link> e teste por 14 dias grátis, sem cartão.
          </p>
        </div>
      </section>

      <section className="ib-faq">
        <div className="sp-section-kicker"><span>PERGUNTAS FREQUENTES</span> CALCULADORA DA HORA</div>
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
