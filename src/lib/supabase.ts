import type { SupabaseClient } from '@supabase/supabase-js'
import { account, ID, invokeApi, invokePublicApi, notifyAuthChanged, publicQuotePhotoUrl, ApiError } from './appwrite'
import { createSignedUrls as createSignedUrlBatch } from './signedUrls'

type CompatError = { message: string; code?: string; status?: number }
type CompatResult = { data: any; error: CompatError | null; count?: number; meta?: any }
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
  pagamentos_assinatura: '/billing/payments',
  planos_cobranca: '/billing/plans',
  notificacoes_cobranca: '/notifications',
  oficina_funcionalidades: '/workshop/features',
  solicitacoes_melhorias: '/support/requests',
  admin_auditoria_cadastros: '/admin/diagnostics',
  alertas_seguranca: '/admin/alerts',
  asaas_webhook_eventos: '',
  comprovantes_assinatura: '',
  configuracao_pix: '',
  eventos_cobranca: '',
  movimentacoes_estoque: '/parts',
  os_historico_atribuicao: '/orders',
  os_observacoes: '/orders',
}

function adminListPath(base: string, args: Record<string, unknown>) {
  const params = new URLSearchParams()
  if (args.p_pagina != null) params.set('pagina', String(args.p_pagina))
  if (args.p_por_pagina != null) params.set('por_pagina', String(args.p_por_pagina))
  if (args.p_busca != null && String(args.p_busca).trim()) params.set('busca', String(args.p_busca).trim())
  if (args.p_oficina_id != null && String(args.p_oficina_id).trim()) params.set('oficina_id', String(args.p_oficina_id).trim())
  if (args.p_status != null && String(args.p_status).trim()) params.set('status', String(args.p_status).trim())
  if (args.p_plano != null && String(args.p_plano).trim()) params.set('plano', String(args.p_plano).trim())
  const query = params.toString()
  return query ? base + '?' + query : base
}

