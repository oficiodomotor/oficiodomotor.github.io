// Gera os arquivos binarios da logomarca premium a partir dos
// arquivos em base64 em assets/marca-premium/ (a integracao de
// publicacao so envia texto; mesmo padrao da og-image, do video
// premium e das imagens premium). Os bytes decodificados sao
// identicos aos da logomarca premium: PNG/JPEG validos sao
// verificados pela assinatura antes de escrever.
//
// Arquivos do site (icones PWA e poster) vao para dist/ e tambem
// para o caminho de origem, para que um build local deixe a
// arvore com a marca premium. Icones do Android (mipmap) e do
// Electron (build/icon.png) vao para o caminho de origem, de
// onde o build do APK e do instalador os leem.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')

const ARQUIVOS = [
  { b64: 'assets/marca-premium/apple-touch-icon.png.b64', tipo: 'png', destinos: [join(raiz, 'dist', 'icons', 'apple-touch-icon.png'), join(raiz, 'public/icons/apple-touch-icon.png')] },
  { b64: 'assets/marca-premium/icon-192.png.b64', tipo: 'png', destinos: [join(raiz, 'dist', 'icons', 'icon-192.png'), join(raiz, 'public/icons/icon-192.png')] },
  { b64: 'assets/marca-premium/icon-512.png.b64', tipo: 'png', destinos: [join(raiz, 'dist', 'icons', 'icon-512.png'), join(raiz, 'public/icons/icon-512.png')] },
  { b64: 'assets/marca-premium/icon-maskable-192.png.b64', tipo: 'png', destinos: [join(raiz, 'dist', 'icons', 'icon-maskable-192.png'), join(raiz, 'public/icons/icon-maskable-192.png')] },
  { b64: 'assets/marca-premium/icon-maskable-512.png.b64', tipo: 'png', destinos: [join(raiz, 'dist', 'icons', 'icon-maskable-512.png'), join(raiz, 'public/icons/icon-maskable-512.png')] },
  { b64: 'assets/marca-premium/poster-promocional-premium.jpg.b64', tipo: 'jpg', destinos: [join(raiz, 'dist', 'videos', 'oficio-do-motor-promocional-premium-poster.jpg'), join(raiz, 'public/videos/oficio-do-motor-promocional-premium-poster.jpg')] },
  { b64: 'assets/marca-premium/mipmap-hdpi-ic_launcher.png.b64', tipo: 'png', destinos: [join(raiz, 'android/app/src/main/res/mipmap-hdpi/ic_launcher.png')] },
  { b64: 'assets/marca-premium/mipmap-hdpi-ic_launcher_foreground.png.b64', tipo: 'png', destinos: [join(raiz, 'android/app/src/main/res/mipmap-hdpi/ic_launcher_foreground.png')] },
  { b64: 'assets/marca-premium/mipmap-hdpi-ic_launcher_round.png.b64', tipo: 'png', destinos: [join(raiz, 'android/app/src/main/res/mipmap-hdpi/ic_launcher_round.png')] },
  { b64: 'assets/marca-premium/mipmap-mdpi-ic_launcher.png.b64', tipo: 'png', destinos: [join(raiz, 'android/app/src/main/res/mipmap-mdpi/ic_launcher.png')] },
  { b64: 'assets/marca-premium/mipmap-mdpi-ic_launcher_foreground.png.b64', tipo: 'png', destinos: [join(raiz, 'android/app/src/main/res/mipmap-mdpi/ic_launcher_foreground.png')] },
  { b64: 'assets/marca-premium/mipmap-mdpi-ic_launcher_round.png.b64', tipo: 'png', destinos: [join(raiz, 'android/app/src/main/res/mipmap-mdpi/ic_launcher_round.png')] },
  { b64: 'assets/marca-premium/mipmap-xhdpi-ic_launcher.png.b64', tipo: 'png', destinos: [join(raiz, 'android/app/src/main/res/mipmap-xhdpi/ic_launcher.png')] },
  { b64: 'assets/marca-premium/mipmap-xhdpi-ic_launcher_foreground.png.b64', tipo: 'png', destinos: [join(raiz, 'android/app/src/main/res/mipmap-xhdpi/ic_launcher_foreground.png')] },
  { b64: 'assets/marca-premium/mipmap-xhdpi-ic_launcher_round.png.b64', tipo: 'png', destinos: [join(raiz, 'android/app/src/main/res/mipmap-xhdpi/ic_launcher_round.png')] },
  { b64: 'assets/marca-premium/mipmap-xxhdpi-ic_launcher.png.b64', tipo: 'png', destinos: [join(raiz, 'android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png')] },
  { b64: 'assets/marca-premium/mipmap-xxhdpi-ic_launcher_foreground.png.b64', tipo: 'png', destinos: [join(raiz, 'android/app/src/main/res/mipmap-xxhdpi/ic_launcher_foreground.png')] },
  { b64: 'assets/marca-premium/mipmap-xxhdpi-ic_launcher_round.png.b64', tipo: 'png', destinos: [join(raiz, 'android/app/src/main/res/mipmap-xxhdpi/ic_launcher_round.png')] },
  { b64: 'assets/marca-premium/mipmap-xxxhdpi-ic_launcher.png.b64', tipo: 'png', destinos: [join(raiz, 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png')] },
  { b64: 'assets/marca-premium/mipmap-xxxhdpi-ic_launcher_foreground.png.b64', tipo: 'png', destinos: [join(raiz, 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png')] },
  { b64: 'assets/marca-premium/mipmap-xxxhdpi-ic_launcher_round.png.b64', tipo: 'png', destinos: [join(raiz, 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png')] },
  { b64: 'assets/marca-premium/electron-icon.png.b64', tipo: 'png', destinos: [join(raiz, 'build/icon.png')] },
]

const ASSINATURAS = { png: '89504e470d0a1a0a', jpg: 'ffd8ff' }
for (const { b64, tipo, destinos } of ARQUIVOS) {
  const dados = Buffer.from(readFileSync(join(raiz, b64), 'utf8').replace(/\s/g, ''), 'base64')
  const assinatura = ASSINATURAS[tipo]
  if (dados.subarray(0, assinatura.length / 2).toString('hex') !== assinatura) {
    throw new Error(`${b64} nao decodifica para um ${tipo.toUpperCase()} valido`)
  }
  for (const destino of destinos) {
    mkdirSync(dirname(destino), { recursive: true })
    writeFileSync(destino, dados)
  }
  console.log(`${b64} gerado (${dados.length} bytes -> ${destinos.length} destino(s))`)
}
