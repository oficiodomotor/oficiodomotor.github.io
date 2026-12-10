import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
// @ts-expect-error script de build em JavaScript puro, sem tipos
import { gerarOtaAndroid } from '../scripts/gerar-ota-android.mjs'

const pastasTemporarias: string[] = []

function distDeTeste() {
  const dist = mkdtempSync(join(tmpdir(), 'oficio-ota-'))
  pastasTemporarias.push(dist)
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Ofício do Motor</title>')
  mkdirSync(join(dist, 'assets'))
  writeFileSync(join(dist, 'assets', 'app.js'), 'console.log("oficio")')
  mkdirSync(join(dist, 'downloads'))
  writeFileSync(join(dist, 'downloads', 'OficioDoMotor.apk'), 'apk nao entra no bundle')
  writeFileSync(join(dist, '404.html'), 'fallback nao entra no bundle')
  mkdirSync(join(dist, 'videos'))
  writeFileSync(join(dist, 'videos', 'promocional.mp4'), 'video nao entra no bundle')
  return dist
}

afterEach(() => {
  for (const pasta of pastasTemporarias.splice(0)) {
    rmSync(pasta, { recursive: true, force: true })
  }
})

describe('geração do OTA Android', () => {
  it('gera manifesto no formato do plugin nativo, apontando para o pages.dev', () => {
    const dist = distDeTeste()
    const { manifesto } = gerarOtaAndroid({ distDir: dist })

    expect(manifesto.url).toBe('https://oficiodomotor.pages.dev/ota/android/bundle.zip')
    expect(manifesto.version).toMatch(/^[A-Za-z0-9._-]{1,80}$/)
    expect(manifesto.sha256).toMatch(/^[a-f0-9]{64}$/)

    const bundle = readFileSync(join(dist, 'ota', 'android', 'bundle.zip'))
    expect(createHash('sha256').update(bundle).digest('hex')).toBe(manifesto.sha256)
    expect(JSON.parse(readFileSync(join(dist, 'ota', 'android', 'latest.json'), 'utf8'))).toEqual(manifesto)

    // Assinatura ZIP e conteúdo esperado, sem o próprio OTA, sem
    // /downloads e sem o fallback 404.html.
    expect(bundle.subarray(0, 4).toString('hex')).toBe('504b0304')
    const textoBundle = bundle.toString('latin1')
    expect(textoBundle).toContain('index.html')
    expect(textoBundle).toContain('assets/app.js')
    expect(textoBundle).not.toContain('ota/android')
    expect(textoBundle).not.toContain('downloads/')
    expect(textoBundle).not.toContain('404.html')
    expect(textoBundle).not.toContain('.mp4')
  })

  it('é determinístico: mesmo conteúdo gera mesma versão e mesmo hash', () => {
    const dist = distDeTeste()
    const primeira = gerarOtaAndroid({ distDir: dist }).manifesto
    const segunda = gerarOtaAndroid({ distDir: dist }).manifesto
    expect(segunda).toEqual(primeira)

    writeFileSync(join(dist, 'assets', 'app.js'), 'console.log("versao nova")')
    const terceira = gerarOtaAndroid({ distDir: dist }).manifesto
    expect(terceira.version).not.toBe(primeira.version)
    expect(terceira.sha256).not.toBe(primeira.sha256)
  })
})
