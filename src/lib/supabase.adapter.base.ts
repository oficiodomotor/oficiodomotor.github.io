import { invokeApi, invokePublicApi, ApiError } from './appwrite'

type CompatError = { message: string; code?: string; status?: number }
type CompatResult = { data: any; error: CompatError | null; count?: number }
type Filter = {
  column: string
  operator: 'eq' | 'neq' | 'ilike' | 'gte' | 'gt' | 'lte' | 'lt' | 'not' | 'in' | 'is'
  value: unknown
  second?: unknown
}
type Sort = { column: string; ascending: boolean; nullsFirst?: boolean }

const TABLE_ROUTES: Record<string, string> = {
  clientes: '/clients',
  motos: '/motorcycles',
  servicos_catalogo: '/services',
  pecas: '/parts',
  ordens_servico: '/orders',
  os_itens: '/items',
  os_fotos: '/photos',
  lembretes: '/reminders',
  financeiro: '/finance',
  oficinas: '/workshop/settings',
  usuarios: '/workshop/team',
}

function errorOf(cause: unknown): CompatError {
  if (cause instanceof ApiError) {
    return { message: cause.message, code: cause.code, status: cause.status }
  }
  return {
    message: cause instanceof Error ? cause.message : 'N├úo foi poss├¡vel concluir a opera├º├úo.',
    code: 'request_failed',
  }
}

function normalizeRow(value: any): any {
  if (Array.isArray(value)) return value.map(normalizeRow)
  if (!value || typeof value !== 'object') return value
  const result: Record<string, any> = {}
  for (const [key, child] of Object.entries(value)) result[key] = normalizeRow(child)
  if (result.id === undefined && typeof result.$id === 'string') result.id = result.$id
  return result
}

function toArray(value: any): any[] {
  if (Array.isArray(value)) return normalizeRow(value)
  if (value == null) return []
  return [normalizeRow(value)]
}

function parseInList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String)
  const raw = String(value ?? '').trim()
  const text = raw.startsWith('(') && raw.endsWith(')') ? raw.slice(1, -1) : raw
  return text.split(',').map((item) => item.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean)
}

function matches(row: any, filter: Filter): boolean {
  const current = row?.[filter.column]
  const target = filter.value
  switch (filter.operator) {
    case 'eq': return String(current ?? '') === String(target ?? '')
    case 'neq': return String(current ?? '') !== String(target ?? '')
    case 'is': return target === null ? current == null : current === target
    case 'in': return parseInList(target).includes(String(current ?? ''))
    case 'not':
      if (filter.second === 'in') return !parseInList(target).includes(String(current ?? ''))
      if (filter.second === 'is') return target === null ? current != null : current !== target
      return current !== target
    case 'ilike': {
      const pattern = String(target ?? '').replace(/^%|%$/g, '').toLowerCase()
      return String(current ?? '').toLowerCase().includes(pattern)
    }
    case 'gte': return current != null && String(current) >= String(target)
    case 'gt': return current != null && String(current) > String(target)
    case 'lte': return current != null && String(current) <= String(target)
    case 'lt': return current != null && String(current) < String(target)
    default: return true
  }
}

function sortRows(rows: any[], sorts: Sort[]): any[] {
  if (!sorts.length) return rows
  return [...rows].sort((a, b) => {
    for (const sort of sorts) {
      const av = a?.[sort.column]
      const bv = b?.[sort.column]
      let result = 0
      if (av == null || bv == null) {
        if (av == null && bv == null) result = 0
        else if (av == null) result = sort.nullsFirst ? -1 : 1
        else result = sort.nullsFirst ? 1 : -1
      } else if (typeof av === 'number' && typeof bv === 'number') {
        result = av - bv
      } else {
        result = String(av).localeCompare(String(bv), 'pt-BR', { numeric: true, sensitivity: 'base' })
      }
      if (result !== 0) return sort.ascending ? result : -result
    }
    return 0
  })
}

class QueryBuilder implements PromiseLike<CompatResult> {
  private action: 'select' | 'insert' | 'update' | 'delete' = 'select'
  private payload: any
  private returning = false
  private head = false
  private filters: Filter[] = []
  private sorts: Sort[] = []
  private maxRows: number | null = null

  constructor(private readonly table: string) {}

  select(_columns = '*', options?: { count?: string; head?: boolean }): this {
    if (this.action !== 'select') this.returning = true
    this.head = Boolean(options?.head)
    return this
  }
  insert(payload: any): this { this.action = 'insert'; this.payload = payload; return this }
  update(payload: any): this { this.action = 'update'; this.payload = payload; return this }
  delete(): this { this.action = 'delete'; return this }

