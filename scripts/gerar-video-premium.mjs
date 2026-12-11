// Gera dist/videos/oficio-do-motor-premium-2026.mp4 e o poster a partir
// dos arquivos em base64 em assets/ (a integração de publicação só envia
// texto e com limite de tamanho; o vídeo vai em partes e o binário é
// reconstruído a cada build, como a og-image).
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const destino = join(raiz, 'dist', 'videos')
mkdirSync(destino, { recursive: true })

const partes = readdirSync(join(raiz, 'assets', 'video-premium-2026'))
  .filter((nome) => nome.endsWith('.b64'))
  .sort()
if (partes.length === 0) throw new Error('assets/video-premium-2026 sem partes')
const video = Buffer.from(
  partes
    .map((nome) => readFileSync(join(raiz, 'assets', 'video-premium-2026', nome), 'utf8'))
    .join('')
    .replace(/\s/g, ''),
  'base64',
)
writeFileSync(join(destino, 'oficio-do-motor-premium-2026.mp4'), video)
console.log(`oficio-do-motor-premium-2026.mp4 gerado (${video.length} bytes)`)

const poster = Buffer.from(
  readFileSync(join(raiz, 'assets', 'oficio-do-motor-premium-2026-poster.jpg.b64'), 'utf8').replace(/\s/g, ''),
  'base64',
)
writeFileSync(join(destino, 'oficio-do-motor-premium-2026-poster.jpg'), poster)
console.log(`oficio-do-motor-premium-2026-poster.jpg gerado (${poster.length} bytes)`)
