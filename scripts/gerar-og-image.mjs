// Gera dist/og-image-2026.png (imagem de compartilhamento 1200x630)
// a partir de assets/og-image-2026.png.b64.
//
// A imagem é versionada em base64 porque a integração usada para publicar
// código só envia arquivos de texto; o PNG é reconstruído a cada build,
// então qualquer hospedeiro que publique o dist/ serve a imagem.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const base64 = readFileSync(join(raiz, 'assets', 'og-image-2026.png.b64'), 'utf8')
const png = Buffer.from(base64.replace(/\s/g, ''), 'base64')

// Assinatura PNG: recusa gerar arquivo corrompido em silêncio.
if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
  throw new Error('assets/og-image-2026.png.b64 não decodifica para um PNG válido')
}

mkdirSync(join(raiz, 'dist'), { recursive: true })
writeFileSync(join(raiz, 'dist', 'og-image-2026.png'), png)
console.log(`og-image-2026.png gerada (${png.length} bytes)`)
