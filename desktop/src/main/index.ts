import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  nativeTheme,
  session,
  shell,
} from 'electron'
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type {
  AppSettings,
  BridgeConfigView,
  EnginePushEvent,
  FsEntry,
  ProviderKind,
} from '../shared/types.ts'
import { loadShailaPersona, ShailaEngine } from './engine.ts'
import { SettingsStore } from './settings.ts'
import {
  addBridgeReminder,
  deleteBridgeReminder,
  getBridgeStatus,
  installBridgeFromRepo,
  restartBridge,
  saveBridgeConfig,
  startBridge,
  stopBridge,
  toggleBridgeAutoStart,
} from './telegram-bridge.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))
const APP_USER_MODEL_ID = 'com.shaila.harness'

if (process.platform === 'win32') {
  app.setAppUserModelId(APP_USER_MODEL_ID)
}

function resolveWindowIcon() {
  const candidates = [
    join(process.resourcesPath ?? '', 'shaila.ico'),
    join(process.resourcesPath ?? '', 'shaila.png'),
    join(__dirname, '..', '..', 'resources', 'shaila.ico'),
    join(__dirname, '..', '..', 'resources', 'shaila.png'),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      const img = nativeImage.createFromPath(candidate)
      if (!img.isEmpty()) return { path: candidate, img }
    }
  }
  return { path: undefined, img: undefined }
}

let mainWindow: BrowserWindow | null = null
let settingsStore: SettingsStore
let engine: ShailaEngine

function pushToRenderer(event: EnginePushEvent): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('shaila:event', event)
  }
}

