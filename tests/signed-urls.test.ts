import { describe, expect, it } from 'vitest'
import { createSignedUrls } from '../src/lib/signedUrls'

describe('URLs assinadas de fotos', () => {
  it('gera uma URL por caminho, preservando o caminho original', async () => {
    const requested: string[] = []
    const result = await createSignedUrls(['photo-1', 'photo-2'], async (path) => {
      requested.push(path)
      return { data: { signedUrl: 'data:image/jpeg;base64,' + path }, error: null }
    })

    expect(requested).toEqual(['photo-1', 'photo-2'])
    expect(result.error).toBeNull()
    expect(result.data).toEqual([
      { path: 'photo-1', signedUrl: 'data:image/jpeg;base64,photo-1', error: null },
      { path: 'photo-2', signedUrl: 'data:image/jpeg;base64,photo-2', error: null },
    ])
  })

  it('preserva erro individual e devolve o primeiro erro no resultado', async () => {
    const failure = new Error('Drive indisponível')
    const result = await createSignedUrls(['photo-ok', 'photo-fail'], async (path) => {
      if (path === 'photo-fail') return { data: null, error: failure }
      return { data: { signedUrl: 'data:image/jpeg;base64,ok' }, error: null }
    })

    expect(result.data[0].signedUrl).toContain('base64,ok')
    expect(result.data[1]).toEqual({ path: 'photo-fail', signedUrl: null, error: failure })
    expect(result.error).toBe(failure)
  })
})
