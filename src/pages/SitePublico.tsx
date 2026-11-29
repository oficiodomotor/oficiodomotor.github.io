import { useState } from 'react'
import { Link } from 'react-router-dom'
import './site-publico.css'

const recursos = [
  { numero: '01', titulo: 'Clientes e veículos', texto: 'Cadastre clientes, motos e carros. Encontre qualquer cadastro pelo nome ou pela placa.', detalhe: 'Relacionamento' },
  { numero: '02', titulo: 'Ordens de serviço', texto: 'Acompanhe cada serviço, do orçamento até a entrega do veículo.', detalhe: 'Operação' },
  { numero: '03', titulo: 'Orçamentos por link', texto: 'Envie o orçamento pelo WhatsApp. O cliente consulta e responde sem criar uma conta.', detalhe: 'Atendimento' },
  { numero: '04', titulo: 'Catálogo de serviços', texto: 'Salve os serviços mais usados e monte novos orçamentos com menos etapas.', detalhe: 'Produtividade' },
  { numero: '05', titulo: 'Peças e estoque', texto: 'Acompanhe as peças disponíveis e o que foi usado em cada serviço.', detalhe: 'Estoque' },
  { numero: '06', titulo: 'Financeiro e lembretes', texto: 'Veja o que tem a receber e organize os próximos contatos com seus clientes.', detalhe: 'Gestão' },
]

const duvidas = [
  ['O sistema serve para oficina de motos e carros?', 'Sim. No cadastro, você escolhe se atende motos, carros ou os dois. Os veículos e o catálogo se adaptam ao tipo de atendimento da oficina.'],
  ['Meu cliente precisa criar uma conta para ver o orçamento?', 'Não. Você envia o link pelo WhatsApp. O cliente consulta os itens e o total e pode aprovar ou recusar sem criar uma conta.'],
  ['Posso acessar pelo celular e pelo computador?', 'Sim. O sistema funciona pelo navegador e também conta com aplicativo para Android e versão para computador.'],
  ['Posso cadastrar funcionários para acessar a oficina?', 'No momento, o acesso está disponível pela conta responsável da oficina. O convite de funcionários está temporariamente indisponível enquanto a função é reconstruída com permissões individuais e mais segurança.'],
  ['Como funciona o teste grátis?', 'Escolha um plano, crie sua conta e confirme seu e-mail. Os sete dias começam no primeiro acesso depois da confirmação. Não pedimos cartão nem pagamento antecipado.'],
  ['O que muda entre os planos?', 'O Básico reúne clientes, veículos, ordens de serviço, orçamentos e catálogo. O Completo inclui também controle de peças e estoque, lembretes e financeiro.'],
  ['Posso mudar de plano depois?', 'Sim. Você pode solicitar a mudança pelo suporte, dentro do próprio sistema. A equipe orienta sobre os recursos e as condições.'],
  ['Quais são os preços dos planos?', 'A mensalidade é por oficina: R$ 49,90 no Básico e R$ 79,90 no Completo.'],
]

const navegacao = [
  ['#visao', 'Benefícios'],
  ['#como-funciona', 'Como funciona'],
  ['#recursos', 'Recursos'],
  ['#planos', 'Planos'],
  ['#duvidas', 'Perguntas'],
]

function Seta() {
  return <span aria-hidden="true" className="sp-arrow">↗</span>
}

