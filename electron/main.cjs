// Processo principal do app desktop (Windows/Mac). Abre o sistema numa janela.
// O site compilado (pasta dist) é servido pelo protocolo interno app://oficio,
// assim as rotas e os caminhos /img/... funcionam igual ao site na web.
const { app, BrowserWindow, protocol, net, shell, Menu } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { pathToFileURL } = require('node:url')

const DIST = path.join(__dirname, '..', 'dist')
const ICONE = path.join(__dirname, '..', 'build', 'icon.png')

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
])

if (!app.requestSingleInstanceLock()) {
  app.quit()
}

let janela = null

const { ipcMain, dialog } = require('electron')
const crypto = require('node:crypto')
const os = require('node:os')
const { spawn } = require('node:child_process')
const { pipeline } = require('node:stream/promises')
const { Readable, Transform } = require('node:stream')

function registrarLogAtualizacao(message) {
  try { fs.appendFileSync(require('node:path').join(app.getPath('userData'), 'updater.log'), '[' + new Date().toISOString() + '] ' + message + '\n', 'utf8') } catch {}
}

function enviarStatusAtualizacao(message, type = 'info') {
  if (janela && !janela.isDestroyed()) janela.webContents.send('updater:status', { message, type })
}

function compararVersoes(a, b) {
  const aa = a.split('.').map(Number)
  const bb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(aa.length, bb.length); i++) {
    const diff = (aa[i] || 0) - (bb[i] || 0)
    if (diff !== 0) return diff
  }
  return 0
}

const GITHUB_REPO_API = 'https://api.github.com/repositories/1468219536'
const GITHUB_API_HEADERS = {
  Accept: 'application/octet-stream',
  'User-Agent': 'OficioDoMotor-Updater',
  'X-GitHub-Api-Version': '2022-11-28',
}

async function baixarAssetGithub(assetId, destino, tamanhoEsperado = 0) {
  const response = await fetch(GITHUB_REPO_API + '/releases/assets/' + assetId, { headers: GITHUB_API_HEADERS })
  if (!response.ok || !response.body) throw new Error('Não foi possível baixar o instalador publicado (HTTP ' + response.status + ').')
  const total = Number(response.headers.get('content-length')) || tamanhoEsperado
  let recebido = 0, ultimoPercentual = -1
  const acompanhar = new Transform({ transform(chunk, encoding, callback) {
    recebido += chunk.length
    const percentual = total > 0 ? Math.min(100, Math.floor(recebido / total * 100)) : -1
    if (percentual >= 0 && (percentual === 100 || percentual >= ultimoPercentual + 5)) { ultimoPercentual = percentual; enviarStatusAtualizacao('Baixando a atualização... ' + percentual + '%') }
    callback(null, chunk)
  } })
  await pipeline(Readable.fromWeb(response.body), acompanhar, fs.createWriteStream(destino))
  if (total > 0 && recebido !== total) throw new Error('O download foi interrompido: tamanho recebido diferente do esperado.')
  if (!recebido) throw new Error('O GitHub retornou um instalador vazio.')
  registrarLogAtualizacao('Download concluído: ' + recebido + ' bytes.')
}

async function calcularSha256(arquivo) {
  const hash = crypto.createHash('sha256')
  for await (const chunk of fs.createReadStream(arquivo)) hash.update(chunk)
  return hash.digest('hex')
}

