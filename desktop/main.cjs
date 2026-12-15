const { app, BrowserWindow, dialog, net, protocol, screen } = require('electron')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')
const { once } = require('node:events')
const { setTimeout: delay } = require('node:timers/promises')

const title = 'Стоячие волны на струне'
const splashDurationMs = 3200
const labUrl = 'lab://app/'
const dist = join(__dirname, '..', 'dist')

if (process.platform === 'win32') app.setAppUserModelId('ru.standing-waves.lab')

protocol.registerSchemesAsPrivileged([{
  scheme: 'lab',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}])

async function serveLab(request) {
  const url = new URL(request.url)
  const path = decodeURIComponent(url.pathname.slice(1)) || 'index.html'
  if (url.host !== 'app' || path.split('/').some(part => part === '..' || /[\\:\0]/.test(part))) {
    return new Response(null, { status: 404 })
  }
  try {
    return await net.fetch(pathToFileURL(join(dist, path)).href)
  } catch {
    return new Response(null, { status: 404 })
  }
}

let splash
let lab

function createWindow(options) {
  const window = new BrowserWindow({
    title,
    icon: join(__dirname, 'icon.ico'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    ...options,
  })
  window.removeMenu()
  window.webContents.on('will-navigate', event => event.preventDefault())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  return window
}

async function openLab() {
  protocol.handle('lab', serveLab)

  const workArea = screen.getPrimaryDisplay().workAreaSize
  const splashWidth = Math.floor(Math.min(1120, workArea.width - 32, (workArea.height - 32) * 16 / 9))
  splash = createWindow({
    width: splashWidth,
    height: Math.round(splashWidth * 9 / 16),
    backgroundColor: '#17242e',
    frame: false,
    resizable: false,
    closable: false,
  })
  await Promise.all([once(splash, 'ready-to-show'), splash.loadFile(join(__dirname, 'splash.html'))])
  splash.show()
  const minimumSplashTime = delay(splashDurationMs)

  lab = createWindow({ width: 1360, height: 900, backgroundColor: '#eeeae1' })
  lab.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_, done) => {
    done({ cancel: true })
  })
  await Promise.all([once(lab, 'ready-to-show'), lab.loadURL(labUrl), minimumSplashTime])
  lab.show()
  splash.destroy()
  splash = null
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    const window = splash ?? lab
    if (!window || window.isDestroyed()) return
    if (window.isMinimized()) window.restore()
    window.focus()
  })
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(openLab).catch(error => {
    console.error(error)
    dialog.showErrorBox(title, 'Не удалось открыть лабораторию. Закройте приложение и запустите файл ещё раз.')
    app.quit()
  })
} else {
  app.quit()
}
