import { Link } from 'react-router-dom'
import MolduraPublica, { Seta } from './MolduraPublica'
import { useSeoPagina } from './seoPublico'

const dores = [
  ['01', 'Orçamento perdido no WhatsApp', 'O cliente pede preço, você responde no meio da correria e a conversa some. No Ofício do Motor, o orçamento vai por link: o cliente vê os itens, aprova ou recusa sem criar conta, e tudo fica registrado na ordem de serviço.'],
  ['02', 'Caderno que não acha nada', '“Quanto foi a última revisão dessa moto?” Se a resposta depende de folhear caderno, o histórico está te custando tempo. Aqui, cada veículo tem histórico completo, buscável pela placa em segundos.'],
  ['03', 'Peça sem controle, dinheiro vazando', 'Peça que sai da prateleira sem registro é prejuízo silencioso. No plano Completo, as peças usadas entram na OS, o estoque baixa e o financeiro mostra o que entrou e o que saiu.'],
]

const recursos = [
  ['Ordens de serviço digitais', 'Do orçamento à entrega, com andamento, itens de serviço e peças separados e fotos do veículo (Completo).'],
  ['Orçamento por link', 'Envie pelo WhatsApp; o cliente aprova ou recusa sem cadastro e sem baixar aplicativo.'],
  ['Histórico por placa', 'Clientes, motos e carros cadastrados uma vez e encontrados pelo nome ou pela placa.'],
  ['Peças e estoque', 'Controle do que tem na prateleira e do que foi usado em cada serviço (Completo).'],
  ['Financeiro e lembretes', 'Entradas, saídas e o momento certo de chamar o cliente de volta para a revisão (Completo).'],
  ['Nota fiscal na OS', 'NFS-e da mão de obra e NF-e das peças direto da ordem de serviço entregue, com XML e PDF guardados (Completo, com certificado A1).'],
]

const perguntas: Array<[string, string]> = [
  ['O sistema serve só para oficina de motos?', 'Não. Ele foi feito para oficina de motos, de carros ou dos dois ao mesmo tempo. No cadastro você escolhe o tipo de atendimento e o catálogo de serviços se adapta. Quem atende moto e carro não precisa de dois sistemas.'],
  ['Quanto custa por funcionário?', 'Nada a mais. O preço é fixo por oficina: R$ 49,90/mês no Básico e R$ 79,90/mês no Completo, sem cobrança por cada funcionário que acessa e sem cobrança por ordem de serviço. Cada funcionário vê só as ordens atribuídas a ele; financeiro e configurações ficam com o dono.'],
  ['Preciso de cartão para testar?', 'Não. O teste é de 14 dias grátis, sem cartão e sem pagamento antecipado. Você confirma o e-mail e usa o sistema completo na rotina real da oficina. A escolha do plano fica para o fim.'],
  ['Funciona no celular?', 'Sim, pelo navegador do celular ou do computador, e há aplicativo Android. A oficina inteira trabalha do aparelho que já tem.'],
  ['E se eu ainda faço ordem de serviço no papel?', 'Comece pelo nosso gerador gratuito de ordem de serviço: preenche, imprime ou salva em PDF, sem cadastro. Quando quiser guardar histórico e mandar orçamento por link, o teste de 14 dias está a um clique.'],
]