function errorOf(cause: unknown): CompatError {
  if (cause instanceof ApiError) {
    return { message: cause.message, code: cause.code, status: cause.status }
  }
  return {
    message: cause instanceof Error ? cause.message : 'N+�o foi poss+�vel concluir a opera+�+�o.',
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
  private orGroups: Filter[][] = []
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
  or(expression: string): this {
    const alternatives = String(expression ?? '').split(',').map((part) => part.trim()).filter(Boolean)
    if (!alternatives.length) return this
    const group = alternatives.map((part) => {
      const match = /^([A-Za-z_][A-Za-z0-9_]*)\.ilike\.(.*)$/.exec(part)
      if (!match) throw new ApiError('Filtro OR invalido ou nao suportado.', 422, 'invalid_or_filter')
      return { column: match[1], operator: 'ilike' as const, value: match[2] }
    })
    this.orGroups.push(group)
    return this
  }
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
    let result = rows.filter((row) =>
      this.filters.every((filter) => matches(row, filter)) &&
      this.orGroups.every((group) => group.some((filter) => matches(row, filter)))
    )
    result = sortRows(result, this.sorts)
    if (this.maxRows !== null) result = result.slice(0, this.maxRows)
    return result
  }

  private queryRoute(): string {
    const route = TABLE_ROUTES[this.table]
    if (!route) throw new ApiError('Tabela ainda n+�o foi migrada.', 501, 'table_not_migrated')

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
    if (this.table === 'os_historico_atribuicao' || this.table === 'os_observacoes') {
      const orderId = this.filters.find((filter) => filter.column === 'os_id' && filter.operator === 'eq')
      if (orderId) {
        const suffix = this.table === 'os_historico_atribuicao' ? 'assignment-history' : 'observations'
        return '/orders/' + encodeURIComponent(String(orderId.value)) + '/' + suffix
      }
    }
    if (this.table === 'movimentacoes_estoque') {
      const partId = this.filters.find((filter) => filter.column === 'peca_id' && filter.operator === 'eq')
      if (partId) return '/parts/' + encodeURIComponent(String(partId.value)) + '/stock-history'
    }
    if (this.table === 'lembretes') {
      const pending = this.filters.find((filter) => filter.column === 'enviado' && filter.operator === 'eq')
      if (pending) return pending.value === false ? '/reminders?pending=true' : '/reminders?pending=false'
    }
    if (this.table === 'planos_cobranca') return '/billing/plans'
    if (this.table === 'notificacoes_cobranca') return '/notifications'
    if (this.table === 'oficina_funcionalidades') {
      const officeFilter = this.filters.some((filter) => filter.column === 'oficina_id' && filter.operator === 'eq')
      return officeFilter ? '/workshop/features' : '/admin/features'
    }
    if (this.table === 'solicitacoes_melhorias') {
      const officeFilter = this.filters.some((filter) => filter.column === 'oficina_id' && filter.operator === 'eq')
      return officeFilter ? '/support/requests' : '/admin/support/requests'
    }
    if (this.table === 'pagamentos_assinatura') {
      const officeFilter = this.filters.some((filter) => filter.column === 'oficina_id' && filter.operator === 'eq')
      return officeFilter ? '/billing/payments' : '/admin/payments'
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
        const logo = await invokeApi<any>('GET', '/workshop/logo')
        if (response) response.logo_url = logo.logo_url ?? logo.data?.logo_url ?? null
      } else if (this.table === 'usuarios' && this.filters.some((filter) => filter.column === 'id' && filter.operator === 'eq')) {
        const result = await invokeApi<any>('GET', '/session')
        const profile = result.profile
        // O logo é opcional: com troca de senha pendente/expirada a API
        // bloqueia a rota, e isso não pode impedir carregar o perfil.
        const logo = profile ? await invokeApi<any>('GET', '/workshop/logo').catch(() => null) : null
        response = profile ? {
          ...profile.user,
          id: profile.user.id,
          oficina_id: profile.oficina.id,
          papel: profile.user.papel === 'mecanico' ? 'funcionario' : profile.user.papel,
          oficinas: {
            ...profile.oficina,
            logo_url: logo?.logo_url ?? logo?.data?.logo_url ?? null,
          },
        } : null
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
        if (!orderId) throw new ApiError('A ordem de servi+�o +� obrigat+�ria.', 422, 'order_required')
        route = '/orders/' + encodeURIComponent(String(orderId)) + '/items'
        const { os_id: _osId, ...item } = payload
        data = item
      }
      if (this.table === 'os_fotos') {
        const originalPath = String(payload?.path ?? payload?.id ?? '')
        const photoId = photoIdsByUploadPath.get(originalPath) ?? originalPath
        if (!photoId) throw new ApiError('A foto precisa ser enviada antes de salvar seus dados.', 422, 'photo_upload_required')
        const result = await invokeApi<{ data: any }>('PATCH', '/photos/' + encodeURIComponent(photoId), {
          legenda: payload?.legenda ?? null,
        })
        return { data: this.returning ? normalizeRow(result.data) : null, error: null }
      }
      if (this.table === 'os_observacoes') {
        route = '/orders/' + encodeURIComponent(String(payload?.os_id ?? '')) + '/observations'
        data = { texto: payload?.texto }
      }
      if (this.table === 'solicitacoes_melhorias') route = '/support/requests'
      if (this.table === 'oficina_funcionalidades') route = '/admin/features'
      if (!route) throw new ApiError('Tabela ainda n+�o foi migrada.', 501, 'table_not_migrated')
      const result = await invokeApi<{ data: any }>('POST', route, data)
      return { data: this.returning ? normalizeRow(result.data) : null, error: null }
    }

    if (this.action === 'update') {
      const id = idFilter ? encodeURIComponent(String(idFilter.value)) : ''
      const planFilter = this.filters.find((filter) => filter.column === 'plano' && filter.operator === 'eq')
      if (!idFilter && !(this.table === 'planos_cobranca' && planFilter)) {
        throw new ApiError('O registro precisa ser identificado antes de atualizar.', 422, 'id_required')
      }
      let route = TABLE_ROUTES[this.table] + '/' + id
      let body = payload

      if (this.table === 'ordens_servico' && payload?.status) route = '/orders/' + id + '/status'
      if (this.table === 'os_itens') route = '/items/' + id
      if (this.table === 'oficinas') {
        if (payload?.logo_url !== undefined) {
          cachedLogoDataUrl = String(payload.logo_url ?? '')
          delete body.logo_url
          if (Object.keys(body).length === 0) {
            return { data: null, error: null }
          }
        }
        route = '/workshop/settings'
      }
      if (this.table === 'os_fotos') throw new ApiError('Use o fluxo de upload seguro do Google Drive para alterar fotos.', 422, 'photo_upload_route_required')
      if (this.table === 'planos_cobranca') {
        if (!planFilter) throw new ApiError('Identifique o plano que ser� atualizado.', 422, 'plan_required')
        route = '/admin/plans/' + encodeURIComponent(String(planFilter.value))
      }
      if (this.table === 'notificacoes_cobranca') route = '/notifications/' + id
      if (this.table === 'solicitacoes_melhorias') route = '/admin/support/requests/' + id
      if (this.table === 'oficina_funcionalidades') route = '/admin/features/' + id

      if (this.table === 'motos' && payload?.km_atual !== undefined && Object.keys(payload).length === 1) {
        const current = await invokeApi<{ data: any }>('GET', '/motorcycles')
        const targetId = idFilter?.value
        const row = toArray(current.data).find((item) => item.id === targetId)
        if (!row) throw new ApiError('Moto n+�o encontrada.', 404, 'not_found')
        body = {
          cliente_id: row.cliente_id, placa: row.placa,
          tipo_veiculo: row.tipo_veiculo ?? 'moto',
          marca: row.marca, modelo: row.modelo, ano: row.ano,
          cor: row.cor, km_atual: payload.km_atual,
        }
      }

      const result = await invokeApi<{ data: any }>('PATCH', route, body)
      return { data: this.returning ? normalizeRow(result.data) : null, error: null }
    }

    if (this.action === 'delete') {
      if (!idFilter) throw new ApiError('O registro precisa ser identificado antes de remover.', 422, 'id_required')
      const id = encodeURIComponent(String(idFilter.value))
      if (this.table === 'os_fotos') return { data: null, error: null }
      const route = this.table === 'os_itens'
        ? '/items/' + id
        : TABLE_ROUTES[this.table] + '/' + id
      if (this.table === 'solicitacoes_melhorias' || this.table === 'notificacoes_cobranca' || this.table === 'oficina_funcionalidades') {
        throw new ApiError('A remo��o deste registro n�o est� dispon�vel neste fluxo.', 405, 'delete_not_supported')
      }
      await invokeApi('DELETE', route)
      return { data: null, error: null }
    }

    return { data: null, error: { message: 'Opera+�+�o n+�o suportada.' } }
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('N�o foi poss�vel ler o arquivo selecionado.'))
    reader.onload = () => {
      const result = String(reader.result ?? '')
      const encoded = result.includes(',') ? result.slice(result.indexOf(',') + 1) : result
      resolve(encoded)
    }
    reader.readAsDataURL(blob)
  })
}

