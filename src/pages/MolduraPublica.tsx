import { useLayoutEffect, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import './site-publico.css'
import './inbound-publico.css'

export function Seta() {
  return <span aria-hidden="true" className="sp-arrow">↗</span>
}

/** Moldura das páginas públicas de inbound: mesmo cabeçalho/rodapé premium da home. */
export default function MolduraPublica({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    document.body.classList.add('site-publico-estatico')
    return () => document.body.classList.remove('site-publico-estatico')
  }, [])

  return (
    <div className="site-publico">
      <header className="sp-header nao-imprimir">
        <Link to="/" className="sp-brand" aria-label="Ofício do Motor — início">
          <img className="sp-brand-mark" src="/marca-oficio.svg" alt="" />
          <span className="sp-brand-copy"><strong>OFÍCIO DO MOTOR</strong><small>GESTÃO PARA OFICINAS</small></span>
        </Link>
        <nav className="sp-nav ib-nav" aria-label="Navegação principal">
          <Link to="/modelo-ordem-de-servico">Gerador de OS grátis</Link>
          <Link to="/calculadora-preco-hora-oficina">Calculadora da hora</Link>
          <Link to="/sistema-para-oficina-de-motos-e-carros">Sistema para oficina</Link>
          <Link to="/">Conhecer o sistema</Link>
        </nav>
        <div className="sp-header-actions">
          <Link to="/cadastro" className="sp-header-trial">Teste grátis <Seta /></Link>
          <Link to="/entrar" className="sp-header-cta" aria-label="Já sou cliente? Entrar">Entrar</Link>
        </div>
      </header>

      <main>{children}</main>

      <footer className="sp-footer nao-imprimir">
        <Link to="/" className="sp-brand" aria-label="Ofício do Motor — início">
          <img className="sp-brand-mark" src="/marca-oficio.svg" alt="" />
          <span className="sp-brand-copy"><strong>OFÍCIO DO MOTOR</strong><small>GESTÃO PARA OFICINAS</small></span>
        </Link>
        <p>© {new Date().getFullYear()} Ofício do Motor — Carlos Luan da Conceição Santos, CNPJ 64.279.710/0001-85, Aracaju/SE. Suporte: <a href="mailto:oficiodomotor@gmail.com">oficiodomotor@gmail.com</a></p>
        <nav aria-label="Páginas do site" style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <Link to="/modelo-ordem-de-servico">Modelo de ordem de serviço</Link>
          <Link to="/calculadora-preco-hora-oficina">Calculadora de preço da hora</Link>
          <Link to="/sistema-para-oficina-de-motos-e-carros">Sistema para oficina de motos e carros</Link>
          <Link to="/termos">Termos de Uso</Link>
          <Link to="/privacidade">Privacidade</Link>
        </nav>
      </footer>
    </div>
  )
}