export default function SitePublico() {
  const [menuAberto, setMenuAberto] = useState(false)
  const fecharMenu = () => setMenuAberto(false)

  return (
    <div className="site-publico">
      <header className="sp-header">
        <a href="#inicio" className="sp-brand" aria-label="Ofício do Motor — início" onClick={fecharMenu}>
          <img className="sp-brand-mark" src="/marca-oficio.svg" alt="" />
          <span className="sp-brand-copy"><strong>OFÍCIO DO MOTOR</strong><small>GESTÃO PARA OFICINAS</small></span>
        </a>
        <nav id="sp-site-nav" className={`sp-nav ${menuAberto ? 'is-open' : ''}`} aria-label="Navegação principal">
          {navegacao.map(([href, label]) => <a href={href} key={href} onClick={fecharMenu}>{label}</a>)}
        </nav>
        <div className="sp-header-actions">
          <button type="button" className="sp-menu-toggle" aria-label={menuAberto ? 'Fechar menu' : 'Abrir menu'} aria-expanded={menuAberto} aria-controls="sp-site-nav" onClick={() => setMenuAberto((v) => !v)}>
            <span /><span /><span />
          </button>
          <Link to="/cadastro" className="sp-header-trial">Teste grátis <Seta /></Link>
          <Link to="/entrar" className="sp-header-cta" aria-label="Já sou cliente? Entrar">Entrar</Link>
        </div>
      </header>

      <main>
        <section id="inicio" className="sp-hero">
          <img className="sp-hero-photo" src="https://images.unsplash.com/photo-1756575527484-2839c593ed84?auto=format&fit=crop&w=2400&q=85" alt="Mecânico trabalhando em uma oficina automotiva com iluminação cinematográfica" fetchPriority="high" />
          <div className="sp-hero-shade" />
          <div className="sp-hero-grain" aria-hidden="true" />
          <div className="sp-hero-content">
            <p className="sp-eyebrow"><span /> GESTÃO FEITA PARA A ROTINA DA OFICINA</p>
            <h1>Sua oficina em ordem.<br /><em>Seu dia mais leve.</em></h1>
            <p className="sp-hero-lead">Organize clientes, veículos, orçamentos e serviços em um só lugar. <strong>Experimente por 7 dias grátis</strong> e veja como funciona na rotina da sua oficina.</p>
            <div className="sp-hero-actions">
              <Link to="/cadastro" className="sp-button sp-button-primary">Começar teste grátis de 7 dias <Seta /></Link>
              <a href="#planos" className="sp-button sp-button-ghost">Ver planos</a>
            </div>
            <div className="sp-hero-trial-proof"><span>7 DIAS GRÁTIS</span><i /> <span>SEM CARTÃO</span><i /> <span>SEM PAGAMENTO ANTECIPADO</span></div>
          </div>
          <div className="sp-hero-side-note"><span className="sp-side-line" /> FEITO PARA QUEM CUIDA DE VEÍCULOS</div>
        </section>

        <section className="sp-video-section" aria-labelledby="sp-video-title">
          <div className="sp-video-inner">
            <div className="sp-section-kicker"><span>CONHEÇA O SISTEMA</span> POR DENTRO DO OFÍCIO DO MOTOR</div>
            <div className="sp-video-heading">
              <h2 id="sp-video-title">Veja o Ofício do Motor em ação.</h2>
              <p>Veja como organizar a oficina, acompanhar os serviços e guardar as informações de cada cliente e veículo.</p>
            </div>
            <div className="sp-video-frame">
              <video controls preload="none" playsInline poster="/videos/oficio-do-motor-poster.jpg" aria-label="Vídeo de apresentação do sistema Ofício do Motor">
                <source src="/videos/oficio-do-motor-web.mp4" type="video/mp4" />
                Seu navegador não conseguiu reproduzir este vídeo. Atualize o navegador ou tente novamente.
              </video>
            </div>
            <div className="sp-video-cta">
              <span>PRONTO PARA ORGANIZAR SUA OFICINA?</span>
              <Link to="/cadastro" className="sp-button sp-button-primary">Começar teste grátis de 7 dias <Seta /></Link>
            </div>
          </div>
        </section>

        <section className="sp-intro" id="visao">
          <div className="sp-section-kicker"><span>01</span> INFORMAÇÃO NO LUGAR CERTO</div>
          <div className="sp-intro-grid">
            <h2>Saiba o que está acontecendo.<br /><em>Sem perder tempo procurando.</em></h2>
            <div className="sp-intro-copy"><p>Na correria da oficina, uma informação perdida pode atrasar o serviço. Por isso, clientes, veículos, orçamentos e serviços ficam reunidos em um só lugar.</p><p>Consulte o histórico, veja o que já foi combinado e acompanhe o que falta fazer. As informações ficam reunidas para facilitar o acompanhamento.</p><a className="sp-text-link" href="#como-funciona">Entenda o passo a passo <Seta /></a></div>
          </div>
        </section>

        <section id="como-funciona" className="sp-flow">
          <div className="sp-section-kicker"><span>02</span> DO PRIMEIRO CONTATO À ENTREGA</div>
          <div className="sp-flow-heading"><h2>Um caminho claro,<br /><em>do início ao fim.</em></h2><p>Registre o atendimento, monte o orçamento e acompanhe cada etapa. Assim, fica mais fácil saber qual é o próximo passo.</p></div>
          <div className="sp-flow-grid">
            <article className="sp-flow-card"><span>01</span><div className="sp-flow-icon" aria-hidden="true">⌕</div><h3>Registre o cliente e o veículo</h3><p>Cadastre os dados uma vez e encontre o histórico pelo nome ou pela placa.</p><small>CLIENTES · VEÍCULOS</small></article>
            <article className="sp-flow-card"><span>02</span><div className="sp-flow-icon" aria-hidden="true">▤</div><h3>Anote o que precisa ser feito</h3><p>Registre o que será feito e o preço. Depois, acompanhe cada etapa até a entrega.</p><small>ORÇAMENTO · EXECUÇÃO</small></article>
            <article className="sp-flow-card"><span>03</span><div className="sp-flow-icon" aria-hidden="true">↗</div><h3>Compartilhe com o cliente</h3><p>Compartilhe o link pelo WhatsApp. O cliente confere o orçamento e responde sem criar conta.</p><small>APROVAÇÃO · ENTREGA</small></article>
          </div>
          <div className="sp-flow-foot"><span>UM ATENDIMENTO, DO COMEÇO AO FIM.</span></div>
        </section>

        <section className="sp-editorial">
          <div className="sp-editorial-photo"><img src="https://images.unsplash.com/photo-1636761358757-0a616eb9e17e?auto=format&fit=crop&w=1800&q=85" alt="Detalhe realista de mecânico trabalhando em uma motocicleta" loading="lazy" /><span className="sp-photo-caption">A ROTINA REAL DA OFICINA, COM MAIS CONTROLE.</span></div>
          <div className="sp-editorial-copy"><div className="sp-section-kicker"><span>03</span> MENOS PAPELADA NO DIA A DIA</div><h2>Mais clareza para tocar a oficina.<br /><em>Menos tempo procurando informação.</em></h2><p>Encontre os dados do cliente, o histórico do veículo e o que foi combinado para cada serviço. Tudo fica registrado para você não depender de papéis, cadernos ou conversas antigas.</p><div className="sp-proof-list"><div><b>01</b><span>O histórico de cada cliente e veículo</span></div><div><b>02</b><span>Cada serviço no seu lugar</span></div><div><b>03</b><span>Orçamentos para enviar pelo WhatsApp</span></div></div></div>
        </section>

        <section className="sp-trust-strip" aria-label="Destaques do Ofício do Motor">
          <div><b>SEM CONTA PARA O CLIENTE</b><span>O orçamento abre pelo link.</span></div>
          <div><b>HISTÓRICO POR PLACA</b><span>Encontre o atendimento do veículo.</span></div>
          <div><b>ANDAMENTO DO SERVIÇO</b><span>Saiba o que já foi feito e o que falta.</span></div>
          <div><b>SUPORTE NO SISTEMA</b><span>Envie dúvidas e acompanhe respostas.</span></div>
        </section>

        <section id="recursos" className="sp-features">
          <div className="sp-section-kicker"><span>04</span> FERRAMENTAS PARA O TRABALHO DE TODO DIA</div>
          <div className="sp-section-heading"><h2>O essencial para cuidar<br /><em>de cada atendimento.</em></h2><p>Recursos práticos para acompanhar clientes, serviços, peças e o financeiro da oficina.</p></div>
          <div className="sp-feature-grid">
            {recursos.map((r) => <article className="sp-feature" key={r.numero}><div className="sp-feature-top"><span>{r.numero}</span><small>{r.detalhe}</small></div><h3>{r.titulo}</h3><p>{r.texto}</p><div className="sp-feature-rule" /></article>)}
          </div>
          <div className="sp-feature-bottom"><span>TUDO JUNTO, SEM COMPLICAÇÃO.</span><a href="#planos">Compare os planos <Seta /></a></div>
        </section>

        <section className="sp-photo-break" aria-label="Oficina com carro e motocicleta">
          <img src="https://images.unsplash.com/photo-1676018366904-c083ed678e60?auto=format&fit=crop&w=2200&q=85" alt="Profissional trabalhando em uma oficina de veículos" loading="lazy" />
          <div className="sp-photo-break-overlay" />
          <div className="sp-photo-break-copy"><span>OFÍCIO DO MOTOR / FILOSOFIA</span><p>O trabalho é artesanal.<br /><em>A organização pode ser extraordinária.</em></p></div>
        </section>

        <section id="planos" className="sp-pricing">
          <div className="sp-section-kicker"><span>05</span> PLANOS SIMPLES, SEM SURPRESA</div>
          <div className="sp-section-heading"><h2>Comece pelo essencial.<br /><em>Amplie quando precisar.</em></h2><p>Escolha o plano que combina com a sua rotina. Os planos têm mensalidade fixa por oficina.</p></div>
          <div className="sp-plan-grid">
            <article className="sp-plan"><div className="sp-plan-label">ESSENCIAL</div><h3>Básico</h3><p className="sp-plan-price">R$ 49,90 <small>/ mês</small></p><p className="sp-plan-desc">Para organizar clientes, veículos e serviços.</p><ul><li>Cadastro de clientes e veículos</li><li>Ordens de serviço</li><li>Orçamentos por link</li><li>Catálogo de serviços</li></ul><Link to="/cadastro?plano=basico" className="sp-button sp-button-outline">Testar o Básico por 7 dias <Seta /></Link></article>
            <article className="sp-plan sp-plan-featured"><div className="sp-plan-label">GESTÃO AMPLIADA</div><h3>Completo</h3><p className="sp-plan-price">R$ 79,90 <small>/ mês</small></p><p className="sp-plan-desc">Para acompanhar também o estoque, os lembretes e o financeiro.</p><ul><li>Tudo do plano Básico</li><li>Controle de peças e estoque</li><li>Lembretes de manutenção</li><li>Controle financeiro</li><li>Fotos nas ordens de serviço</li></ul><Link to="/cadastro?plano=completo" className="sp-button sp-button-primary">Testar o Completo por 7 dias <Seta /></Link></article>
          </div>
          <p className="sp-pricing-note">Use o plano escolhido por sete dias, sem cartão e sem pagamento antecipado. O teste começa depois que você confirma o e-mail e faz o primeiro acesso. Ao final, você decide se quer continuar com a assinatura mensal.</p>
          <div className="sp-start-panel"><div><span>COMECE SEM COMPROMISSO</span><h3>Conheça o sistema por 7 dias.</h3><p>Escolha um plano e use os recursos na rotina da sua oficina. Não pedimos cartão nem pagamento antecipado.</p></div><Link to="/cadastro" className="sp-button sp-button-primary">Criar minha conta <Seta /></Link></div>
        </section>

        <section id="duvidas" className="sp-faq">
          <div className="sp-section-kicker"><span>06</span> PERGUNTAS FREQUENTES</div>
          <div className="sp-faq-grid"><h2>Respostas claras<br /><em>para decidir com calma.</em></h2><div className="sp-faq-list">{duvidas.map(([q, a]) => <details key={q}><summary>{q}<span>＋</span></summary><p>{a}</p></details>)}</div></div>
        </section>


        <section className="sp-final">
          <img src="https://images.unsplash.com/photo-1756575527484-2839c593ed84?auto=format&fit=crop&w=2200&q=85" alt="" loading="lazy" />
          <div className="sp-final-overlay" />
          <div className="sp-final-content"><div className="sp-section-kicker"><span>07</span> SUA OFICINA PODE FICAR MAIS ORGANIZADA</div><h2>Cuide dos serviços.<br /><em>Deixe o controle com o sistema.</em></h2><p>Experimente por sete dias, sem cartão e sem pagamento antecipado. Veja como o sistema funciona na rotina da sua oficina.</p><div className="sp-hero-actions"><Link to="/cadastro" className="sp-button sp-button-primary">Começar teste grátis de 7 dias <Seta /></Link><Link to="/entrar" className="sp-button sp-button-ghost">Já sou cliente · Entrar <Seta /></Link></div></div>
        </section>
      </main>

      <footer className="sp-footer"><a href="#inicio" className="sp-brand" aria-label="Ofício do Motor — início"><img className="sp-brand-mark" src="/marca-oficio.svg" alt="" /><span className="sp-brand-copy"><strong>OFÍCIO DO MOTOR</strong><small>GESTÃO PARA OFICINAS</small></span></a><p>© {new Date().getFullYear()} Ofício do Motor. Organização simples para acompanhar cada serviço, do começo à entrega.</p><a href="#inicio">VOLTAR AO TOPO ↑</a></footer>
    </div>
  )
}