let cachedLogoDataUrl = ''
const photoIdsByUploadPath = new Map<string, string>()

const storageStub = {
  from(bucket: string) {
    return {
      async upload(path: string, file: Blob, options?: { contentType?: string; upsert?: boolean }) {
        if (bucket === 'logos') {
          try {
            const mimeType = options?.contentType || file.type || 'image/jpeg'
            const result = await invokeApi<any>('POST', '/workshop/logo', {
              mime_type: mimeType,
              bytes_base64: await blobToBase64(file),
            })
            cachedLogoDataUrl = String(result.logo_url ?? result.data?.logo_url ?? '')
            return {
              data: { path: 'logo', fullPath: 'logo', id: 'logo' },
              error: null,
            }
          } catch (cause) {
            return { data: null, error: errorOf(cause) }
          }
        }
        if (bucket !== 'os-fotos') {
          return { data: null, error: new ApiError('Armazenamento n�o suportado.', 503, 'bucket_not_supported') }
        }
        try {
          const pieces = String(path).split('/').filter(Boolean)
          const orderId = pieces.length >= 3 ? pieces[1] : ''
          if (!orderId) throw new ApiError('Caminho de foto inv�lido.', 422, 'invalid_photo_path')
          const mimeType = options?.contentType || (file as File).type || 'image/jpeg'
          const initialized = await invokeApi<any>('POST', '/orders/' + encodeURIComponent(orderId) + '/photos/init', {
            nome_arquivo: (file as File).name || pieces[pieces.length - 1],
            mime_type: mimeType,
            tamanho_bytes: file.size,
          })
          const init = initialized.data ?? initialized
          const photoId = String(init.photoId ?? '')
          const uploadToken = String(init.uploadToken ?? '')
          const chunkSize = Number(init.chunkSize || 1024 * 1024)
          if (!photoId || !uploadToken || !Number.isSafeInteger(chunkSize) || chunkSize < 1) {
            throw new ApiError('O servidor n�o iniciou o upload da foto corretamente.', 502, 'photo_upload_init_failed')
          }
          let offset = 0
          while (offset < file.size) {
            const chunk = file.slice(offset, Math.min(offset + chunkSize, file.size))
            const bytesBase64 = await blobToBase64(chunk)
            const result = await invokeApi<any>('POST', '/photos/' + encodeURIComponent(photoId) + '/chunk', {
              upload_token: uploadToken,
              start_byte: offset,
              bytes_base64: bytesBase64,
            })
            const progress = result.data ?? result
            if (progress.complete) {
              offset = file.size
            } else {
              const nextByte = Number(progress.nextByte)
              if (!Number.isSafeInteger(nextByte) || nextByte <= offset || nextByte > file.size) {
                throw new ApiError('O servidor retornou uma posi��o de envio inv�lida.', 502, 'photo_upload_offset_invalid')
              }
              offset = nextByte
            }
          }
          photoIdsByUploadPath.set(String(path), photoId)
          return { data: { path, id: photoId }, error: null }
        } catch (cause) {
          return { data: null, error: errorOf(cause) }
        }
      },
      getPublicUrl(_path: string) {
        return { data: { publicUrl: bucket === 'logos' ? cachedLogoDataUrl : '' } }
      },
      async createSignedUrl(path: string, _expiresIn = 3600) {
        try {
          if (bucket === 'logos') {
            const result = await invokeApi<any>('GET', '/workshop/logo')
            cachedLogoDataUrl = String(result.logo_url ?? result.data?.logo_url ?? '')
            return { data: { signedUrl: cachedLogoDataUrl }, error: null }
          }
          if (bucket !== 'os-fotos') throw new ApiError('Bucket n�o suportado.', 503, 'bucket_not_supported')
          const result = await invokeApi<any>('GET', '/photos/' + encodeURIComponent(path) + '/content')
          const file = result.data ?? result
          return {
            data: {
              signedUrl: 'data:' + file.mimeType + ';base64,' + file.dataBase64,
            },
            error: null,
          }
        } catch (cause) {
          return { data: null, error: errorOf(cause) }
        }
      },
      async createSignedUrls(paths: string[], expiresIn = 3600) {
        if (bucket !== 'os-fotos' && bucket !== 'logos') {
          return { data: null, error: new ApiError('Bucket não suportado.', 503, 'bucket_not_supported') }
        }
        return createSignedUrlBatch(paths, (path) =>
          storageStub.from(bucket).createSignedUrl(path, expiresIn),
        )
      },
      async remove(paths: string[]) {
        try {
          if (bucket === 'logos') {
            throw new ApiError('A remo��o da logo deve ser feita pela configura��o da oficina.', 405, 'logo_delete_not_supported')
          }
          if (bucket !== 'os-fotos') throw new ApiError('Bucket n�o suportado.', 503, 'bucket_not_supported')
          for (const path of paths) {
            const normalizedPath = String(path)
            const photoId = photoIdsByUploadPath.get(normalizedPath) ?? normalizedPath
            await invokeApi('DELETE', '/photos/' + encodeURIComponent(photoId))
            photoIdsByUploadPath.delete(normalizedPath)
          }
          return { data: paths.map((path) => ({ name: path })), error: null }
        } catch (cause) {
          return { data: null, error: errorOf(cause) }
        }
      },
    }
  },
}

