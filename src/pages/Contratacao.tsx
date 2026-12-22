import { useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { registrarEvento } from '../lib/telemetria'
import { linkWhatsAppComercial } from '../lib/comercial'
import './contratacao.css'

type Plano = 'basico' | 'completo'
const planos: Record<Plano, { nome: string; preco: string; descricao: string }> = {
  basico: { nome: 'Básico', preco: 'R$ 49,90', descricao: 'Clientes, veículos, serviços e orçamentos por link.' },
  completo: { nome: 'Completo', preco: 'R$ 79,90', descricao: 'Tudo do Básico, mais estoque, lembretes e controle financeiro.' },
}

export default function Contratacao() {
  const [params] = useSearchParams()
  const plano: Plano = params.get('plano') === 'completo' ? 'completo' : 'basico'
  const escolhido = planos[plano]
  const contato = linkWhatsAppComercial('Olá! Tenho dúvidas sobre o plano ' + escolhido.nome + ' do Ofício do Motor.')
  useEffect(() => { registrarEvento('checkout_visualizado', { plano }) }, [plano])

  return (
    <main className="sp-contract">
      <header className="sp-contract-header">
        <Link to="/" className="sp-contract-brand" aria-label="Ofício do Motor — página inicial">
          <img className="sp-contract-mark" src="/marca-oficio.svg" alt="" />
          <span><strong>OFÍCIO DO MOTOR</strong><small>GESTÃO PARA OFICINAS</small></span>
        </Link>
        <Link to="/entrar" className="sp-contract-login">Já sou cliente — Entrar</Link>
      </header>
      <section className="sp-contract-hero">
        <div className="sp-contract-kicker"><span /> TESTE COMPLETO GRÁTIS POR 14 DIAS</div>
        <h1>Conheça o sistema<br /><em>na rotina da sua oficina.</em></h1>
        <p>Crie sua conta e experimente o sistema completo por quatorze dias. Sem escolher plano agora, sem cartão e sem pagamento antecipado.</p>
      </section>
      <section className="sp-contract-content">
        <div className="sp-contract-plan">
          <div className="sp-contract-plan-copy">
            <span className="sp-contract-label">PLANO PARA DEPOIS DO TESTE</span>
            <h2>{escolhido.nome}</h2>
            <p>{escolhido.descricao}</p>
            <div className="sp-contract-includes">
              <strong>No teste, tudo isto fica liberado</strong>
              <ul>
                <li>✓ Cadastro de clientes e veículos</li>
                <li>✓ Ordens de serviço e histórico de atendimentos</li>
                <li>✓ Orçamentos compartilhados por link</li>
                <li>✓ Controle de estoque de peças</li>
                <li>✓ Lembretes e controle financeiro</li>
                <li>✓ Nota fiscal e fotos nas ordens de serviço</li>
              </ul>
            </div>
            <div className="sp-contract-price">{escolhido.preco}<small> / mês se escolher este plano depois do teste</small></div>
          </div>
          <div className="sp-contract-switch" aria-label="Escolher outro plano">
            <span>Comparar planos</span>
            <Link to="/contratar?plano=basico" aria-current={plano === 'basico' ? 'page' : undefined} className={plano === 'basico' ? 'selected' : ''}>Básico</Link>
            <Link to="/contratar?plano=completo" aria-current={plano === 'completo' ? 'page' : undefined} className={plano === 'completo' ? 'selected' : ''}>Completo</Link>
          </div>
          <Link className="sp-contract-cta" to="/cadastro" onClick={() => registrarEvento('cadastro_iniciado', { plano, origem: 'contratacao' })}>Começar teste completo grátis <span>→</span></Link>
          <small className="sp-contract-contact">Sem cartão, sem cobrança antecipada e sem compromisso.</small>
          <div className="sp-contract-payment-note"><b>Como você paga depois do teste</b><span>Se decidir continuar, você gera uma cobrança Pix pelo Asaas. Assim que o Asaas confirmar o pagamento, sua assinatura é ativada automaticamente. Não existe cobrança automática.</span></div>
        </div>
        <div className="sp-contract-terms">
          <div className="sp-contract-section-title"><span>01 / COMO FUNCIONA</span><h2>Quatorze dias para experimentar.</h2></div>
          <div className="sp-contract-term-grid">
            <article><b>Início do teste</b><p>O prazo começa depois que você confirma o e-mail e entra pela primeira vez no sistema.</p></article>
            <article><b>Sem pagamento antecipado</b><p>Não pedimos cartão, PIX ou dados bancários para criar a conta e experimentar.</p></article>
            <article><b>Recursos liberados</b><p>Durante o teste, o sistema completo fica liberado. Você não precisa escolher plano para começar.</p></article>
            <article><b>Depois dos quatorze dias</b><p>Você escolhe o Básico ou o Completo. Se escolher o Básico, os dados continuam salvos e só os recursos do Completo ficam bloqueados. Sem assinatura paga, novas alterações ficam suspensas.</p></article>
            <article><b>Pagamento transparente</b><p>Se decidir continuar, você escolhe o plano e solicita a cobrança mensal por Pix pelo Asaas. A confirmação do pagamento e a ativação da assinatura acontecem automaticamente. Não há cobrança automática.</p></article>
            <article><b>Cancelamento</b><p>O teste não gera cobrança automática. Você decide se deseja continuar depois de conhecer o sistema.</p></article>
          </div>
        </div>
        <div className="sp-contract-steps">
          <div className="sp-contract-section-title"><span>02 / PRIMEIROS PASSOS</span><h2>Da conta ao primeiro atendimento.</h2></div>
          <ol>
            <li><b>Comece sem escolher plano</b><span>O teste libera o sistema completo. A escolha fica para o fim dos 14 dias.</span></li>
            <li><b>Conte como sua oficina trabalha</b><span>Escolha se atende motos, carros ou os dois.</span></li>
            <li><b>Cadastre seus dados</b><span>Informe o nome da oficina, seu nome, telefone, e-mail e senha.</span></li>
            <li><b>Confirme seu e-mail</b><span>Abra o link enviado para seu endereço. O teste ainda não começa antes disso.</span></li>
            <li><b>Entre e experimente</b><span>No primeiro acesso confirmado, sua oficina fica pronta com todos os recursos liberados.</span></li>
          </ol>
        </div>
        <aside className="sp-contract-notice"><strong>Sem cobrança surpresa.</strong> O cadastro inicia somente o teste grátis. Nenhum pagamento é solicitado nesta etapa. Se quiser conversar com a equipe antes de começar, <a href={contato} target="_blank" rel="noopener noreferrer">fale com o atendimento</a>.</aside>
        <div className="sp-contract-bottom">
          <Link to="/" className="sp-contract-back">← Voltar ao site</Link>
          <Link to="/cadastro" className="sp-contract-cta" onClick={() => registrarEvento('cadastro_iniciado', { plano, origem: 'contratacao' })}>Começar teste completo grátis <span>→</span></Link>
        </div>
      </section>
      <footer className="sp-contract-footer"><span>OFÍCIO DO MOTOR</span><span>Gestão para oficinas de motos e carros</span><nav aria-label="Documentos legais" style={{display:'flex',gap:16}}><Link to="/termos">Termos de Uso</Link><Link to="/privacidade">Privacidade</Link></nav><span>© {new Date().getFullYear()}</span></footer>
    </main>
  )
}
