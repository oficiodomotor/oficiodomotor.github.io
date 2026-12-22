import { useEffect, useLayoutEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { linkWhatsAppComercial } from '../lib/comercial'
import { URL_APK_ANDROID } from '../lib/urlSite'
import TourGuiado from './TourGuiado'
import './site-publico.css'

const recursos = [
  { numero: '01', titulo: 'Clientes e veículos', texto: 'Cadastre clientes, motos e carros. Encontre qualquer cadastro pelo nome ou pela placa.', detalhe: 'Relacionamento' },
  { numero: '02', titulo: 'Ordens de serviço', texto: 'Acompanhe cada serviço, do orçamento até a entrega do veículo.', detalhe: 'Operação' },
  { numero: '03', titulo: 'Orçamentos por link', texto: 'Envie o orçamento pelo WhatsApp. O cliente consulta e responde sem criar uma conta.', detalhe: 'Atendimento' },
  { numero: '04', titulo: 'Catálogo de serviços', texto: 'Deixe os serviços que você mais usa salvos e monte novos orçamentos sem começar do zero.', detalhe: 'Produtividade' },
  { numero: '05', titulo: 'Peças e estoque', texto: 'Saiba o que tem disponível e registre as peças usadas em cada ordem de serviço.', detalhe: 'Estoque' },
  { numero: '06', titulo: 'Financeiro e lembretes', texto: 'Confira o que entrou, o que saiu e quando vale chamar um cliente de volta.', detalhe: 'Gestão' },
]

const duvidas = [
  ['O sistema serve para oficina de motos e carros?', 'Sim. No cadastro, você escolhe se atende motos, carros ou os dois. Os veículos e o catálogo se adaptam ao tipo de atendimento da oficina.'],
  ['Meu cliente precisa criar uma conta para ver o orçamento?', 'Não precisa. É só mandar o link pelo WhatsApp. O cliente vê os itens e o total e pode aprovar ou recusar o orçamento sem fazer cadastro.'],
  ['Posso acessar pelo celular e pelo computador?', 'Sim. Você pode abrir o sistema pelo navegador, no celular ou no computador. Também há aplicativo para Android, com download disponível nesta página.'],
  ['Posso cadastrar funcionários para acessar a oficina?', 'Sim. O responsável cadastra cada funcionário com um nome de usuário e fornece um código temporário como primeira senha. No primeiro acesso, a pessoa cria sua própria senha. Se esquecer, o dono gera um novo código. Cada funcionário acompanha somente as ordens atribuídas; o Financeiro e as configurações continuam exclusivos do responsável.'],
  ['Como funciona o teste grátis?', 'Crie sua conta e confirme seu e-mail. Os quatorze dias começam no primeiro acesso depois da confirmação, com o sistema completo liberado. Você só escolhe entre Básico e Completo no fim. Não pedimos cartão nem pagamento antecipado.'],
  ['O que muda entre os planos?', 'O Básico reúne clientes, veículos, ordens de serviço, orçamentos e catálogo. O Completo inclui também controle de peças e estoque, lembretes, financeiro e nota fiscal direto da ordem de serviço.'],
  ['Como funciona a nota fiscal no sistema?', 'Na ordem de serviço entregue, o dono emite a NFS-e da mão de obra e a NF-e das peças, cada uma separada, como manda a regra fiscal. A emissão é direta no Gov e na SEFAZ, e o XML e o PDF ficam guardados na própria ordem de serviço.'],
  ['O que minha oficina precisa para emitir nota fiscal?', 'CNPJ e certificado digital A1 da oficina. Para a NF-e das peças, também é preciso inscrição estadual e credenciamento para emitir no seu estado. A emissão fica disponível para o dono da oficina no plano Completo.'],
  ['Posso mudar de plano depois?', 'Sim, direto no sistema, sem depender do suporte. Nas configurações, você gera a cobrança Pix do plano desejado e a troca passa a valer após a confirmação do pagamento. A cobrança é mensal via Pix, sem débito automático.'],
  ['Quais são os preços dos planos?', 'A mensalidade é fixa por oficina: R$ 49,90 no Básico e R$ 79,90 no Completo. Não é cobrada por cada funcionário que acessa, nem por ordem de serviço.'],
]

const navegacao = [
  ['#visao', 'Benefícios'],
  ['#como-funciona', 'Como funciona'],
  ['#tour', 'Tour guiado'],
  ['#recursos', 'Recursos'],
  ['#nota-fiscal', 'Nota fiscal'],
  ['#planos', 'Planos'],
  ['#acesso-e-contato', 'Acesso e contato'],
  ['#duvidas', 'Perguntas'],
]

function Seta() {
  return <span aria-hidden="true" className="sp-arrow">↗</span>
}

export default function SitePublico() {
  const [menuAberto, setMenuAberto] = useState(false)

  useLayoutEffect(() => {
    document.body.classList.add('site-publico-estatico')
    return () => document.body.classList.remove('site-publico-estatico')
  }, [])

  const fecharMenu = () => setMenuAberto(false)

  useEffect(() => {
    const els = document.querySelectorAll('[data-reveal]')
    if (!('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('is-visible')); return }
    const io = new IntersectionObserver((entries) => entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-visible'); io.unobserve(e.target) } }), { threshold: 0.12, rootMargin: '0px 0px -6% 0px' })
    els.forEach((e) => io.observe(e)); return () => io.disconnect()
  }, [])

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
        <section data-reveal id="inicio" className="sp-hero">
          <img className="sp-hero-photo" src="/img/premium-hero.jpg" alt="Mecânico trabalhando em uma oficina automotiva com iluminação cinematográfica" fetchPriority="high" />
          <div className="sp-hero-shade" />
          <div className="sp-hero-grain" aria-hidden="true" />
          <div className="sp-hero-content">
            <p className="sp-eyebrow"><span /> PARA OFICINAS DE MOTO E CARRO</p>
            <h1>Sua oficina em ordem.<br /><em>Seu dia mais leve.</em></h1>
            <p className="sp-hero-lead">Clientes, veículos, orçamentos por link e ordens de serviço no mesmo lugar, com <strong>mensalidade fixa por oficina</strong> — sem cobrança por cada funcionário que acessa, nem por ordem de serviço. <strong>Use o sistema completo por 14 dias grátis</strong>, sem cartão.</p>
            <div className="sp-hero-actions">
              <Link to="/cadastro" className="sp-button sp-button-primary">Testar tudo grátis por 14 dias <Seta /></Link>
              <a href="#planos" className="sp-button sp-button-ghost">Ver planos</a>
            </div>
            <div className="sp-hero-trial-proof"><span>14 DIAS GRÁTIS</span><i /> <span>SEM CARTÃO</span><i /> <span>PREÇO FIXO POR OFICINA</span></div>
          </div>
          <div className="sp-hero-side-note"><span className="sp-side-line" /> MOTO E CARRO, NO MESMO SISTEMA</div>
        </section>

        <section data-reveal className="sp-video-section" aria-labelledby="sp-video-title">
          <div className="sp-video-inner">
            <div className="sp-section-kicker"><span>CONHEÇA O SISTEMA</span> POR DENTRO DO OFÍCIO DO MOTOR</div>
            <div className="sp-video-heading">
              <h2 id="sp-video-title">Dê uma olhada em como funciona.</h2>
              <p>Em menos de um minuto, você vê a oficina organizada: ordem de serviço, orçamento por link, peças, financeiro e nota fiscal direto da OS.</p>
            </div>
            <div className="sp-video-frame">
              <video controls preload="none" playsInline poster="/videos/oficio-do-motor-premium-2026-poster.jpg" aria-label="Vídeo de apresentação do sistema Ofício do Motor">
                <source src="/videos/oficio-do-motor-premium-2026.mp4" type="video/mp4" />
                Seu navegador não conseguiu reproduzir este vídeo. Atualize o navegador ou tente novamente.
              </video>
            </div>
            <div className="sp-video-cta">
              <span>PRONTO PARA ORGANIZAR SUA OFICINA?</span>
              <Link to="/cadastro" className="sp-button sp-button-primary">Testar tudo grátis por 14 dias <Seta /></Link>
            </div>
          </div>
        </section>

        <section data-reveal className="sp-intro" id="visao">
          <div className="sp-section-kicker"><span>01</span> INFORMAÇÃO NO LUGAR CERTO</div>
          <div className="sp-intro-grid">
            <h2>Encontre tudo sem perder tempo.<br /><em>Da entrada à entrega.</em></h2>
            <div className="sp-intro-copy"><p>Na correria, é fácil perder uma anotação ou esquecer onde ficou uma conversa. Aqui, os dados dos clientes, dos veículos e dos serviços ficam juntos, fáceis de encontrar.</p><p>Quando precisar, é só abrir o cadastro para conferir o histórico, ver o que já foi combinado e saber o que ainda falta.</p><a className="sp-text-link" href="#como-funciona">Entenda o passo a passo <Seta /></a></div>
          </div>
        </section>

        <TourGuiado />

        <section data-reveal id="como-funciona" className="sp-flow">
          <div className="sp-section-kicker"><span>02</span> DO PRIMEIRO CONTATO À ENTREGA</div>
          <div className="sp-flow-heading"><h2>Do primeiro contato<br /><em>até a entrega.</em></h2><p>Registre quem chegou, anote o serviço, envie o orçamento e acompanhe o andamento. Sem complicar o que já faz parte do seu dia.</p></div>
          <div className="sp-flow-grid">
            <article data-reveal className="sp-flow-card"><span>01</span><img className="sp-flow-card-image" src="/img/premium-hero.jpg" alt="Mecânico trabalhando em uma motocicleta dentro da oficina" loading="lazy" decoding="async" /><h3>Comece pelo cliente e pelo veículo</h3><p>Cadastre os dados uma vez e encontre o histórico pelo nome ou pela placa.</p><small>CLIENTES · VEÍCULOS</small></article>
            <article data-reveal className="sp-flow-card"><span>02</span><img className="sp-flow-card-image" src="/img/premium-estoque.jpg" alt="Mecânico trabalhando no motor de um carro em uma oficina" loading="lazy" decoding="async" /><h3>Registre o serviço</h3><p>Descreva o que precisa ser feito, informe os valores e atualize o andamento até a entrega.</p><small>ORÇAMENTO · EXECUÇÃO</small></article>
            <article data-reveal className="sp-flow-card"><span>03</span><img className="sp-flow-card-image" src="/img/premium-orcamento.jpg" alt="Mecânico consultando o celular ao lado de um carro no elevador" loading="lazy" decoding="async" /><h3>Envie o orçamento</h3><p>Mande o link pelo WhatsApp. O cliente confere os itens e pode aprovar ou recusar, sem criar uma conta.</p><small>APROVAÇÃO · ENTREGA</small></article>
          </div>
          <div className="sp-flow-foot"><span>UM ATENDIMENTO, DO COMEÇO AO FIM.</span></div>
        </section>

        <section data-reveal className="sp-editorial">
          <div className="sp-editorial-photo"><img src="/img/premium-orcamento.jpg" alt="Detalhe realista de mecânico trabalhando em uma motocicleta" loading="lazy" /><span className="sp-photo-caption">SEU TRABALHO MERECE UMA ROTINA MAIS ORGANIZADA.</span></div>
          <div className="sp-editorial-copy"><div className="sp-section-kicker"><span>03</span> MENOS PAPELADA NO DIA A DIA</div><h2>Tudo no lugar para você<br /><em>seguir com o trabalho.</em></h2><p>Você encontra os dados do cliente, o histórico do veículo e o que foi combinado em cada serviço. Assim, não precisa depender de papel, caderno ou de procurar uma conversa antiga.</p><div className="sp-proof-list"><div><b>01</b><span>O histórico de cada cliente e veículo</span></div><div><b>02</b><span>Cada serviço no seu lugar</span></div><div><b>03</b><span>Orçamentos para enviar pelo WhatsApp</span></div></div></div>
        </section>

        <section data-reveal className="sp-trust-strip" aria-label="Destaques do Ofício do Motor">
          <div><b>SEM CONTA PARA O CLIENTE</b><span>O orçamento abre pelo link.</span></div>
          <div><b>HISTÓRICO POR PLACA</b><span>Encontre o atendimento do veículo.</span></div>
          <div><b>ANDAMENTO DO SERVIÇO</b><span>Saiba o que já foi feito e o que falta.</span></div>
          <div><b>SUPORTE NO SISTEMA</b><span>Envie dúvidas e acompanhe respostas.</span></div>
        </section>

        <section data-reveal id="recursos" className="sp-features">
          <div className="sp-section-kicker"><span>04</span> FERRAMENTAS PARA O TRABALHO DE TODO DIA</div>
          <div className="sp-section-heading"><h2>As ferramentas para cuidar<br /><em>de cada atendimento.</em></h2><p>O que você usa no dia a dia para acompanhar clientes, serviços, peças e o dinheiro que entra e sai da oficina.</p></div>
          <div className="sp-feature-grid">
            {recursos.map((r) => <article data-reveal className="sp-feature" key={r.numero}><div className="sp-feature-top"><span>{r.numero}</span><small>{r.detalhe}</small></div><h3>{r.titulo}</h3><p>{r.texto}</p><div className="sp-feature-rule" /></article>)}
          </div>
          <div className="sp-feature-bottom"><span>TUDO JUNTO, SEM COMPLICAÇÃO.</span><a href="#planos">Compare os planos <Seta /></a></div>
        </section>

        <section data-reveal id="nota-fiscal" className="sp-features">
          <div className="sp-section-kicker"><span>NF</span> NOTA FISCAL SEM SAIR DO SISTEMA</div>
          <div className="sp-section-heading"><h2>Nota fiscal direto<br /><em>da ordem de serviço.</em></h2><p>Terminou o serviço? Emita a nota da própria ordem de serviço entregue, sem redigitar os dados em outro sistema. A emissão é direta no Gov e na SEFAZ, e o XML e o PDF ficam guardados na OS.</p></div>
          <div className="sp-feature-grid">
            <article data-reveal className="sp-feature"><div className="sp-feature-top"><span>01</span><small>Mão de obra</small></div><h3>NFS-e do serviço</h3><p>A nota de serviço sai com o valor da mão de obra da ordem de serviço, direto no Emissor Nacional do Gov.</p><div className="sp-feature-rule" /></article>
            <article data-reveal className="sp-feature"><div className="sp-feature-top"><span>02</span><small>Peças</small></div><h3>NF-e das peças</h3><p>As peças têm a nota própria, emitida direto na SEFAZ do seu estado — separada da mão de obra, como manda a regra fiscal.</p><div className="sp-feature-rule" /></article>
            <article data-reveal className="sp-feature"><div className="sp-feature-top"><span>03</span><small>Arquivo</small></div><h3>XML e PDF na OS</h3><p>Depois de autorizada, a nota fica guardada na ordem de serviço, com XML e PDF prontos para baixar e enviar ao cliente.</p><div className="sp-feature-rule" /></article>
          </div>
          <div className="sp-feature-bottom"><span>DISPONÍVEL NO PLANO COMPLETO, PARA O DONO DA OFICINA.</span><a href="#planos">Ver o plano Completo <Seta /></a></div>
        </section>

        <section data-reveal className="sp-photo-break" aria-label="Oficina com carro e motocicleta">
          <img src="/img/premium-entrega.jpg" alt="Profissional trabalhando em uma oficina de veículos" loading="lazy" />
          <div className="sp-photo-break-overlay" />
          <div className="sp-photo-break-copy"><span>OFÍCIO DO MOTOR / FILOSOFIA</span><p>O trabalho exige cuidado.<br /><em>A organização não precisa dar trabalho.</em></p></div>
        </section>

        <section data-reveal id="planos" className="sp-pricing">
          <div className="sp-section-kicker"><span>05</span> PLANOS SIMPLES, SEM SURPRESA</div>
          <div className="sp-section-heading"><h2>Comece pelo essencial.<br /><em>Amplie quando precisar.</em></h2><p>Escolha o plano que combina com a sua rotina. A mensalidade é fixa por oficina: não cobramos por cada funcionário que acessa, nem por ordem de serviço criada.</p></div>
          <div className="sp-plan-grid">
            <article data-reveal className="sp-plan"><div className="sp-plan-label">ESSENCIAL</div><h3>Básico</h3><p className="sp-plan-price">R$ 49,90 <small>/ mês</small></p><p className="sp-plan-desc">Para organizar clientes, veículos e ordens de serviço.</p><ul><li>Cadastro de clientes e veículos</li><li>Ordens de serviço</li><li>Orçamentos por link</li><li>Catálogo de serviços</li></ul><Link to="/cadastro" className="sp-button sp-button-outline">Testar tudo grátis por 14 dias <Seta /></Link></article>
            <article data-reveal className="sp-plan sp-plan-featured"><div className="sp-plan-label">GESTÃO AMPLIADA</div><h3>Completo</h3><p className="sp-plan-price">R$ 79,90 <small>/ mês</small></p><p className="sp-plan-desc">Para cuidar também das peças, dos lembretes, do financeiro e da nota fiscal.</p><ul><li>Tudo do plano Básico</li><li>Controle de peças e estoque</li><li>Lembretes de manutenção</li><li>Controle financeiro</li><li>Nota fiscal direto da ordem de serviço</li><li>Fotos nas ordens de serviço</li></ul><Link to="/cadastro" className="sp-button sp-button-primary">Testar tudo grátis por 14 dias <Seta /></Link></article>
          </div>
          <p className="sp-pricing-note">Nos quatorze dias, o sistema completo fica liberado. Não precisa escolher plano agora, cadastrar cartão nem pagar antes. O período começa depois que você confirma o e-mail e faz o primeiro acesso. No fim, você escolhe o Básico ou o Completo.</p>
          <div className="sp-start-panel"><div><span>COMECE SEM COMPROMISSO</span><h3>Conheça o sistema completo por 14 dias.</h3><p>Use todos os recursos na rotina da sua oficina e só escolha o plano no fim. Não pedimos cartão nem pagamento antecipado.</p></div><Link to="/cadastro" className="sp-button sp-button-primary">Criar minha conta <Seta /></Link></div>
        </section>

        <section data-reveal id="acesso-e-contato" className="sp-access-contact">
          <div className="sp-section-kicker"><span>06</span> ACESSO ORGANIZADO E CONVERSA DIRETA</div>
          <div className="sp-access-heading">
            <h2>Cada pessoa no seu papel.<br /><em>Você sabe com quem falar.</em></h2>
            <p>O Ofício do Motor organiza o trabalho da oficina por perfil de acesso. E, antes ou depois de começar, você pode conversar diretamente com a equipe.</p>
          </div>
          <div className="sp-access-grid">
            <article data-reveal className="sp-access-card"><span>01 / RESPONSÁVEL</span><h3>O controle fica com você.</h3><p>A conta responsável administra os cadastros, define usuários da equipe, gera ou redefine códigos temporários e controla o financeiro da oficina.</p></article>
            <article data-reveal className="sp-access-card"><span>02 / FUNCIONÁRIO</span><h3>Cada um acompanha suas tarefas.</h3><p>O funcionário consulta as ordens de serviço atribuídas a ele e pode atualizar o andamento e registrar notas do atendimento.</p></article>
            <article data-reveal className="sp-access-card"><span>03 / CLIENTE DA OFICINA</span><h3>Orçamento simples de consultar.</h3><p>Seu cliente recebe um link para conferir os itens e aprovar ou recusar o orçamento, sem precisar criar uma conta.</p></article>
          </div>
          <div className="sp-contact-panel">
            <div><span>FALAR COM A EQUIPE</span><h3>Ficou com alguma dúvida?</h3><p>Converse com a equipe pelo WhatsApp. Você pode perguntar sobre os recursos, os planos ou o início do teste gratuito.</p></div>
            <div style={{display:'flex',gap:12,flexWrap:'wrap'}}><a className="sp-button sp-button-primary" href={linkWhatsAppComercial('Olá! Estou conhecendo o Ofício do Motor e gostaria de tirar algumas dúvidas sobre o sistema.')} target="_blank" rel="noopener noreferrer">Conversar pelo WhatsApp <Seta /></a><a className="sp-button sp-button-outline" href={URL_APK_ANDROID}>Baixar o app Android <Seta /></a></div>
          </div>
        </section>

        <section data-reveal id="duvidas" className="sp-faq">
          <div className="sp-section-kicker"><span>07</span> PERGUNTAS FREQUENTES</div>
          <div className="sp-faq-grid"><h2>Respostas claras<br /><em>para decidir com calma.</em></h2><div className="sp-faq-list">{duvidas.map(([q, a]) => <details key={q}><summary>{q}<span>＋</span></summary><p>{a}</p></details>)}</div></div>
        </section>


        <section data-reveal className="sp-final">
          <img src="/img/premium-hero.jpg" alt="" loading="lazy" />
          <div className="sp-final-overlay" />
          <div className="sp-final-content"><div className="sp-section-kicker"><span>08</span> SUA OFICINA PODE FICAR MAIS ORGANIZADA</div><h2>Cuide do serviço.<br /><em>O sistema ajuda com o resto.</em></h2><p>Teste o sistema completo por quatorze dias, sem cadastrar cartão e sem pagar antes. Use na rotina da oficina e escolha o plano só no fim.</p><div className="sp-hero-actions"><Link to="/cadastro" className="sp-button sp-button-primary">Testar tudo grátis por 14 dias <Seta /></Link><Link to="/entrar" className="sp-button sp-button-ghost">Já sou cliente · Entrar <Seta /></Link></div></div>
        </section>
      </main>

      <footer className="sp-footer"><a href="#inicio" className="sp-brand" aria-label="Ofício do Motor — início"><img className="sp-brand-mark" src="/marca-oficio.svg" alt="" /><span className="sp-brand-copy"><strong>OFÍCIO DO MOTOR</strong><small>GESTÃO PARA OFICINAS</small></span></a><p>© {new Date().getFullYear()} Ofício do Motor — Carlos Luan da Conceição Santos, CNPJ 64.279.710/0001-85, Aracaju/SE. Suporte: <a href="mailto:oficiodomotor@gmail.com">oficiodomotor@gmail.com</a></p><nav aria-label="Documentos legais" style={{display:'flex',gap:16,flexWrap:'wrap'}}><Link to="/modelo-ordem-de-servico">Modelo de ordem de serviço grátis</Link><Link to="/calculadora-preco-hora-oficina">Calculadora de preço da hora</Link><Link to="/sistema-para-oficina-de-motos-e-carros">Sistema para oficina de motos e carros</Link><Link to="/termos">Termos de Uso</Link><Link to="/privacidade">Privacidade</Link></nav><a href="#inicio">VOLTAR AO TOPO ↑</a></footer>
    </div>
  )
}