function mapUser(user: any): any {
  return {
    id: user.$id,
    email: user.email,
    user_metadata: user.prefs ?? {},
    app_metadata: {},
    aud: 'authenticated',
    created_at: user.$createdAt ?? new Date().toISOString(),
    email_confirmed_at: user.emailVerification ? user.$updatedAt : null,
  }
}

function mapSession(user: any, session: any = null): any {
  return {
    access_token: 'appwrite-session',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: session?.expire ? Math.floor(new Date(session.expire).getTime() / 1000) : undefined,
    refresh_token: 'appwrite-session',
    user: mapUser(user),
  }
}

async function currentSession(): Promise<any> {
  const params = new URLSearchParams(window.location.search)
  const userId = params.get('userId')
  const secret = params.get('secret')
  if (userId && secret && params.has('verification')) {
    await account.updateEmailVerification({ userId, secret })
    params.delete('userId')
    params.delete('secret')
    params.delete('verification')
    const suffix = params.toString()
    window.history.replaceState({}, '', window.location.pathname + (suffix ? '?' + suffix : '') + window.location.hash)
  }
  const user = await account.get()
  const session = await account.getSession({ sessionId: 'current' }).catch(() => null)
  return mapSession(user, session)
}

const authCompat: any = {
  async getSession() {
    try {
      return { data: { session: await currentSession() }, error: null }
    } catch (cause) {
      const code = Number((cause as any)?.code) === 401 ? 'session_not_found' : undefined
      if (code) return { data: { session: null }, error: null }
      return { data: { session: null }, error: errorOf(cause) }
    }
  },
  onAuthStateChange(callback: (event: string, session: any) => void) {
    let active = true
    const listener = async (event: Event) => {
      const type = (event as CustomEvent<string>).detail ?? 'SIGNED_IN'
      const result = await authCompat.getSession()
      if (active) callback(type, result.data.session)
    }
    window.addEventListener('appwrite-auth-changed', listener)
    void authCompat.getSession().then((result: any) => {
      if (active) callback('INITIAL_SESSION', result.data.session)
    })
    return {
      data: {
        subscription: {
          unsubscribe() {
            active = false
            window.removeEventListener('appwrite-auth-changed', listener)
          },
        },
      },
    }
  },
  async signUp({ email, password, options }: any) {
    let temporarySession = false
    try {
      const user = await account.create({
        userId: ID.unique(),
        email: String(email).trim().toLowerCase(),
        password,
        name: String(options?.data?.nome ?? options?.data?.nome_oficina ?? '').slice(0, 128),
      })
      await account.createEmailPasswordSession({
        email: String(email).trim().toLowerCase(),
        password,
      })
      temporarySession = true
      await account.updatePrefs(options?.data ?? {})
      const url = new URL(options?.emailRedirectTo ?? window.location.origin)
      url.searchParams.delete('verification')
      await invokePublicApi('POST', '/auth/email/verification/request', {
        redirectTo: url.toString(),
      })
      await account.deleteSession({ sessionId: 'current' })
      temporarySession = false
      notifyAuthChanged('SIGNED_OUT')
      return { data: { user: mapUser(user), session: null }, error: null }
    } catch (cause) {
      if (temporarySession) {
        await account.deleteSession({ sessionId: 'current' }).catch(() => null)
      }
      return { data: { user: null, session: null }, error: errorOf(cause) }
    }
  },
  async signInWithPassword({ email, password }: any) {
    try {
      await account.createEmailPasswordSession({
        email: String(email).trim().toLowerCase(),
        password,
      })
      const user = await account.get()
      const internalEmployee = String(email).toLowerCase().endsWith('@login-funcionario.oficiodomotor.invalid')
      if (!user.emailVerification && !internalEmployee) {
        const verificationUrl = new URL(window.location.origin)
        try {
          await invokePublicApi('POST', '/auth/email/verification/request', {
            redirectTo: verificationUrl.toString(),
          })
        } catch {
          await account.deleteSession({ sessionId: 'current' }).catch(() => null)
          throw new ApiError('Seu e-mail ainda não foi confirmado e não foi possível reenviar o link agora. Tente novamente mais tarde.', 403, 'email_not_confirmed')
        }
        await account.deleteSession({ sessionId: 'current' }).catch(() => null)
        throw new ApiError('Seu e-mail ainda não foi confirmado. Enviamos um novo link de confirmação.', 403, 'email_not_confirmed')
      }
      const session = mapSession(user, await account.getSession({ sessionId: 'current' }).catch(() => null))
      notifyAuthChanged('SIGNED_IN')
      return { data: { user: session.user, session }, error: null }
    } catch (cause) {
      return { data: { user: null, session: null }, error: errorOf(cause) }
    }
  },
  async signOut() {
    try {
      await account.deleteSession({ sessionId: 'current' })
      notifyAuthChanged('SIGNED_OUT')
      return { error: null }
    } catch (cause) {
      const code = Number((cause as any)?.code)
      if (code === 401 || code === 404) {
        notifyAuthChanged('SIGNED_OUT')
        return { error: null }
      }
      return { error: errorOf(cause) }
    }
  },
  async resetPasswordForEmail(email: string, options: any = {}) {
    try {
      await invokePublicApi('POST', '/auth/email/recovery/request', {
        email: String(email).trim().toLowerCase(),
        redirectTo: options.redirectTo ?? window.location.origin,
      })
      return { data: {}, error: null }
    } catch (cause) {
      return { data: null, error: errorOf(cause) }
    }
  },
  async updateUser(attributes: any) {
    try {
      const params = new URLSearchParams(window.location.search)
      const emailVerificationToken = params.get('emailVerificationToken')
      const passwordRecoveryToken = params.get('passwordRecoveryToken')
      if (emailVerificationToken) {
        const confirmation = await invokePublicApi<{ emailVerification?: boolean }>(
          'POST',
          '/auth/email/verification/confirm',
          { token: emailVerificationToken },
        )
        if (confirmation?.emailVerification !== true) {
          throw new ApiError(
            'O servidor ainda não confirmou a verificação do e-mail. Tente novamente.',
            502,
            'verification_not_persisted',
          )
        }
        params.delete('emailVerificationToken')
        window.history.replaceState({}, '', window.location.pathname + (params.toString() ? '?' + params.toString() : ''))
        notifyAuthChanged('EMAIL_VERIFIED')
        return { data: { user: null }, error: null }
      }
      if (passwordRecoveryToken) {
        await invokePublicApi('POST', '/auth/email/recovery/complete', {
          token: passwordRecoveryToken,
          password: attributes.password,
        })
        params.delete('passwordRecoveryToken')
        window.history.replaceState({}, '', window.location.pathname + (params.toString() ? '?' + params.toString() : ''))
        notifyAuthChanged('PASSWORD_RECOVERY')
        return { data: { user: null }, error: null }
      }
      const userId = params.get('userId')
      const secret = params.get('secret')
      if (userId && secret && params.get('verification') === '1') {
        await account.updateEmailVerification({ userId, secret })
        params.delete('userId')
        params.delete('secret')
        params.delete('verification')
        window.history.replaceState({}, '', window.location.pathname + (params.toString() ? '?' + params.toString() : ''))
        notifyAuthChanged('EMAIL_VERIFIED')
        return { data: { user: null }, error: null }
      }
      if (userId && secret) {
        await account.updateRecovery({ userId, secret, password: attributes.password })
        params.delete('userId')
        params.delete('secret')
        window.history.replaceState({}, '', window.location.pathname + (params.toString() ? '?' + params.toString() : ''))
        notifyAuthChanged('PASSWORD_RECOVERY')
        return { data: { user: null }, error: null }
      }
      await account.updatePassword({ password: attributes.password })
      notifyAuthChanged('USER_UPDATED')
      return { data: { user: mapUser(await account.get()) }, error: null }
    } catch (cause) {
      return { data: { user: null }, error: errorOf(cause) }
    }
  },
}

