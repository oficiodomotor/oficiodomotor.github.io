// Gera o pacote OTA Android (bundle.zip + latest.json) a partir do dist/.
//
// Roda ao final de `npm run build`, então qualquer hospedeiro estático que
// publique o dist/ (hoje: Cloudflare Pages em oficiodomotor.pages.dev)
// passa a servir /ota/android/latest.json e /ota/android/bundle.zip sem
// depender do workflow do GitHub Pages, que não publica mais o site.
//
// O manifesto mantém o formato que o plugin nativo (OtaUpdaterPlugin)
// espera: { version, url, sha256 }. A versão é derivada do hash do
// próprio bundle: se o conteúdo não muda, a versão não muda e o app não
// baixa o pacote de novo; se muda qualquer arquivo, a versão muda.
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateRawSync } from 'node:zlib'

export const URL_PUBLICA_PADRAO = 'https://oficiodomotor.pages.dev'
// Limite de tamanho por arquivo do Cloudflare Pages (plano gratuito).
const TAMANHO_MAXIMO_BUNDLE = 25 * 1024 * 1024

const tabelaCrc32 = (() => {
  const tabela = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    tabela[n] = c
  }
  return tabela
})()

export function crc32(buffer) {
  let crc = 0xffffffff
  for (let i = 0; i < buffer.length; i++) {
    crc = tabelaCrc32[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

// ZIP determinístico: entradas ordenadas e data fixa, para o mesmo
// conteúdo gerar sempre o mesmo bundle (e o mesmo hash/versão).
function criarZip(arquivos) {
  const partesLocais = []
  const diretorioCentral = []
  let deslocamento = 0
  // 1980-01-01, a menor data representável no formato ZIP.
  const horaDos = 0
  const dataDos = 0x21

  for (const { nome, conteudo } of arquivos) {
    const nomeBuffer = Buffer.from(nome, 'utf8')
    const comprimido = deflateRawSync(conteudo, { level: 9 })
    const crc = crc32(conteudo)

    const cabecalhoLocal = Buffer.alloc(30)
    cabecalhoLocal.writeUInt32LE(0x04034b50, 0)
    cabecalhoLocal.writeUInt16LE(20, 4) // versão mínima (deflate)
    cabecalhoLocal.writeUInt16LE(0x0800, 6) // nomes em UTF-8
    cabecalhoLocal.writeUInt16LE(8, 8) // método: deflate
    cabecalhoLocal.writeUInt16LE(horaDos, 10)
    cabecalhoLocal.writeUInt16LE(dataDos, 12)
    cabecalhoLocal.writeUInt32LE(crc, 14)
    cabecalhoLocal.writeUInt32LE(comprimido.length, 18)
    cabecalhoLocal.writeUInt32LE(conteudo.length, 22)
    cabecalhoLocal.writeUInt16LE(nomeBuffer.length, 26)
    cabecalhoLocal.writeUInt16LE(0, 28)
    partesLocais.push(cabecalhoLocal, nomeBuffer, comprimido)

    const entradaCentral = Buffer.alloc(46)
    entradaCentral.writeUInt32LE(0x02014b50, 0)
    entradaCentral.writeUInt16LE(20, 4)
    entradaCentral.writeUInt16LE(20, 6)
    entradaCentral.writeUInt16LE(0x0800, 8)
    entradaCentral.writeUInt16LE(8, 10)
    entradaCentral.writeUInt16LE(horaDos, 12)
    entradaCentral.writeUInt16LE(dataDos, 14)
    entradaCentral.writeUInt32LE(crc, 16)
    entradaCentral.writeUInt32LE(comprimido.length, 20)
    entradaCentral.writeUInt32LE(conteudo.length, 24)
    entradaCentral.writeUInt16LE(nomeBuffer.length, 28)
    entradaCentral.writeUInt32LE(deslocamento, 42)
    diretorioCentral.push(entradaCentral, nomeBuffer)

    deslocamento += cabecalhoLocal.length + nomeBuffer.length + comprimido.length
  }

  const tamanhoCentral = diretorioCentral.reduce((total, parte) => total + parte.length, 0)
  const fim = Buffer.alloc(22)
  fim.writeUInt32LE(0x06054b50, 0)
  fim.writeUInt16LE(arquivos.length, 8)
  fim.writeUInt16LE(arquivos.length, 10)
  fim.writeUInt32LE(tamanhoCentral, 12)
  fim.writeUInt32LE(deslocamento, 16)

  return Buffer.concat([...partesLocais, ...diretorioCentral, fim])
}

function listarArquivos(distDir) {
  const arquivos = []
  const visitar = (dir) => {
    for (const entrada of readdirSync(dir, { withFileTypes: true })) {
      const caminho = join(dir, entrada.name)
      const relativo = relative(distDir, caminho).split(sep).join('/')
      // O pacote não contém a si mesmo, o APK de /downloads nem o
      // fallback SPA do hospedeiro.
      if (relativo === 'ota' || relativo.startsWith('ota/')) continue
      if (relativo === 'downloads' || relativo.startsWith('downloads/')) continue
      if (relativo === '404.html') continue
      // Vídeos promocionais da landing ficam fora: somam ~25 MB, o que
      // estoura o limite de 25 MiB por arquivo do Cloudflare Pages e
      // faria cada atualização OTA baixar dezenas de MB. No app, o
      // vídeo da página pública simplesmente não carrega via OTA.
      if (/\.(mp4|webm|mov)$/i.test(relativo)) continue
      if (entrada.isDirectory()) visitar(caminho)
      else if (entrada.isFile()) arquivos.push({ nome: relativo, caminho })
    }
  }
  visitar(distDir)
  return arquivos.sort((a, b) => (a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0))
}

export function gerarOtaAndroid({ distDir, baseUrl } = {}) {
  const dist = resolve(distDir ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'dist'))
  const base = (baseUrl ?? process.env.OTA_BASE_URL ?? process.env.VITE_URL_PUBLICA ?? URL_PUBLICA_PADRAO)
    .replace(/\/+$/, '')
  const urlBase = new URL(base)
  if (urlBase.protocol !== 'https:') {
    throw new Error(`URL pública do OTA precisa ser HTTPS: ${base}`)
  }

  const arquivos = listarArquivos(dist).map(({ nome, caminho }) => ({
    nome,
    conteudo: readFileSync(caminho),
  }))
  if (!arquivos.some((arquivo) => arquivo.nome === 'index.html')) {
    throw new Error(`index.html não encontrado em ${dist}; rode o build antes de gerar o OTA.`)
  }

  const bundle = criarZip(arquivos)
  if (bundle.length > TAMANHO_MAXIMO_BUNDLE) {
    throw new Error(
      `Bundle OTA com ${bundle.length} bytes excede o limite de ${TAMANHO_MAXIMO_BUNDLE} bytes por arquivo do hospedeiro.`,
    )
  }

  const sha256 = createHash('sha256').update(bundle).digest('hex')
  const manifesto = {
    version: sha256.slice(0, 40),
    url: `${base}/ota/android/bundle.zip`,
    sha256,
  }

  const destino = join(dist, 'ota', 'android')
  mkdirSync(destino, { recursive: true })
  writeFileSync(join(destino, 'bundle.zip'), bundle)
  writeFileSync(join(destino, 'latest.json'), `${JSON.stringify(manifesto, null, 2)}\n`)
  return { manifesto, tamanhoBundle: bundle.length, totalArquivos: arquivos.length }
}

const executadoDiretamente =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (executadoDiretamente) {
  const { manifesto, tamanhoBundle, totalArquivos } = gerarOtaAndroid()
  console.log(
    `OTA Android: ${totalArquivos} arquivos, bundle de ${tamanhoBundle} bytes, versão ${manifesto.version} (${manifesto.url})`,
  )
}
