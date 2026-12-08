import { beforeEach, describe, expect, it, vi } from 'vitest'

const { invokeApi } = vi.hoisted(() => ({ invokeApi: vi.fn() }))

vi.mock('../src/lib/appwrite', () => ({
  account: {},
  ID: {},
  invokeApi,
  invokePublicApi: vi.fn(),
  notifyAuthChanged: vi.fn(),
  publicQuotePhotoUrl: vi.fn(() => ''),
  ApiError: class ApiError extends Error {
    status: number
    code: string
    constructor(message: string, status: number, code: string) {
      super(message)
      this.status = status
      this.code = code
    }
  },
}))

import { supabase } from '../src/lib/supabase'
import { variantesBuscaPlaca } from '../src/lib/formatos'

describe('filtros OR no adaptador Appwrite', () => {
  beforeEach(() => invokeApi.mockReset())

  it('combina alternativas de placa com OR e tipo de veículo com AND', async () => {
    invokeApi.mockResolvedValue({
      data: [
        { id: 'antiga', placa: 'ABC1234', tipo_veiculo: 'moto' },
        { id: 'formatada', placa: 'ABC-1234', tipo_veiculo: 'moto' },
        { id: 'outra-placa', placa: 'XYZ9999', tipo_veiculo: 'moto' },
        { id: 'outro-tipo', placa: 'ABC1234', tipo_veiculo: 'carro' },
      ],
    })

    const variantes = variantesBuscaPlaca('ABC1234')
    const { data, error } = await (supabase as any)
      .from('motos')
      .select('id, placa, tipo_veiculo')
      .or(variantes.map((placa) => `placa.ilike.%${placa}%`).join(','))
      .in('tipo_veiculo', ['moto'])
      .limit(8)

    expect(error).toBeNull()
    expect(data.map((veiculo: { id: string }) => veiculo.id)).toEqual(['antiga', 'formatada'])
    expect(invokeApi).toHaveBeenCalledWith('GET', '/motorcycles')
  })
})