  eq(column: string, value: unknown): this { this.filters.push({ column, operator: 'eq', value }); return this }
  neq(column: string, value: unknown): this { this.filters.push({ column, operator: 'neq', value }); return this }
  in(column: string, values: unknown[]): this { this.filters.push({ column, operator: 'in', value: values }); return this }
  is(column: string, value: unknown): this { this.filters.push({ column, operator: 'is', value }); return this }
  not(column: string, operator: string, value: unknown): this {
    this.filters.push({ column, operator: 'not', value, second: operator }); return this
  }
  ilike(column: string, pattern: string): this { this.filters.push({ column, operator: 'ilike', value: pattern }); return this }
  gte(column: string, value: unknown): this { this.filters.push({ column, operator: 'gte', value }); return this }
  gt(column: string, value: unknown): this { this.filters.push({ column, operator: 'gt', value }); return this }
  lte(column: string, value: unknown): this { this.filters.push({ column, operator: 'lte', value }); return this }
  lt(column: string, value: unknown): this { this.filters.push({ column, operator: 'lt', value }); return this }

  order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }): this {
    this.sorts.push({ column, ascending: options?.ascending !== false, nullsFirst: options?.nullsFirst })
    return this
  }
  limit(value: number): this { this.maxRows = Math.max(0, Math.min(5000, Math.trunc(value))); return this }

  async single(): Promise<CompatResult> {
    const result = await this.execute()
    if (result.error) return result
    const rows = toArray(result.data)
    if (rows.length !== 1) {
      return { data: null, error: { code: 'single_row_expected', message: rows.length === 0 ? 'Nenhum registro encontrado.' : 'Mais de um registro foi encontrado.' } }
    }
    return { ...result, data: rows[0] }
  }

  async maybeSingle(): Promise<CompatResult> {
    const result = await this.execute()
    if (result.error) return result
    const rows = toArray(result.data)
    if (rows.length > 1) return { data: null, error: { code: 'multiple_rows', message: 'Mais de um registro foi encontrado.' } }
    return { ...result, data: rows[0] ?? null }
  }

  then<TResult1 = CompatResult, TResult2 = never>(
    onfulfilled?: ((value: CompatResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onfulfilled ?? undefined, onrejected ?? undefined)
  }

  private async execute(): Promise<CompatResult> {
    try { return await this.executeUnsafe() }
    catch (cause) { return { data: null, error: errorOf(cause) } }
  }

  private filtered(rows: any[]): any[] {
    let result = rows.filter((row) => this.filters.every((filter) => matches(row, filter)))
    result = sortRows(result, this.sorts)
    if (this.maxRows !== null) result = result.slice(0, this.maxRows)
    return result
  }

  private queryRoute(): string {
    const route = TABLE_ROUTES[this.table]
    if (!route) throw new ApiError('Tabela ainda n├úo foi migrada.', 501, 'table_not_migrated')

    if (this.table === 'ordens_servico' || this.table === 'clientes') {
      const id = this.filters.find((filter) => filter.column === 'id' && filter.operator === 'eq')
      if (id) return (this.table === 'clientes' ? '/clients/' : '/orders/') + encodeURIComponent(String(id.value))
    }
    if (this.table === 'motos') {
      const clientId = this.filters.find((filter) => filter.column === 'cliente_id' && filter.operator === 'eq')
      return clientId ? '/motorcycles?client_id=' + encodeURIComponent(String(clientId.value)) : '/motorcycles'
    }
    if (this.table === 'os_itens') {
      const orderId = this.filters.find((filter) => filter.column === 'os_id' && filter.operator === 'eq')
      if (orderId) return '/orders/' + encodeURIComponent(String(orderId.value)) + '/items'
      const itemId = this.filters.find((filter) => filter.column === 'id' && filter.operator === 'eq')
      if (itemId) return '/items/' + encodeURIComponent(String(itemId.value))
    }
    if (this.table === 'os_fotos') {
      const orderId = this.filters.find((filter) => filter.column === 'os_id' && filter.operator === 'eq')
      if (orderId) return '/orders/' + encodeURIComponent(String(orderId.value)) + '/photos'
    }
    if (this.table === 'lembretes') {
      const pending = this.filters.find((filter) => filter.column === 'enviado' && filter.operator === 'eq')
      if (pending) return pending.value === false ? '/reminders?pending=true' : '/reminders?pending=false'
    }
    return route
  }

  private async executeUnsafe(): Promise<CompatResult> {
    if (this.action === 'select') {
      let response: any
      if (this.table === 'oficinas') {
        const result = await invokeApi<{ data: any }>('GET', '/workshop/settings')
        response = result.data?.oficina ?? null
        if (response && result.data?.codigo_convite) response.codigo_convite = result.data.codigo_convite
      } else {
        const result = await invokeApi<{ data: any }>('GET', this.queryRoute())
        response = result.data
      }
      const filtered = this.filtered(toArray(response))
      if (this.head) return { data: null, error: null, count: filtered.length }
      return { data: filtered, error: null, count: filtered.length }
    }

    const idFilter = this.filters.find((filter) => filter.column === 'id' && filter.operator === 'eq')
    const payload = Array.isArray(this.payload) ? this.payload[0] : this.payload

    if (this.action === 'insert') {
      let route = TABLE_ROUTES[this.table]
      let data: any = payload
      if (this.table === 'os_itens') {
        const orderId = payload?.os_id
        if (!orderId) throw new ApiError('A ordem de servi├ºo ├® obrigat├│ria.', 422, 'order_required')
        route = '/orders/' + encodeURIComponent(String(orderId)) + '/items'
        const { os_id: _osId, ...item } = payload
        data = item
      }
      if (this.table === 'os_fotos') {
        throw new ApiError('O Google Drive ainda n├úo foi conectado. A foto n├úo foi enviada.', 503, 'drive_not_configured')
      }
      if (!route) throw new ApiError('Tabela ainda n├úo foi migrada.', 501, 'table_not_migrated')
      const result = await invokeApi<{ data: any }>('POST', route, data)
      return { data: this.returning ? normalizeRow(result.data) : null, error: null }
    }

    if (this.action === 'update') {
      if (!idFilter) throw new ApiError('O registro precisa ser identificado antes de atualizar.', 422, 'id_required')
      const id = encodeURIComponent(String(idFilter.value))
      let route = TABLE_ROUTES[this.table] + '/' + id
      let body = payload

      if (this.table === 'ordens_servico' && payload?.status) route = '/orders/' + id + '/status'
      if (this.table === 'os_itens') route = '/items/' + id
      if (this.table === 'oficinas') route = '/workshop/settings'
      if (this.table === 'os_fotos') throw new ApiError('A altera├º├úo de fotos aguarda a integra├º├úo do Google Drive.', 503, 'drive_not_configured')

      if (this.table === 'motos' && payload?.km_atual !== undefined && Object.keys(payload).length === 1) {
        const current = await invokeApi<{ data: any }>('GET', '/motorcycles')
        const row = toArray(current.data).find((item) => item.id === idFilter.value)
        if (!row) throw new ApiError('Moto n├úo encontrada.', 404, 'not_found')
        body = {
          cliente_id: row.cliente_id, placa: row.placa, marca: row.marca,
          modelo: row.modelo, ano: row.ano, cor: row.cor, km_atual: payload.km_atual,
        }
      }

      const result = await invokeApi<{ data: any }>('PATCH', route, body)
      return { data: this.returning ? normalizeRow(result.data) : null, error: null }
    }

    if (this.action === 'delete') {
      if (!idFilter) throw new ApiError('O registro precisa ser identificado antes de remover.', 422, 'id_required')
      const id = encodeURIComponent(String(idFilter.value))
      if (this.table === 'os_fotos') throw new ApiError('A remo├º├úo de fotos aguarda a integra├º├úo do Google Drive.', 503, 'drive_not_configured')
      const route = this.table === 'os_itens' ? '/items/' + id : TABLE_ROUTES[this.table] + '/' + id
      await invokeApi('DELETE', route)
      return { data: null, error: null }
    }

    return { data: null, error: { message: 'Opera├º├úo n├úo suportada.' } }
  }
}

