import { execSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import type {
  BridgeConfigView,
  BridgeProduct,
  BridgeReminder,
  BridgeStatus,
} from '../shared/types.ts'

function getStartupVbsPath(): string {
  const appData = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')
  return join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'ShailaBridge.vbs')
}

function isPidAlive(pid: number): boolean {
  if (!Number.isFinite(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function readLivePid(pidPath: string): number | null {
  if (!existsSync(pidPath)) return null
  try {
    const raw = Number(readFileSync(pidPath, 'utf8').trim())
    return isPidAlive(raw) ? raw : null
  } catch {
    return null
  }
}

function resolveNodeBin(): string {
  const candidates = [
    'C:\\Program Files\\nodejs\\node.exe',
    join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs', 'node.exe'),
  ]
  for (const c of candidates) {
    if (existsSync(c)) return c
  }
  return 'node'
}

function parseJsonSafe<T>(filePath: string, fallback: T): T {
  if (!existsSync(filePath)) return fallback
  try {
    return JSON.parse(readFileSync(filePath, 'utf8')) as T
  } catch {
    return fallback
  }
}

function readLogTail(logPath: string, maxLines = 60): string[] {
  if (!existsSync(logPath)) return []
  try {
    const text = readFileSync(logPath, 'utf8')
    const lines = text.split(/\r?\n/).filter(Boolean)
    return lines.slice(-maxLines)
  } catch {
    return []
  }
}

function readConfigView(dir: string): BridgeConfigView | null {
  const cfgPath = join(dir, 'config.json')
  if (!existsSync(cfgPath)) return null
  const raw = parseJsonSafe<Record<string, unknown>>(cfgPath, {})
  return {
    botToken: typeof raw.botToken === 'string' ? raw.botToken : '',
    allowedChatId:
      raw.allowedChatId !== undefined && raw.allowedChatId !== null ? String(raw.allowedChatId) : '',
    agyPath: typeof raw.agyPath === 'string' ? raw.agyPath : '',
    workDir: typeof raw.workDir === 'string' ? raw.workDir : dir,
    projectsRoot:
      typeof raw.projectsRoot === 'string'
        ? raw.projectsRoot
        : join(homedir(), 'Documents', 'Projects'),
    voiceMode: typeof raw.voiceMode === 'string' ? raw.voiceMode : 'auto',
    alertsEnabled: raw.alertsEnabled !== false,
    diskAlertFloorGB: typeof raw.diskAlertFloorGB === 'number' ? raw.diskAlertFloorGB : 25,
    batteryAlertFloor: typeof raw.batteryAlertFloor === 'number' ? raw.batteryAlertFloor : 15,
    briefingEnabled: raw.briefingEnabled !== false,
    morningBriefingHour:
      typeof raw.morningBriefingHour === 'number' ? raw.morningBriefingHour : 8,
    morningBriefingMinute:
      typeof raw.morningBriefingMinute === 'number' ? raw.morningBriefingMinute : 30,
    eveningBriefingHour:
      typeof raw.eveningBriefingHour === 'number' ? raw.eveningBriefingHour : 21,
    eveningBriefingMinute:
      typeof raw.eveningBriefingMinute === 'number' ? raw.eveningBriefingMinute : 30,
  }
}

function resolveBridgeEntry(dir: string): string | null {
  const candidates = [
    join(dir, 'supervisor.mjs'),
    join(dir, 'src', 'supervisor.mjs'),
    join(dir, 'bridge.mjs'),
    join(dir, 'src', 'bridge.mjs'),
  ]
  for (const c of candidates) {
    if (existsSync(c)) return c
  }
  return null
}

export function getBridgeStatus(bridgeDir: string, repoUrl: string, error?: string): BridgeStatus {
  const dir = resolve(bridgeDir)
  const installed = resolveBridgeEntry(dir) !== null
  const supervisorPid = installed ? readLivePid(join(dir, 'supervisor.pid')) : null
  const bridgePid = installed ? readLivePid(join(dir, 'bridge.pid')) : null
  const remindersRaw = installed
    ? parseJsonSafe<unknown[]>(join(dir, 'reminders.json'), [])
    : []
  const productsRaw = installed
    ? parseJsonSafe<unknown[]>(join(dir, 'products.json'), [])
    : []

  return {
    installed,
    dir,
    repoUrl,
    running: supervisorPid !== null || bridgePid !== null,
    supervisorPid,
    bridgePid,
    autoStartEnabled: existsSync(getStartupVbsPath()),
    config: installed ? readConfigView(dir) : null,
    logLines: installed ? readLogTail(join(dir, 'bridge.log'), 60) : [],
    reminders: Array.isArray(remindersRaw) ? (remindersRaw as BridgeReminder[]) : [],
    products: Array.isArray(productsRaw) ? (productsRaw as BridgeProduct[]) : [],
    ...(error ? { error } : {}),
  }
}

export async function startBridge(bridgeDir: string, repoUrl: string): Promise<BridgeStatus> {
  const current = getBridgeStatus(bridgeDir, repoUrl)
  const entry = resolveBridgeEntry(current.dir)
  if (!current.installed || !entry) {
    return { ...current, error: 'Bridge scripts not found in this folder.' }
  }
  if (current.running) {
    return current
  }

  const nodeBin = resolveNodeBin()
  const child = spawn(nodeBin, [entry], {
    cwd: current.dir,
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
    env: { ...process.env },
  })
  child.unref()

  await new Promise((r) => setTimeout(r, 950))
  return getBridgeStatus(bridgeDir, repoUrl)
}

function killPidSafely(pid: number): void {
  try {
    process.kill(pid, 'SIGTERM')
  } catch {
    // Fallback below.
  }
  if (process.platform === 'win32' && isPidAlive(pid)) {
    try {
      execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' })
    } catch {
      // Ignore already exited PID.
    }
  }
}

export async function stopBridge(bridgeDir: string, repoUrl: string): Promise<BridgeStatus> {
  const status = getBridgeStatus(bridgeDir, repoUrl)
  if (status.supervisorPid) killPidSafely(status.supervisorPid)
  if (status.bridgePid) killPidSafely(status.bridgePid)

  for (const pidFile of ['supervisor.pid', 'bridge.pid']) {
    const p = join(status.dir, pidFile)
    if (existsSync(p)) {
      try {
        rmSync(p, { force: true })
      } catch {
        // Ignore lock races.
      }
    }
  }

  await new Promise((r) => setTimeout(r, 450))
  return getBridgeStatus(bridgeDir, repoUrl)
}

export async function restartBridge(bridgeDir: string, repoUrl: string): Promise<BridgeStatus> {
  await stopBridge(bridgeDir, repoUrl)
  return startBridge(bridgeDir, repoUrl)
}

export function toggleBridgeAutoStart(
  bridgeDir: string,
  enable: boolean,
  repoUrl: string,
): BridgeStatus {
  const dir = resolve(bridgeDir)
  const vbsPath = getStartupVbsPath()

  if (!enable) {
    if (existsSync(vbsPath)) {
      rmSync(vbsPath, { force: true })
    }
    return getBridgeStatus(dir, repoUrl)
  }

  const nodeBin = resolveNodeBin()
  const entryPath = resolveBridgeEntry(dir) ?? join(dir, 'supervisor.mjs')
  const escapedDir = dir.replaceAll('"', '""')
  const escapedNode = nodeBin.replaceAll('"', '""')
  const escapedEntry = entryPath.replaceAll('"', '""')

  const vbs =
    `Set WshShell = CreateObject("WScript.Shell")\r\n` +
    `WshShell.CurrentDirectory = "${escapedDir}"\r\n` +
    `WshShell.Run """${escapedNode}"" ""${escapedEntry}""", 0, False\r\n`

  mkdirSync(join(vbsPath, '..'), { recursive: true })
  writeFileSync(vbsPath, vbs, 'utf8')
  return getBridgeStatus(dir, repoUrl)
}

export function saveBridgeConfig(
  bridgeDir: string,
  patch: Partial<BridgeConfigView>,
  repoUrl: string,
): BridgeStatus {
  const dir = resolve(bridgeDir)
  const cfgPath = join(dir, 'config.json')
  const existing = parseJsonSafe<Record<string, unknown>>(cfgPath, {})

  const chatNum = Number(patch.allowedChatId)
  const merged: Record<string, unknown> = {
    ...existing,
    ...(patch.botToken !== undefined ? { botToken: patch.botToken.trim() } : {}),
    ...(patch.allowedChatId !== undefined
      ? {
          allowedChatId: Number.isFinite(chatNum) && patch.allowedChatId.trim()
            ? chatNum
            : patch.allowedChatId.trim(),
        }
      : {}),
    ...(patch.agyPath !== undefined ? { agyPath: patch.agyPath.trim() } : {}),
    ...(patch.workDir !== undefined ? { workDir: patch.workDir.trim() || dir } : {}),
    ...(patch.projectsRoot !== undefined ? { projectsRoot: patch.projectsRoot.trim() } : {}),
    ...(patch.voiceMode !== undefined ? { voiceMode: patch.voiceMode } : {}),
    ...(patch.alertsEnabled !== undefined ? { alertsEnabled: Boolean(patch.alertsEnabled) } : {}),
    ...(patch.diskAlertFloorGB !== undefined ? { diskAlertFloorGB: Number(patch.diskAlertFloorGB) } : {}),
    ...(patch.batteryAlertFloor !== undefined ? { batteryAlertFloor: Number(patch.batteryAlertFloor) } : {}),
    ...(patch.briefingEnabled !== undefined ? { briefingEnabled: Boolean(patch.briefingEnabled) } : {}),
    ...(patch.morningBriefingHour !== undefined ? { morningBriefingHour: Number(patch.morningBriefingHour) } : {}),
    ...(patch.morningBriefingMinute !== undefined ? { morningBriefingMinute: Number(patch.morningBriefingMinute) } : {}),
    ...(patch.eveningBriefingHour !== undefined ? { eveningBriefingHour: Number(patch.eveningBriefingHour) } : {}),
    ...(patch.eveningBriefingMinute !== undefined ? { eveningBriefingMinute: Number(patch.eveningBriefingMinute) } : {}),
  }

  mkdirSync(dir, { recursive: true })
  writeFileSync(cfgPath, JSON.stringify(merged, null, 2), 'utf8')
  return getBridgeStatus(dir, repoUrl)
}

export async function installBridgeFromRepo(
  repoUrl: string,
  targetDir: string,
): Promise<BridgeStatus> {
  const cleanUrl = repoUrl.trim()
  if (!/^(https?:\/\/|git@)/i.test(cleanUrl)) {
    return getBridgeStatus(targetDir, cleanUrl, 'Enter a valid GitHub repository URL.')
  }

  const dir = resolve(targetDir)
  if (resolveBridgeEntry(dir) !== null) {
    return getBridgeStatus(dir, cleanUrl, 'Existing bridge detected; skipped overwrite to keep config safe.')
  }

  mkdirSync(join(dir, '..'), { recursive: true })
  const runCmd = (bin: string, args: string[], cwd?: string) =>
    new Promise<{ code: number; err: string }>((res) => {
      const p = spawn(bin, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
      let err = ''
      p.stderr.on('data', (d: Buffer) => {
        err += d.toString('utf8')
      })
      p.once('close', (code) => res({ code: code ?? 1, err }))
      p.once('error', (e) => res({ code: 1, err: e.message }))
    })

  const cloned = await runCmd('git', ['clone', '--depth', '1', cleanUrl, dir])
  if (cloned.code !== 0) {
    return getBridgeStatus(dir, cleanUrl, `Clone failed: ${cloned.err.trim() || 'git error'}`)
  }

  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  if (existsSync(join(dir, 'package.json'))) {
    await runCmd(npmBin, ['install'], dir)
    const pkg = parseJsonSafe<{ scripts?: Record<string, string> }>(join(dir, 'package.json'), {})
    if (pkg.scripts?.setup) {
      await runCmd(npmBin, ['run', 'setup'], dir)
    }
  }
  for (const dataFile of ['reminders.json', 'products.json']) {
    const p = join(dir, dataFile)
    if (!existsSync(p)) writeFileSync(p, '[]', 'utf8')
  }
  if (!existsSync(join(dir, 'config.json'))) {
    saveBridgeConfig(
      dir,
      {
        workDir: dir,
        projectsRoot: join(homedir(), 'Documents', 'Projects'),
        alertsEnabled: true,
        briefingEnabled: true,
      },
      cleanUrl,
    )
  }
  return getBridgeStatus(dir, cleanUrl)
}

export function addBridgeReminder(
  bridgeDir: string,
  title: string,
  time: string,
  category: string,
  repoUrl: string,
): BridgeStatus {
  const dir = resolve(bridgeDir)
  const filePath = join(dir, 'reminders.json')
  const list = parseJsonSafe<BridgeReminder[]>(filePath, [])
  list.push({
    id: `${Date.now()}`,
    title: title.trim(),
    time: time.trim(),
    category: category || 'task',
    done: false,
  })
  writeFileSync(filePath, JSON.stringify(list, null, 2), 'utf8')
  return getBridgeStatus(dir, repoUrl)
}

export function deleteBridgeReminder(
  bridgeDir: string,
  index: number,
  repoUrl: string,
): BridgeStatus {
  const dir = resolve(bridgeDir)
  const filePath = join(dir, 'reminders.json')
  const list = parseJsonSafe<BridgeReminder[]>(filePath, [])
  if (index >= 0 && index < list.length) {
    list.splice(index, 1)
    writeFileSync(filePath, JSON.stringify(list, null, 2), 'utf8')
  }
  return getBridgeStatus(dir, repoUrl)
}