const functionsCompat: any = {
  async invoke(name: string, options: any = {}) {
    try {
      const body = options.body ?? {}
      if (name === 'criar-cobranca-pix') {
        const result = await invokeApi<any>('POST', '/billing/pix', body)
        return { data: { success: true, ...result }, error: null }
      }
      if (name === 'gerenciar-acesso-funcionario') {
        const action = String(body.acao ?? '')
        if (action === 'criar') {
          const result = await invokeApi<any>('POST', '/workshop/employees', {
            nome: body.nome ?? body.p_nome,
            usuario_login: body.usuario_login ?? body.p_usuario_login,
          })
          return { data: result, error: null }
        }
        if (action === 'redefinir') {
          const id = body.funcionario_id ?? body.p_funcionario_id
          const result = await invokeApi<any>('POST', '/workshop/employees/' + encodeURIComponent(String(id)) + '/credentials', {
            usuario_login: body.usuario_login ?? body.p_usuario_login,
          })
          return { data: result, error: null }
        }
        if (action === 'trocar_senha') {
          const result = await invokeApi<any>('POST', '/workshop/employee/password', {
            senha_nova: body.senha_nova,
          })
          return { data: result, error: null }
        }
      }
      if (name === 'orcamento-fotos') {
        const token = String(body.token ?? '')
        const result = await invokePublicApi<any>('GET', '/quote/' + encodeURIComponent(token))
        const quote = result.data
        const photos = Array.isArray(quote?.fotos)
          ? quote.fotos.map((photo: any) => ({
              ...photo,
              path: photo.id,
              url: publicQuotePhotoUrl(token, photo.id),
            }))
          : []
        return { data: { fotos: photos }, error: null }
      }
      throw new ApiError('Fun��o antiga ainda n�o migrada.', 501, 'function_not_migrated')
    } catch (cause) {
      return { data: null, error: errorOf(cause) }
    }
  },
}

