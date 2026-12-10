import { useEffect, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { PRIVACIDADE_MD, TERMOS_MD } from './documentosLegais'
import './pagina-legal.css'

function inline(texto: string): ReactNode[] {
  const partes = texto.split(/(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s)]+)/g)
  return partes.map((parte, i) => {
    if (parte.startsWith('**') && parte.endsWith('**')) return <strong key={i}>{parte.slice(2, -2)}</strong>
    if (parte.startsWith('`') && parte.endsWith('`')) return <span key={i}>{parte.slice(1, -1)}</span>
    if (/^https?:\/\//.test(parte)) return <a key={i} href={parte}>{parte}</a>
    return parte
  })
}

function Blocos({ markdown }: { markdown: string }) {
  const blocos = markdown.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean)
  return (
    <>
      {blocos.map((bloco, i) => {
        if (bloco.startsWith('### ')) return <h3 key={i}>{inline(bloco.slice(4))}</h3>
        if (bloco.startsWith('## ')) return <h2 key={i}>{inline(bloco.slice(3))}</h2>
        const linhas = bloco.split('\n').map((l) => l.trim()).filter(Boolean)
        if (linhas.length > 1 && linhas.every((l) => l.startsWith('|'))) {
          const celulas = linhas
            .filter((l) => !/^\|[\s:|-]+\|$/.test(l))
            .map((l) => l.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()))
          const [cabecalho, ...corpo] = celulas
          return (
            <div className="legal-tabela-wrap" key={i}>
              <table>
                <thead><tr>{cabecalho.map((c, j) => <th key={j} scope="col">{inline(c)}</th>)}</tr></thead>
                <tbody>{corpo.map((linha, j) => <tr key={j}>{linha.map((c, k) => <td key={k}>{inline(c)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          )
        }
        if (linhas.every((l) => l.startsWith('- '))) {
          return <ul key={i}>{linhas.map((l, j) => <li key={j}>{inline(l.slice(2))}</li>)}</ul>
        }
        return <p key={i}>{inline(linhas.join(' '))}</p>
      })}
    </>
  )
}

export default function PaginaLegal({ tipo }: { tipo: 'termos' | 'privacidade' }) {
  const ehTermos = tipo === 'termos'
  const titulo = ehTermos ? 'Termos de Uso' : 'Política de Privacidade'
  useEffect(() => {
    document.title = `${titulo} — Ofício do Motor`
    window.scrollTo(0, 0)
  }, [titulo])
  return (
    <div className="pagina-legal">
      <header className="legal-header">
        <Link to="/" className="legal-brand" aria-label="Ofício do Motor — página inicial">
          <img src="/marca-oficio.svg" alt="" />
          <span><strong>OFÍCIO DO MOTOR</strong><small>GESTÃO PARA OFICINAS</small></span>
        </Link>
        <nav aria-label="Documentos legais">
          <Link to="/termos" aria-current={ehTermos ? 'page' : undefined}>Termos de Uso</Link>
          <Link to="/privacidade" aria-current={!ehTermos ? 'page' : undefined}>Privacidade</Link>
          <Link to="/entrar">Entrar</Link>
        </nav>
      </header>
      <main className="legal-main">
        <p className="legal-kicker">OFÍCIO DO MOTOR · VERSÃO 1.0</p>
        <h1>{titulo}</h1>
        <Blocos markdown={ehTermos ? TERMOS_MD : PRIVACIDADE_MD} />
      </main>
      <footer className="legal-footer">
        <span>© {new Date().getFullYear()} Ofício do Motor</span>
        <nav aria-label="Rodapé">
          <Link to="/termos">Termos de Uso</Link>
          <Link to="/privacidade">Política de Privacidade</Link>
          <Link to="/">Voltar ao site</Link>
        </nav>
      </footer>
    </div>
  )
}