export default function SistemaOficinaMotosCarros() {
  useSeoPagina({
    titulo: 'Sistema para oficina de motos e carros — preço fixo | Ofício do Motor',
    descricao: 'Sistema para oficina de motos e carros com OS digital, orçamento por link, histórico por placa, peças, financeiro e nota fiscal. Preço fixo por oficina: R$ 49,90 ou R$ 79,90/mês, sem cobrança por funcionário. Teste o sistema completo por 14 dias grátis, sem cartão.',
    caminho: '/sistema-para-oficina-de-motos-e-carros',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: perguntas.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
    },
  })

  return (
    <MolduraPublica>
      <section className="ib-hero">
        <p className="sp-eyebrow"><span /> MOTO E CARRO, NO MESMO SISTEMA</p>
        <h1>Sistema para oficina <em>de motos e carros</em></h1>
        <p className="ib-hero-lead">
          Ordens de serviço, orçamento por link, histórico por placa, peças, financeiro e nota fiscal — com{' '}
          <strong>preço fixo por oficina</strong>, sem cobrança por cada funcionário que acessa. Feito para quem
          atende moto, carro ou os dois e não quer pagar preço de sistema grande.
        </p>
        <div className="sp-hero-actions">
          <Link to="/cadastro" className="sp-button sp-button-primary">Testar tudo grátis por 14 dias, sem cartão <Seta /></Link>
          <Link to="/modelo-ordem-de-servico" className="sp-button sp-button-ghost">Usar o gerador de OS grátis</Link>
        </div>
        <div className="ib-hero-proof">
          <span><i /> PLANOS SÓ DEPOIS DO TESTE</span>
          <span><i /> A PARTIR DE R$ 49,90/MÊS</span>
          <span><i /> SEM COBRANÇA POR FUNCIONÁRIO</span>
        </div>
      </section>

      <section className="ib-secao">
        <div className="sp-section-kicker"><span>01</span> AS DORES DE QUEM VIVE DE OFICINA</div>
        <h2>Você reconhece <em>alguma dessas?</em></h2>
        <div className="ib-dores">
          {dores.map(([numero, titulo, texto]) => (
            <article className="ib-dor" key={numero}>
              <span>{numero}</span>
              <h3>{titulo}</h3>
              <p>{texto}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="ib-secao ib-secao-clara">
        <div className="sp-section-kicker"><span>02</span> O QUE O SISTEMA FAZ</div>
        <h2>Tudo do atendimento, <em>num lugar só</em></h2>
        <div className="sp-feature-grid" style={{ marginTop: 44 }}>
          {recursos.map(([titulo, texto], i) => (
            <article className="sp-feature" key={titulo}>
              <div className="sp-feature-top"><span>{String(i + 1).padStart(2, '0')}</span></div>
              <h3>{titulo}</h3>
              <p>{texto}</p>
              <div className="sp-feature-rule" />
            </article>
          ))}
        </div>
      </section>

      <section className="ib-secao">
        <div className="sp-section-kicker"><span>03</span> PREÇO ABERTO, SEM LETRA MIÚDA</div>
        <h2>Quanto custa um sistema de oficina? <em>Compare.</em></h2>
        <div className="ib-texto">
          <p>
            A maioria dos sistemas para oficina mecânica cobra entre <strong>R$ 97 e R$ 694 por mês</strong>, e vários
            escondem o preço atrás de “fale com um consultor”. O Ofício do Motor publica o preço na página e cobra{' '}
            <strong>fixo por oficina</strong>: sua equipe inteira acessa sem a mensalidade subir.
          </p>
        </div>
        <div className="ib-tabela-rolagem">
          <table className="ib-comparativo">
            <thead>
              <tr><th>Sistema</th><th>Preço mensal publicado</th><th>Observação</th></tr>
            </thead>
            <tbody>
              <tr className="ib-destaque">
                <td>Ofício do Motor — Básico</td>
                <td className="ib-preco">R$ 49,90</td>
                <td>Clientes, veículos, OS, orçamento por link e catálogo. Preço fixo por oficina, sem cobrança por funcionário. Teste completo de 14 dias sem cartão.</td>
              </tr>
              <tr className="ib-destaque">
                <td>Ofício do Motor — Completo</td>
                <td className="ib-preco">R$ 79,90</td>
                <td>Tudo do Básico + peças/estoque, financeiro, lembretes, fotos na OS e nota fiscal direto da OS.</td>
              </tr>
              <tr>
                <td>Sistemas de oficina de entrada</td>
                <td>Faixa de R$ 97 a R$ 150</td>
                <td>Planos iniciais de sistemas conhecidos do mercado, em geral com limites de usuários ou de ordens de serviço nos planos mais baratos.</td>
              </tr>
              <tr>
                <td>Sistemas completos / ERPs do setor</td>
                <td>Faixa de R$ 150 a R$ 694</td>
                <td>Plataformas maiores, voltadas a oficinas grandes e redes, com implantação e módulos vendidos à parte.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="ib-fonte">
          Faixas de mercado levantadas em dezembro de 2026 nas páginas públicas de preços de sistemas para oficina
          mecânica no Brasil (planos mensais publicados; valores podem mudar e alguns fornecedores não divulgam preço).
          Não comparamos recurso a recurso: sistemas maiores têm módulos que o Ofício do Motor não tem. A comparação
          honesta é esta: se a sua oficina precisa de OS, orçamento, histórico, peças, financeiro e nota fiscal sem
          pagar preço de ERP, aqui custa R$ 49,90 ou R$ 79,90 fixos.
        </p>
        <div className="sp-hero-actions">
          <Link to="/cadastro" className="sp-button sp-button-primary">Começar o teste de 14 dias <Seta /></Link>
          <Link to="/" className="sp-button sp-button-ghost">Ver a página completa do sistema</Link>
        </div>
      </section>

      <section className="ib-cta">
        <div>
          <h2>Ainda no papel? <em>Comece grátis.</em></h2>
          <p>
            Use o gerador gratuito de ordem de serviço e orçamento: preenche no celular, imprime ou salva em PDF e
            manda para o cliente. Sem cadastro. Quando o papel começar a atrapalhar, o sistema já está aqui.
          </p>
        </div>
        <div className="ib-cta-acoes">
          <Link to="/modelo-ordem-de-servico" className="sp-button sp-button-primary">Abrir o gerador de OS grátis <Seta /></Link>
          <small>Sem cadastro · Imprime ou salva em PDF</small>
        </div>
      </section>

      <section className="ib-faq">
        <div className="sp-section-kicker"><span>PERGUNTAS FREQUENTES</span> SISTEMA PARA OFICINA</div>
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
