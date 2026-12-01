import type { ReactNode } from 'react'

type CabecalhoPaginaProps = {
  titulo: string
  descricao: string
  acao?: ReactNode
  contexto?: string
}

export default function CabecalhoPagina({ titulo, descricao, acao, contexto }: CabecalhoPaginaProps) {
  return (
    <header className="cabecalho-pagina">
      <div className="cabecalho-pagina-texto">
        {contexto && <p className="cabecalho-pagina-contexto">{contexto}</p>}
        <h1>{titulo}</h1>
        <p>{descricao}</p>
      </div>
      {acao && <div className="cabecalho-pagina-acao">{acao}</div>}
    </header>
  )
}
