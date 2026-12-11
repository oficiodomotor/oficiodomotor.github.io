// Gera dist/img/premium-*.jpg a partir de assets/premium-img/*.jpg.b64
// (integração de publicação só envia texto; mesmo padrão da og-image/vídeo).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
mkdirSync(join(raiz, 'dist', 'img'), { recursive: true })
for (const nome of ['premium-hero', 'premium-orcamento', 'premium-estoque', 'premium-entrega']) {
  const b64 = readFileSync(join(raiz, 'assets', 'premium-img', `${nome}.jpg.b64`), 'utf8')
  const jpg = Buffer.from(b64.replace(/\s/g, ''), 'base64')
  if (jpg.subarray(0, 3).toString('hex') !== 'ffd8ff') throw new Error(`${nome}.jpg.b64 inválido`)
  writeFileSync(join(raiz, 'dist', 'img', `${nome}.jpg`), jpg)
  console.log(`${nome}.jpg gerada (${jpg.length} bytes)`)
}
