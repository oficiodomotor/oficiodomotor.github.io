// Testes do manifesto/verificação de backup usando somente arquivos
// fictícios em diretório temporário. Nenhum dado real, nenhuma rede,
// nenhum acesso a produção.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
// @ts-expect-error biblioteca .mjs sem tipos, exercitada como o CLI a usa
import { gerarManifesto, validarManifesto, verificarManifesto } from '../scripts/backup-manifest-lib.mjs'

const execFileAsync = promisify(execFile)
const scripts = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts')

let dir: string

async function arquivo(relativo: string, conteudo: string) {
  const full = path.join(dir, relativo)
  await mkdir(path.dirname(full), { recursive: true })
  await writeFile(full, conteudo, 'utf8')
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'backup-ficticio-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('gerarManifesto', () => {
  it('lista arquivos aninhados ordenados com sha256 e tamanhos corretos', async () => {
    await arquivo('b.txt', 'beta')
    await arquivo('pasta/a.txt', 'alfa')
    await arquivo('pasta/sub/c.bin', '')

    const manifesto = await gerarManifesto(dir)

    expect(manifesto.formato).toBe(1)
    expect(manifesto.algoritmo).toBe('sha256')
    expect(manifesto.total_arquivos).toBe(3)
    expect(manifesto.total_bytes).toBe(8)
    expect(manifesto.arquivos.map((a: any) => a.path)).toEqual([
      'b.txt',
      'pasta/a.txt',
      'pasta/sub/c.bin',
    ])
    const alfa = manifesto.arquivos.find((a: any) => a.path === 'pasta/a.txt')
    expect(alfa.bytes).toBe(4)
    expect(alfa.sha256).toBe(createHash('sha256').update('alfa').digest('hex'))
    // Não vaza o caminho absoluto da máquina no manifesto.
    expect(JSON.stringify(manifesto)).not.toContain(dir)
  })

  it('diretório vazio gera manifesto vazio válido', async () => {
    const manifesto = await gerarManifesto(dir)
    expect(manifesto.total_arquivos).toBe(0)
    expect(manifesto.arquivos).toEqual([])
    expect((await verificarManifesto(dir, manifesto)).ok).toBe(true)
  })

  it('ignora links simbólicos', async () => {
    await arquivo('real.txt', 'conteudo ficticio')
    await symlink(path.join(dir, 'real.txt'), path.join(dir, 'atalho.txt')).catch(() => {
      // Alguns ambientes não permitem criar link; o caso é coberto onde permite.
    })
    const manifesto = await gerarManifesto(dir)
    expect(manifesto.arquivos.map((a: any) => a.path)).toEqual(['real.txt'])
  })

  it('recusa diretório inexistente', async () => {
    await expect(gerarManifesto(path.join(dir, 'nao-existe'))).rejects.toThrow(
      'Diretório não encontrado',
    )
  })
})

describe('verificarManifesto', () => {
  it('aprova diretório íntegro e detecta alterado, faltando e extra', async () => {
    await arquivo('um.txt', 'um')
    await arquivo('dois.txt', 'dois')
    const manifesto = await gerarManifesto(dir)

    expect(await verificarManifesto(dir, manifesto)).toEqual({
      ok: true,
      verificados: 2,
      faltando: [],
      alterados: [],
      extras: [],
    })

    await arquivo('um.txt', 'UM ADULTERADO')
    await rm(path.join(dir, 'dois.txt'))
    await arquivo('tres.txt', 'extra')

    expect(await verificarManifesto(dir, manifesto)).toEqual({
      ok: false,
      verificados: 0,
      faltando: ['dois.txt'],
      alterados: ['um.txt'],
      extras: ['tres.txt'],
    })
  })

  it('aceita manifesto antigo (sem formato, com diretorio absoluto)', async () => {
    await arquivo('legado.txt', 'legado')
    const atual = await gerarManifesto(dir)
    const antigo = {
      gerado_em: atual.gerado_em,
      diretorio: '/caminho/qualquer',
      total_arquivos: atual.total_arquivos,
      total_bytes: atual.total_bytes,
      arquivos: atual.arquivos,
    }
    expect((await verificarManifesto(dir, antigo)).ok).toBe(true)
  })
})

describe('validarManifesto', () => {
  const base = {
    formato: 1,
    algoritmo: 'sha256',
    total_arquivos: 1,
    total_bytes: 1,
    arquivos: [{ path: 'a.txt', bytes: 1, sha256: 'a'.repeat(64) }],
  }

  it('recusa caminho com .., absoluto, duplicado e hash inválido', () => {
    expect(() =>
      validarManifesto({ ...base, arquivos: [{ ...base.arquivos[0], path: '../fora.txt' }] }),
    ).toThrow('caminho não permitido')
    expect(() =>
      validarManifesto({ ...base, arquivos: [{ ...base.arquivos[0], path: '/etc/passwd' }] }),
    ).toThrow('caminho não permitido')
    expect(() =>
      validarManifesto({
        ...base,
        total_arquivos: 2,
        total_bytes: 2,
        arquivos: [base.arquivos[0], base.arquivos[0]],
      }),
    ).toThrow('duplicado')
    expect(() =>
      validarManifesto({ ...base, arquivos: [{ ...base.arquivos[0], sha256: 'xyz' }] }),
    ).toThrow('sha256 inválido')
  })

  it('recusa totais que não conferem com a lista', () => {
    expect(() => validarManifesto({ ...base, total_arquivos: 9 })).toThrow('total_arquivos')
    expect(() => validarManifesto({ ...base, total_bytes: 9 })).toThrow('total_bytes')
  })
})

describe('CLIs (somente leitura)', () => {
  it('manifesto + verificação fazem round-trip e detectam adulteração', async () => {
    await arquivo('dados-ficticios.json', '{"oficina":"ficticia"}')
    const manifestoPath = path.join(dir, 'manifesto.json')

    await execFileAsync('node', [
      path.join(scripts, 'backup-manifest.mjs'),
      '--dir', dir,
      '--out', manifestoPath,
    ])
    // O manifesto dentro do diretório não entra na própria lista nem vira extra.
    const ok = await execFileAsync('node', [
      path.join(scripts, 'backup-verify.mjs'),
      '--dir', dir,
      '--manifest', manifestoPath,
      '--json',
    ])
    expect(JSON.parse(ok.stdout)).toMatchObject({ ok: true, verificados: 1 })

    await arquivo('dados-ficticios.json', '{"oficina":"adulterada"}')
    await expect(
      execFileAsync('node', [
        path.join(scripts, 'backup-verify.mjs'),
        '--dir', dir,
        '--manifest', manifestoPath,
      ]),
    ).rejects.toMatchObject({ code: 1, stdout: expect.stringContaining('alterado:') })
  })

  it('recusa flags de produção/restauração e opções desconhecidas', async () => {
    await expect(
      execFileAsync('node', [path.join(scripts, 'backup-manifest.mjs'), '--dir', dir, '--restore']),
    ).rejects.toMatchObject({ code: 2 })
    await expect(
      execFileAsync('node', [
        path.join(scripts, 'backup-verify.mjs'),
        '--dir', dir,
        '--manifest', 'x.json',
        '--production',
      ]),
    ).rejects.toMatchObject({ code: 2 })
    await expect(
      execFileAsync('node', [path.join(scripts, 'backup-manifest.mjs'), '--dir', dir, '--apagar']),
    ).rejects.toMatchObject({ code: 2 })
  })
})