export const supabaseConfigurado = true

export const supabase = ({
  from(table: string) { return new QueryBuilder(table) },
  auth: authCompat,
  functions: functionsCompat,
  storage: storageStub,
  async rpc(name: string, args: Record<string, unknown> = {}) {
    try {
      if (name === 'renovar_convite') {
        const result = await invokeApi<{ codigo_convite: string }>('POST', '/workshop/invite/rotate', {})
        return { data: result.codigo_convite, error: null }
      }
      if (name === 'orcamento_publico') {
        const token = String(args.p_token ?? '')
        const result = await invokePublicApi<{ data: any }>('GET', '/quote/' + encodeURIComponent(token))
        return { data: result.data ?? null, error: null }
      }
      if (name === 'responder_orcamento') {
        const token = String(args.p_token ?? '')
        const approve = args.p_aprovar === true
        const result = await invokePublicApi<{ data: string }>(
          'POST',
          '/quote/' + encodeURIComponent(token) + '/respond',
          { approve },
        )
        return { data: result.data, error: null }
      }
      if (name === 'iniciar_trial_oficina') {
        const result = await invokeApi<any>('POST', '/onboarding/workshop', {
          oficinaNome: args.p_nome,
          nome: args.p_usuario_nome,
          telefone: args.p_telefone,
          plano: args.p_plano,
          tipoAtendimento: args.p_tipo_atendimento ?? 'moto',
        })
        return { data: result, error: null }
      }
      if (name === 'registrar_alerta_trial_repetido') {
        const result = await invokeApi<any>('POST', '/onboarding/trial-repeated', {})
        return { data: result, error: null }
      }
      if (name === 'solicitar_cancelamento_assinatura') {
        const result = await invokeApi<any>('POST', '/billing/cancel', {})
        return { data: result, error: null }
      }
      if (name === 'atribuir_funcionario_os') {
        const result = await invokeApi<any>('POST', '/orders/' + encodeURIComponent(String(args.p_os)) + '/assignment', {
          funcionario_id: args.p_funcionario ?? null,
        })
        return { data: result, error: null }
      }
      if (name === 'funcionario_atualizar_status_os') {
        const result = await invokeApi<any>('PATCH', '/orders/' + encodeURIComponent(String(args.p_os)) + '/status', {
          status: args.p_status,
        })
        return { data: result, error: null }
      }
      if (name === 'ajustar_estoque_peca') {
        const result = await invokeApi<any>('POST', '/parts/' + encodeURIComponent(String(args.p_peca_id)) + '/stock-adjustments', {
          nova_quantidade: args.p_nova_quantidade,
          motivo: args.p_motivo,
        })
        return { data: result, error: null }
      }
      if (name === 'renovar_link_orcamento') {
        const result = await invokeApi<any>('POST', '/orders/' + encodeURIComponent(String(args.p_os_id)) + '/quote-link', {})
        return { data: result.token, error: null }
      }
      if (name === 'admin_eh_admin') {
        const result = await invokeApi<any>('GET', '/admin/access')
        return { data: result.isAdmin === true, error: null }
      }

      if (name === 'admin_listar_oficinas') {
        const result = await invokeApi<any>('GET', adminListPath('/admin/offices', args))
        return { data: result.data, error: null, meta: result.meta ?? null }
      }
      if (name === 'admin_listar_usuarios') {
        const result = await invokeApi<any>('GET', adminListPath('/admin/users', args))
        return { data: result.data, error: null, meta: result.meta ?? null }
      }
      if (name === 'admin_metricas') {
        const result = await invokeApi<any>('GET', '/admin/metrics')
        return { data: result.data, error: null }
      }
      if (name === 'admin_listar_auditoria') {
        const result = await invokeApi<any>('GET', adminListPath('/admin/audit', args))
        return { data: result.data, error: null, meta: result.meta ?? null }
      }
      if (name === 'admin_listar_alertas_seguranca') {
        const result = await invokeApi<any>('GET', adminListPath('/admin/alerts', args))
        return { data: result.data, error: null, meta: result.meta ?? null }
      }
      if (name === 'admin_listar_pagamentos') {
        const result = await invokeApi<any>('GET', adminListPath('/admin/payments', args))
        return { data: result.data, error: null, meta: result.meta ?? null }
      }
      if (name === 'admin_listar_lembretes_cobranca') {
        const result = await invokeApi<any>('GET', '/admin/billing-reminders/preview')
        return { data: result.data, error: null, meta: result.meta ?? null }
      }
      if (name === 'admin_listar_solicitacoes') {
        const result = await invokeApi<any>('GET', adminListPath('/admin/support/requests', args))
        return { data: result.data, error: null, meta: result.meta ?? null }
      }
      if (name === 'admin_listar_recursos') {
        const result = await invokeApi<any>('GET', adminListPath('/admin/features', args))
        return { data: result.data, error: null, meta: result.meta ?? null }
      }
      if (name === 'admin_marcar_alerta_seguranca_revisado') {
        const result = await invokeApi<any>('PATCH', '/admin/alerts/' + encodeURIComponent(String(args.p_alerta_id)) + '/review', {})
        return { data: result, error: null }
      }
      if (name === 'admin_atualizar_oficina') {
        const result = await invokeApi<any>('PATCH', '/admin/offices/' + encodeURIComponent(String(args.p_oficina_id)), {
          plano: args.p_plano,
          status: args.p_status,
        })
        return { data: result, error: null }
      }
      if (name === 'admin_diagnosticar_cadastro') {
        const result = await invokeApi<any>('POST', '/admin/diagnostics', { email: args.p_email })
        return { data: result.data, error: null }
      }
      if (name === 'admin_reassociar_dono_oficina') {
        const result = await invokeApi<any>('POST', '/admin/reassign-owner', {
          email: args.p_email,
          oficina_id: args.p_oficina_id,
          nome: args.p_nome,
          motivo: args.p_motivo,
        })
        return { data: result.oficina_id, error: null }
      }
      if (name === 'admin_liberar_reserva_trial') {
        const result = await invokeApi<any>('POST', '/admin/release-trial', {
          email: args.p_email,
          liberar_email: args.p_liberar_email,
          liberar_telefone: args.p_liberar_telefone,
          motivo: args.p_motivo,
        })
        return { data: result, error: null }
      }
      throw new ApiError('Opera��o antiga ainda n�o migrada.', 501, 'rpc_not_migrated')
    } catch (cause) {
      return { data: null, error: errorOf(cause) }
    }
  },
} as unknown as SupabaseClient)
