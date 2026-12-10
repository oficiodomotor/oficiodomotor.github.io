import { useEffect, useRef, useState } from 'react'
import {
  aplicarBusca,
  aplicarPorPagina,
  estadoPaginacaoInicial,
  limparBusca,
  OPCOES_POR_PAGINA,
  paginaAnterior,
  podeAvancar,
  podeVoltar,
  proximaPagina,
  rotuloPaginacao,
  type EstadoPaginacaoAdmin,
  type MetaPaginacaoAdmin,
} from '../lib/adminPaginacao'

export type PaginacaoAdmin = {
  estado: EstadoPaginacaoAdmin
  buscaDigitada: string
  definirBuscaDigitada: (valor: string) => void
  limpar: () => void
  primeiraPagina: () => void
  voltar: () => void
  avancar: (meta: MetaPaginacaoAdmin | null) => void
  definirPorPagina: (valor: number) => void
}

/**
 * Estado de paginação/busca no servidor com debounce da digitação.
 * A busca aplicada (estado.busca) só muda após a pausa na digitação,
 * sempre voltando para a primeira página.
 */
export function usePaginacaoAdmin(porPaginaInicial?: number): PaginacaoAdmin {
  const [estado, setEstado] = useState<EstadoPaginacaoAdmin>(() =>
    estadoPaginacaoInicial(porPaginaInicial),
  )
  const [buscaDigitada, setBuscaDigitada] = useState('')
  const primeiraRenderizacao = useRef(true)

  useEffect(() => {
    if (primeiraRenderizacao.current) {
      primeiraRenderizacao.current = false
      return
    }
    const timer = window.setTimeout(() => {
      setEstado(atual =>
        atual.busca === buscaDigitada.trim() ? atual : aplicarBusca(atual, buscaDigitada),
      )
    }, 400)
    return () => window.clearTimeout(timer)
  }, [buscaDigitada])

  return {
    estado,
    buscaDigitada,
    definirBuscaDigitada: setBuscaDigitada,
    limpar: () => {
      setBuscaDigitada('')
      setEstado(atual => limparBusca(atual))
    },
    primeiraPagina: () =>
      setEstado(atual => (atual.pagina === 1 ? atual : { ...atual, pagina: 1 })),
    voltar: () => setEstado(atual => paginaAnterior(atual)),
    avancar: meta => setEstado(atual => proximaPagina(atual, meta)),
    definirPorPagina: valor => setEstado(atual => aplicarPorPagina(atual, valor)),
  }
}

type Props = {
  id: string
  rotuloBusca: string
  placeholder: string
  ajuda?: string
  paginacao: PaginacaoAdmin
  meta: MetaPaginacaoAdmin | null
  carregando?: boolean
}

const botao =
  'rounded-xl border border-white/10 px-4 py-2.5 text-sm font-semibold text-slate-300 transition hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40'

export default function AdminPaginacao({
  id,
  rotuloBusca,
  placeholder,
  ajuda,
  paginacao,
  meta,
  carregando = false,
}: Props) {
  const { estado } = paginacao
  const idBusca = `${id}-busca`
  const idAjuda = ajuda ? `${id}-busca-ajuda` : undefined
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <label htmlFor={idBusca} className="text-sm text-slate-400">
            {rotuloBusca}
          </label>
          <input
            id={idBusca}
            type="search"
            value={paginacao.buscaDigitada}
            onChange={e => paginacao.definirBuscaDigitada(e.target.value)}
            placeholder={placeholder}
            aria-describedby={idAjuda}
            maxLength={120}
            className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#090f17] px-4 py-3 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-orange-400/70 focus:ring-2 focus:ring-orange-400/10"
          />
          {ajuda && (
            <p id={idAjuda} className="mt-1.5 text-xs text-slate-500">
              {ajuda}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={paginacao.limpar}
          disabled={carregando || (!paginacao.buscaDigitada && !estado.busca)}
          className={botao}
        >
          Limpar busca
        </button>
        <label className="text-sm text-slate-400">
          Por página
          <select
            value={estado.porPagina}
            onChange={e => paginacao.definirPorPagina(Number(e.target.value))}
            disabled={carregando}
            className="mt-1.5 block w-full rounded-xl border border-white/10 bg-[#090f17] px-3 py-3 text-sm text-slate-200 outline-none focus:border-orange-400/70 disabled:opacity-50 sm:w-auto"
          >
            {OPCOES_POR_PAGINA.map(opcao => (
              <option key={opcao} value={opcao}>
                {opcao}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" aria-live="polite" className="text-xs text-slate-500">
          {carregando ? 'Carregando página...' : rotuloPaginacao(estado, meta)}
        </p>
        <nav aria-label="Paginação da lista" className="flex gap-2">
          <button
            type="button"
            onClick={paginacao.voltar}
            disabled={carregando || !podeVoltar(estado)}
            className={botao}
          >
            ← Anterior
          </button>
          <button
            type="button"
            onClick={() => paginacao.avancar(meta)}
            disabled={carregando || !podeAvancar(meta)}
            className={botao}
          >
            Próxima →
          </button>
        </nav>
      </div>
    </div>
  )
}
