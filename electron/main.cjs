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
const { Readable } = require('node:stream')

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

async function baixarArquivo(url, destino) {
  const response = await fetch(url, { headers: { 'User-Agent': 'OficioDoMotor-Updater' } })
  if (!response.ok || !response.body) throw new Error('Não foi possível baixar o instalador.')
  await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(destino))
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
    const response = await fetch('https://api.github.com/repos/oficiodomotor/oficiodomotor.github.io/releases/latest', {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'OficioDoMotor-Updater' },
    })
    if (!response.ok) throw new Error('Não foi possível consultar a versão publicada.')
    const release = await response.json()
    const match = /^desktop-v(\d+\.\d+\.\d+)$/.exec(release.tag_name || '')
    if (!match) throw new Error('A versão publicada não possui um identificador válido.')
    const latestVersion = match[1]
    if (compararVersoes(latestVersion, app.getVersion()) <= 0) {
      const message = 'O Ofício do Motor já está atualizado.'
      enviarStatusAtualizacao(message, 'success')
      return { ok: true, updated: false, message }
    }
    const installer = (release.assets || []).find(asset => asset.name.endsWith('.exe'))
    const checksumAsset = installer && (release.assets || []).find(asset => asset.name === installer.name + '.sha256')
    if (!installer || !checksumAsset) throw new Error('A publicação não contém o instalador e sua verificação de integridade.')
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
    const safeName = installer.name.replace(/[^a-zA-Z0-9._-]/g, '_')
    const installerPath = path.join(os.tmpdir(), safeName)
    const checksumPath = installerPath + '.sha256'
    await baixarArquivo(installer.browser_download_url, installerPath)
    await baixarArquivo(checksumAsset.browser_download_url, checksumPath)
    const expected = fs.readFileSync(checksumPath, 'utf8').trim().split(/\s+/)[0].toLowerCase()
    const actual = await calcularSha256(installerPath)
    fs.rmSync(checksumPath, { force: true })
    if (!/^[a-f0-9]{64}$/.test(expected) || actual !== expected) {
      fs.rmSync(installerPath, { force: true })
      throw new Error('A verificação de integridade do instalador falhou. Nada foi instalado.')
    }
    enviarStatusAtualizacao('Download concluído. Abrindo o instalador...')
    const processo = spawn(installerPath, [], { detached: true, stdio: 'ignore' })
    processo.unref()
    app.quit()
    return { ok: true, updated: true, message: 'O instalador foi iniciado.' }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Falha ao verificar atualizações.'
    enviarStatusAtualizacao(message, 'error')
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
    if (!url.startsWith('app://')) {
      e.preventDefault()
      if (/^https?:|^mailto:/i.test(url)) shell.openExternal(url)
    }
  })

  janela.loadURL('app://oficio/')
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