async function verificarAtualizacaoWindows() {
  if (process.platform !== 'win32' || !app.isPackaged) {
    return { ok: false, message: 'A atualização automática está disponível na versão instalada do Windows.' }
  }
  enviarStatusAtualizacao('Verificando atualizações...')
  try {
    const releaseResponse = await fetch(`${GITHUB_REPO_API}/releases/latest?cache=${Date.now()}`, {
      headers: { ...GITHUB_API_HEADERS, Accept: 'application/vnd.github+json', 'Cache-Control': 'no-cache' },
    })
    if (!releaseResponse.ok) throw new Error('Não foi possível consultar a versão publicada no GitHub.')
    const release = await releaseResponse.json()
    if (release.draft || release.prerelease || !String(release.tag_name || '').startsWith('desktop-v')) {
      throw new Error('Não há uma versão estável do Windows publicada.')
    }
    const manifestAsset = release.assets?.find((asset) => asset.name === 'latest.json' && asset.state === 'uploaded')
    if (!manifestAsset) throw new Error('A publicação não contém o manifesto de atualização.')
    const manifestResponse = await fetch(`${GITHUB_REPO_API}/releases/assets/${manifestAsset.id}`, { headers: GITHUB_API_HEADERS })
    if (!manifestResponse.ok) throw new Error('Não foi possível baixar o manifesto da atualização.')
    const manifest = JSON.parse(await manifestResponse.text())
    const latestVersion = manifest.version
    const installerUrl = new URL(manifest.url)
    const expected = String(manifest.sha256 || '').toLowerCase()
    const installerPathParts = installerUrl.pathname.split('/')
    if (!/^\d+\.\d+\.\d+$/.test(latestVersion || '') ||
        release.tag_name !== `desktop-v${latestVersion}` ||
        installerUrl.protocol !== 'https:' ||
        installerUrl.hostname !== 'github.com' ||
        installerPathParts.length !== 7 ||
        installerPathParts[1] !== 'oficiodomotor' ||
        installerPathParts[2] !== 'oficiodomotor.github.io' ||
        installerPathParts[3] !== 'releases' ||
        installerPathParts[4] !== 'download' ||
        installerPathParts[5] !== release.tag_name ||
        !installerPathParts[6] ||

        !/^[a-f0-9]{64}$/.test(expected)) {
      throw new Error('O manifesto de atualização não é válido ou não é confiável.')
    }
    if (compararVersoes(latestVersion, app.getVersion()) <= 0) {
      const message = 'O Ofício do Motor já está atualizado.'
      enviarStatusAtualizacao(message, 'success')
      return { ok: true, updated: false, message }
    }
    const installerName = installerPathParts[6]
    const installerAsset = release.assets?.find((asset) => asset.name === installerName && asset.state === 'uploaded')
    if (!installerAsset) throw new Error('O instalador desta versão não está disponível na Release.')
    if (!installerName.toLowerCase().endsWith('.exe')) throw new Error('A publicação não contém um instalador Windows válido.')
    const choice = await dialog.showMessageBox(janela || undefined, {
      type: 'info', title: 'Atualização disponível',
      message: 'Uma nova versão do Ofício do Motor está disponível.',
      detail: 'Versão instalada: ' + app.getVersion() + '\nNova versão: ' + latestVersion + '\nDeseja baixar e instalar agora?',
      buttons: ['Atualizar agora', 'Depois'], defaultId: 0, cancelId: 1, noLink: true,
    })
    if (choice.response !== 0) {
      const message = 'Atualização adiada. Você pode verificá-la novamente quando quiser.'
      enviarStatusAtualizacao(message)
      return { ok: true, updated: false, message }
    }
    enviarStatusAtualizacao('Baixando a atualização...')
    const safeName = installerName.replace(/[^a-zA-Z0-9._-]/g, '_')
    const installerPath = path.join(os.tmpdir(), safeName)
    registrarLogAtualizacao('Iniciando download da versão ' + latestVersion + '. Tamanho esperado: ' + installerAsset.size + ' bytes.')
    await baixarAssetGithub(installerAsset.id, installerPath, installerAsset.size)
    const actual = await calcularSha256(installerPath)
    if (!/^[a-f0-9]{64}$/.test(expected) || actual !== expected) {
      fs.rmSync(installerPath, { force: true })
      throw new Error('A verificação de integridade do instalador falhou. Nada foi instalado.')
    }
    enviarStatusAtualizacao('Download concluído. Conferindo integridade...')
    const stats = fs.statSync(installerPath)
    if (!stats.isFile() || stats.size !== installerAsset.size) throw new Error('O instalador baixado está incompleto. Tente novamente.')
    registrarLogAtualizacao('SHA-256 validado para ' + installerName + '.')
    enviarStatusAtualizacao('Integridade confirmada. Iniciando o instalador do Windows...')
    await new Promise((resolve, reject) => {
      const processo = spawn(installerPath, [], { detached: true, stdio: 'ignore', windowsHide: false })
      processo.once('error', reject)
      processo.once('spawn', resolve)
    })
    registrarLogAtualizacao('Processo do instalador iniciado com sucesso.')
    enviarStatusAtualizacao('Instalador iniciado. O Ofício do Motor será fechado para concluir a atualização.')
    setTimeout(() => app.quit(), 800)
    return { ok: true, updated: true, message: 'Instalador iniciado. Siga as instruções do Windows para concluir a atualização.' }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Falha ao verificar atualizações.'
    registrarLogAtualizacao('ERRO: ' + message)
    enviarStatusAtualizacao('Não foi possível iniciar a atualização: ' + message, 'error')
    return { ok: false, message }
  }
}

ipcMain.handle('updater:check', () => verificarAtualizacaoWindows())


function abrirJanela() {
  janela = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#0b1016',
    title: 'Ofício do motor',
    icon: ICONE,
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  })

  // Links externos (WhatsApp, etc.) abrem no navegador padrão.
  janela.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:|^mailto:/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  janela.webContents.on('will-navigate', (e, url) => {
    let origemPermitida = url.startsWith('app://')
    try {
      origemPermitida = origemPermitida || new URL(url).origin === 'https://oficiodomotor.github.io'
    } catch {}
    if (!origemPermitida) {
      e.preventDefault()
      if (/^https?:|^mailto:/i.test(url)) shell.openExternal(url)
    }
  })

  // Em produção, usa a origem HTTPS autorizada no Appwrite para autenticação/API.
  // O protocolo local permanece disponível para desenvolvimento.
  janela.loadURL(app.isPackaged ? 'https://oficiodomotor.github.io/' : 'app://oficio/')
  janela.on('closed', () => { janela = null })
}

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url)
    let arquivo = path.normalize(path.join(DIST, decodeURIComponent(pathname)))
    // segurança: não sair da pasta dist
    if (!arquivo.startsWith(DIST)) arquivo = path.join(DIST, 'index.html')
    // rotas do sistema (ex.: /os/123): devolve o index.html
    if (!fs.existsSync(arquivo) || fs.statSync(arquivo).isDirectory()) arquivo = path.join(DIST, 'index.html')
    return net.fetch(pathToFileURL(arquivo).toString())
  })

  // Windows: sem menu. Mac: menu mínimo (precisa para copiar/colar e Cmd+Q funcionarem).
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]))
  } else {
    Menu.setApplicationMenu(null)
  }
  abrirJanela()
  if (process.platform === 'win32' && app.isPackaged) {
    setTimeout(() => { void verificarAtualizacaoWindows() }, 6000)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) abrirJanela()
  })
})

app.on('second-instance', () => {
  if (janela) {
    if (janela.isMinimized()) janela.restore()
    janela.focus()
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