const storageStub = {
  from(bucket: string) {
    return {
      async upload(_path: string, _file: Blob, _options?: { contentType?: string }) {
        return { data: null, error: new ApiError('O armazenamento ' + bucket + ' ainda n├úo foi conectado ao Google Drive. Nenhum arquivo foi enviado.', 503, 'drive_not_configured') }
      },
      getPublicUrl(_path: string) { return { data: { publicUrl: '' } } },
      async remove(_paths: string[]) {
        return { data: null, error: new ApiError('A remo├º├úo de fotos ficar├í dispon├¡vel ap├│s a integra├º├úo do Google Drive.', 503, 'drive_not_configured') }
      },
    }
  },
}

export const supabaseConfigurado = true

export const supabase = {
  from(table: string) { return new QueryBuilder(table) },
  storage: storageStub,
  async rpc(name: string, _args: Record<string, unknown> = {}) {
    try {
      if (name === 'renovar_convite') {
        const result = await invokeApi<{ codigo_convite: string }>('POST', '/workshop/invite/rotate', {})
        return { data: result.codigo_convite, error: null }
      }
      if (name === 'orcamento_publico') {
        const token = String(_args.p_token ?? '')
        const result = await invokePublicApi<{ data: any }>('GET', '/quote/' + encodeURIComponent(token))
        return { data: result.data ?? null, error: null }
      }
      if (name === 'responder_orcamento') {
        const token = String(_args.p_token ?? '')
        const approve = _args.p_aprovar === true
        const result = await invokePublicApi<{ data: string }>(
          'POST',
          '/quote/' + encodeURIComponent(token) + '/respond',
          { p_aprovar: approve },
        )
        return { data: result.data, error: null }
      }
      throw new ApiError('Opera├º├úo antiga ainda n├úo migrada.', 501, 'rpc_not_migrated')
    } catch (cause) {
      return { data: null, error: errorOf(cause) }
    }
  },
}
