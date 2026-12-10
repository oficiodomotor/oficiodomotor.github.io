// Estado puro de paginação/busca das listas administrativas.
// A paginação é feita no servidor (PR #170): a interface envia
// pagina/por_pagina/busca e usa o `meta` retornado, sem carregar a
// lista completa no cliente.

export type MetaPaginacaoAdmin = {
  pagina: number
  por_pagina: number
  retornados: number
  tem_mais: boolean
  busca: string | null
  oficina_id?: string | null
  status?: string | null
  plano?: string | null
}

export type EstadoPaginacaoAdmin = {
  pagina: number
  porPagina: number
  busca: string
}

export const POR_PAGINA_PADRAO = 25
export const OPCOES_POR_PAGINA = [10, 25, 50, 100] as const
export const BUSCA_MAX_CARACTERES = 120

export function estadoPaginacaoInicial(porPagina = POR_PAGINA_PADRAO): EstadoPaginacaoAdmin {
  return { pagina: 1, porPagina: normalizarPorPagina(porPagina), busca: '' }
}

export function normalizarPorPagina(valor: number): number {
  if (!Number.isFinite(valor)) return POR_PAGINA_PADRAO
  return Math.min(200, Math.max(1, Math.trunc(valor)))
}

export function normalizarBusca(valor: string): string {
  return valor.trim().slice(0, BUSCA_MAX_CARACTERES)
}

/** Nova busca sempre volta para a primeira página. */
export function aplicarBusca(estado: EstadoPaginacaoAdmin, busca: string): EstadoPaginacaoAdmin {
  return { ...estado, pagina: 1, busca: normalizarBusca(busca) }
}

export function limparBusca(estado: EstadoPaginacaoAdmin): EstadoPaginacaoAdmin {
  return { ...estado, pagina: 1, busca: '' }
}

/** Trocar o tamanho da página volta para a primeira página. */
export function aplicarPorPagina(estado: EstadoPaginacaoAdmin, porPagina: number): EstadoPaginacaoAdmin {
  return { ...estado, pagina: 1, porPagina: normalizarPorPagina(porPagina) }
}

export function paginaAnterior(estado: EstadoPaginacaoAdmin): EstadoPaginacaoAdmin {
  return { ...estado, pagina: Math.max(1, estado.pagina - 1) }
}

/** Só avança quando o servidor informou que há mais registros. */
export function proximaPagina(
  estado: EstadoPaginacaoAdmin,
  meta: MetaPaginacaoAdmin | null,
): EstadoPaginacaoAdmin {
  if (!meta?.tem_mais) return estado
  return { ...estado, pagina: estado.pagina + 1 }
}

export function podeVoltar(estado: EstadoPaginacaoAdmin): boolean {
  return estado.pagina > 1
}

export function podeAvancar(meta: MetaPaginacaoAdmin | null): boolean {
  return meta?.tem_mais === true
}

/** Argumentos no formato aceito pela fachada (p_pagina/p_por_pagina/p_busca). */
export function argumentosPaginacao(estado: EstadoPaginacaoAdmin): {
  p_pagina: number
  p_por_pagina: number
  p_busca?: string
} {
  const busca = normalizarBusca(estado.busca)
  return {
    p_pagina: Math.max(1, Math.trunc(estado.pagina) || 1),
    p_por_pagina: normalizarPorPagina(estado.porPagina),
    ...(busca ? { p_busca: busca } : {}),
  }
}

/** Filtros de status derivados aceitos pela lista de oficinas no servidor. */
export const FILTROS_STATUS_OFICINAS = ['ativas', 'testes', 'bloqueadas'] as const
export const FILTROS_PLANO = ['basico', 'completo'] as const

/**
 * Argumentos da lista de oficinas: paginação/busca + filtro único da tela,
 * que pode ser de status derivado (ativas/testes/bloqueadas) ou de plano
 * (basico/completo). "todas" não envia filtro.
 */
export function argumentosOficinasAdmin(
  estado: EstadoPaginacaoAdmin,
  filtro: string,
): ReturnType<typeof argumentosPaginacao> & { p_status?: string; p_plano?: string } {
  const valor = filtro.trim()
  return {
    ...argumentosPaginacao(estado),
    ...((FILTROS_STATUS_OFICINAS as readonly string[]).includes(valor)
      ? { p_status: valor }
      : {}),
    ...((FILTROS_PLANO as readonly string[]).includes(valor)
      ? { p_plano: valor }
      : {}),
  }
}

/**
 * Argumentos da lista de solicitações: paginação/busca + status.
 * "todas" não envia filtro.
 */
export function argumentosSolicitacoesAdmin(
  estado: EstadoPaginacaoAdmin,
  filtro: string,
): ReturnType<typeof argumentosPaginacao> & { p_status?: string } {
  const valor = filtro.trim()
  return {
    ...argumentosPaginacao(estado),
    ...(valor && valor !== 'todas' ? { p_status: valor } : {}),
  }
}

/** Argumentos dos recursos exclusivos: paginação/busca + oficina selecionada. */
export function argumentosRecursosAdmin(
  estado: EstadoPaginacaoAdmin,
  oficinaId: string,
): ReturnType<typeof argumentosPaginacao> & { p_oficina_id?: string } {
  const oficina = oficinaId.trim()
  return {
    ...argumentosPaginacao(estado),
    ...(oficina ? { p_oficina_id: oficina } : {}),
  }
}

/**
 * Normaliza o `meta` vindo da API. Sem meta válido (resposta legada),
 * assume página única com os registros retornados.
 */
export function normalizarMeta(
  bruto: unknown,
  estado: EstadoPaginacaoAdmin,
  retornados: number,
): MetaPaginacaoAdmin {
  const meta = (bruto && typeof bruto === 'object' ? bruto : {}) as Record<string, unknown>
  const pagina = Number(meta.pagina)
  const porPagina = Number(meta.por_pagina)
  const totalRetornados = Number(meta.retornados)
  return {
    pagina: Number.isFinite(pagina) && pagina >= 1 ? Math.trunc(pagina) : estado.pagina,
    por_pagina:
      Number.isFinite(porPagina) && porPagina >= 1
        ? normalizarPorPagina(porPagina)
        : estado.porPagina,
    retornados:
      Number.isFinite(totalRetornados) && totalRetornados >= 0
        ? Math.trunc(totalRetornados)
        : retornados,
    tem_mais: meta.tem_mais === true,
    busca: typeof meta.busca === 'string' && meta.busca ? meta.busca : null,
    oficina_id:
      typeof meta.oficina_id === 'string' && meta.oficina_id ? meta.oficina_id : null,
    status: typeof meta.status === 'string' && meta.status ? meta.status : null,
    plano: typeof meta.plano === 'string' && meta.plano ? meta.plano : null,
  }
}

export function rotuloPaginacao(
  estado: EstadoPaginacaoAdmin,
  meta: MetaPaginacaoAdmin | null,
): string {
  const pagina = meta?.pagina ?? estado.pagina
  const retornados = meta?.retornados ?? 0
  const registros = retornados === 1 ? '1 registro nesta página' : `${retornados} registros nesta página`
  return `Página ${pagina} · ${registros}${meta?.tem_mais ? ' · há mais registros' : ''}`
}

/** Resultado das RPCs administrativas paginadas (fachada em supabase.ts). */
export type ResultadoListaAdmin<T> = {
  data: T[] | null
  error: { message: string } | null
  meta?: MetaPaginacaoAdmin | null
}