async function createWindow(): Promise<void> {
  const theme = settingsStore.get().theme ?? 'light'
  nativeTheme.themeSource = theme
  const isLight = theme === 'light'
  const { path: iconPath, img: iconImg } = resolveWindowIcon()

  mainWindow = new BrowserWindow({
    width: 1340,
    height: 860,
    minWidth: 820,
    minHeight: 580,
    backgroundColor: isLight ? '#FAF8F6' : '#000000',
    title: 'Shaila',
    ...(iconPath ? { icon: iconPath } : {}),
    ...(process.platform === 'win32'
      ? {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: {
            color: isLight ? '#FAF8F6' : '#000000',
            symbolColor: isLight ? '#29221D' : '#F4F4F5',
            height: 38,
          },
        }
      : {}),
    webPreferences: {
      preload: join(__dirname, '..', 'preload', 'index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  if (iconImg && process.platform === 'win32') {
    mainWindow.setIcon(iconImg)
  }

  await mainWindow.loadFile(join(__dirname, '..', 'renderer', 'index.html'), {
    query: process.argv.includes('--open-bridge') ? { tab: 'bridge' } : undefined,
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

function registerIpc(): void {
  ipcMain.handle('shaila:engine-status', async () => {
    await engine.boot()
    return engine.status()
  })

  ipcMain.handle('shaila:settings-get', () => settingsStore.get())

  ipcMain.handle('shaila:models-list', async (_ev, provider?: ProviderKind) =>
    engine.listModels(provider),
  )

  ipcMain.handle('shaila:settings-save', (_ev, next: Partial<AppSettings>) => {
    const saved = settingsStore.save(next)
    const theme = saved.theme ?? 'light'
    nativeTheme.themeSource = theme
    if (mainWindow && !mainWindow.isDestroyed() && process.platform === 'win32') {
      const isLight = theme === 'light'
      mainWindow.setBackgroundColor(isLight ? '#FAF8F6' : '#000000')
      mainWindow.setTitleBarOverlay({
        color: isLight ? '#FAF8F6' : '#000000',
        symbolColor: isLight ? '#29221D' : '#F4F4F5',
        height: 38,
      })
    }
    pushToRenderer({ type: 'status', status: engine.status() })
    return saved
  })

  ipcMain.handle('shaila:fs-list', (_ev, dirPath?: string): FsEntry[] => {
    const target = dirPath ? resolve(dirPath) : settingsStore.get().workspaceDir
    if (!existsSync(target)) return []
    const entries = readdirSync(target, { withFileTypes: true })
      .filter((e) => e.name !== 'node_modules' && e.name !== '.git' && e.name !== 'dist')
      .slice(0, 200)
    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1
      return a.name.localeCompare(b.name)
    })
    return entries.map((e) => ({
      name: e.name,
      path: join(target, e.name),
      isDirectory: e.isDirectory(),
    }))
  })

  ipcMain.handle('shaila:fs-read', (_ev, filePath: string) => {
    const resolved = resolve(filePath)
    if (!existsSync(resolved) || statSync(resolved).isDirectory()) {
      throw new Error(`File not found: ${resolved}`)
    }
    const stat = statSync(resolved)
    if (stat.size > 1_000_000) {
      return {
        path: resolved,
        name: resolved.split(/[/\\]/).pop() ?? resolved,
        content: `File too large to preview (${Math.round(stat.size / 1024)} KB)`,
        language: 'text',
      }
    }
    return {
      path: resolved,
      name: resolved.split(/[/\\]/).pop() ?? resolved,
      content: readFileSync(resolved, 'utf8'),
      language: extname(resolved).replace(/^\./, '') || 'text',
    }
  })

  ipcMain.handle('shaila:fs-write', (_ev, filePath: string, content: string) => {
    const resolved = resolve(filePath)
    writeFileSync(resolved, content, 'utf8')
    return { ok: true }
  })

  ipcMain.handle('shaila:terminal-run', async (_ev, command: string) => {
    const cwd = settingsStore.get().workspaceDir
    return await new Promise<{ exitCode: number; output: string }>((resolvePromise) => {
      const shellBin = process.platform === 'win32' ? 'powershell.exe' : 'sh'
      const shellArgs =
        process.platform === 'win32' ? ['-NoProfile', '-Command', command] : ['-c', command]
      const child = spawn(shellBin, shellArgs, {
        cwd,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let out = ''
      child.stdout.on('data', (d: Buffer) => {
        out += d.toString('utf8')
      })
      child.stderr.on('data', (d: Buffer) => {
        out += d.toString('utf8')
      })
      child.once('close', (code) => {
        resolvePromise({ exitCode: code ?? 0, output: out.slice(0, 24000) })
      })
      child.once('error', (err) => {
        resolvePromise({ exitCode: 1, output: err.message })
      })
    })
  })

  ipcMain.handle('shaila:workspace-pick', async () => {
    if (!mainWindow) return null
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Workspace Directory',
      defaultPath: settingsStore.get().workspaceDir,
      properties: ['openDirectory'],
    })
    if (res.canceled || res.filePaths.length === 0) return null
    const saved = settingsStore.save({ workspaceDir: res.filePaths[0] })
    pushToRenderer({ type: 'status', status: engine.status() })
    return saved.workspaceDir
  })

  ipcMain.handle('shaila:session-list', () => engine.listSessions())

  ipcMain.handle('shaila:session-new', async () => engine.createNewSession())

  ipcMain.handle('shaila:session-load', async (_ev, sessionId: string) =>
    engine.loadSession(sessionId),
  )

  ipcMain.handle('shaila:chat-send', async (_ev, text: string) => {
    await engine.sendMessage(text)
  })

  ipcMain.handle('shaila:chat-cancel', () => {
    engine.cancelActive()
  })

  ipcMain.handle('shaila:persona-text', () => loadShailaPersona())

  ipcMain.handle('shaila:open-external', async (_ev, targetUrl: string) => {
    if (/^https?:\/\//i.test(targetUrl)) {
      await shell.openExternal(targetUrl)
    }
  })

  const currentBridgeDir = () =>
    settingsStore.get().bridgeDir || join(homedir(), 'Documents', 'Projects', 'shaila-telegram')
  const currentBridgeRepo = () => settingsStore.get().bridgeRepoUrl || ''

  ipcMain.handle('shaila:bridge-status', () =>
    getBridgeStatus(currentBridgeDir(), currentBridgeRepo()),
  )

  ipcMain.handle('shaila:bridge-start', async () =>
    startBridge(currentBridgeDir(), currentBridgeRepo()),
  )

  ipcMain.handle('shaila:bridge-stop', async () =>
    stopBridge(currentBridgeDir(), currentBridgeRepo()),
  )

  ipcMain.handle('shaila:bridge-restart', async () =>
    restartBridge(currentBridgeDir(), currentBridgeRepo()),
  )

  ipcMain.handle('shaila:bridge-autostart', (_ev, enable: boolean) =>
    toggleBridgeAutoStart(currentBridgeDir(), enable, currentBridgeRepo()),
  )

  ipcMain.handle('shaila:bridge-save-config', (_ev, patch: Partial<BridgeConfigView>) =>
    saveBridgeConfig(currentBridgeDir(), patch, currentBridgeRepo()),
  )

  ipcMain.handle('shaila:bridge-pick-dir', async () => {
    if (!mainWindow) return getBridgeStatus(currentBridgeDir(), currentBridgeRepo())
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select shaila-telegram Bridge Folder',
      defaultPath: currentBridgeDir(),
      properties: ['openDirectory'],
    })
    if (!res.canceled && res.filePaths[0]) {
      settingsStore.save({ bridgeDir: res.filePaths[0] })
    }
    return getBridgeStatus(currentBridgeDir(), currentBridgeRepo())
  })

  ipcMain.handle(
    'shaila:bridge-install-repo',
    async (_ev, repoUrl: string, targetDir?: string) => {
      const dest = targetDir?.trim() || currentBridgeDir()
      settingsStore.save({ bridgeRepoUrl: repoUrl.trim(), bridgeDir: dest })
      return installBridgeFromRepo(repoUrl, dest)
    },
  )

  ipcMain.handle(
    'shaila:bridge-add-reminder',
    (_ev, title: string, time: string, category: string) =>
      addBridgeReminder(currentBridgeDir(), title, time, category, currentBridgeRepo()),
  )

  ipcMain.handle('shaila:bridge-delete-reminder', (_ev, index: number) =>
    deleteBridgeReminder(currentBridgeDir(), index, currentBridgeRepo()),
  )
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  void app.whenReady().then(async () => {
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => {
      return permission === 'media'
    })
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(permission === 'media')
    })

    const userData = app.getPath('userData')
    settingsStore = new SettingsStore(userData)
    engine = new ShailaEngine(userData, () => settingsStore.get(), pushToRenderer)

    registerIpc()
    await engine.boot()
    await createWindow()

    const sessions = engine.listSessions()
    if (sessions.length > 0) {
      await engine.loadSession(sessions[0]!.id)
    } else {
      await engine.createNewSession()
    }
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => {
    void engine?.shutdown()
  })
}
