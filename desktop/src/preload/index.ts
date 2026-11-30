import { contextBridge, ipcRenderer } from 'electron'
import type {
  AppSettings,
  BridgeConfigView,
  BridgeStatus,
  ChatMessageView,
  EnginePushEvent,
  EngineStatus,
  FileContentResult,
  FsEntry,
  ModelOption,
  ProviderKind,
  SessionSummary,
  TerminalExecResult,
} from '../shared/types.ts'

export interface ShailaDesktopApi {
  getEngineStatus(): Promise<EngineStatus>
  getSettings(): Promise<AppSettings>
  saveSettings(next: Partial<AppSettings>): Promise<AppSettings>
  listModels(provider?: ProviderKind): Promise<ModelOption[]>
  pickWorkspace(): Promise<string | null>
  listDir(dirPath?: string): Promise<FsEntry[]>
  readFile(filePath: string): Promise<FileContentResult>
  writeFile(filePath: string, content: string): Promise<{ ok: boolean }>
  runTerminal(command: string): Promise<TerminalExecResult>
  listSessions(): Promise<SessionSummary[]>
  newSession(): Promise<{ sessionId: string; messages: ChatMessageView[] }>
  loadSession(sessionId: string): Promise<{ sessionId: string; messages: ChatMessageView[] }>
  sendMessage(text: string): Promise<void>
  cancelRun(): Promise<void>
  getPersonaText(): Promise<string>
  openExternal(url: string): Promise<void>
  getBridgeStatus(): Promise<BridgeStatus>
  startBridge(): Promise<BridgeStatus>
  stopBridge(): Promise<BridgeStatus>
  restartBridge(): Promise<BridgeStatus>
  setBridgeAutoStart(enable: boolean): Promise<BridgeStatus>
  saveBridgeConfig(patch: Partial<BridgeConfigView>): Promise<BridgeStatus>
  pickBridgeDir(): Promise<BridgeStatus>
  installBridgeFromRepo(repoUrl: string, targetDir?: string): Promise<BridgeStatus>
  addBridgeReminder(title: string, time: string, category: string): Promise<BridgeStatus>
  deleteBridgeReminder(index: number): Promise<BridgeStatus>
  onEvent(listener: (event: EnginePushEvent) => void): () => void
}

const api: ShailaDesktopApi = {
  getEngineStatus: () => ipcRenderer.invoke('shaila:engine-status'),
  getSettings: () => ipcRenderer.invoke('shaila:settings-get'),
  saveSettings: (next) => ipcRenderer.invoke('shaila:settings-save', next),
  listModels: (provider) => ipcRenderer.invoke('shaila:models-list', provider),
  pickWorkspace: () => ipcRenderer.invoke('shaila:workspace-pick'),
  listDir: (dirPath) => ipcRenderer.invoke('shaila:fs-list', dirPath),
  readFile: (filePath) => ipcRenderer.invoke('shaila:fs-read', filePath),
  writeFile: (filePath, content) => ipcRenderer.invoke('shaila:fs-write', filePath, content),
  runTerminal: (command) => ipcRenderer.invoke('shaila:terminal-run', command),
  listSessions: () => ipcRenderer.invoke('shaila:session-list'),
  newSession: () => ipcRenderer.invoke('shaila:session-new'),
  loadSession: (id) => ipcRenderer.invoke('shaila:session-load', id),
  sendMessage: (text) => ipcRenderer.invoke('shaila:chat-send', text),
  cancelRun: () => ipcRenderer.invoke('shaila:chat-cancel'),
  getPersonaText: () => ipcRenderer.invoke('shaila:persona-text'),
  openExternal: (url) => ipcRenderer.invoke('shaila:open-external', url),
  getBridgeStatus: () => ipcRenderer.invoke('shaila:bridge-status'),
  startBridge: () => ipcRenderer.invoke('shaila:bridge-start'),
  stopBridge: () => ipcRenderer.invoke('shaila:bridge-stop'),
  restartBridge: () => ipcRenderer.invoke('shaila:bridge-restart'),
  setBridgeAutoStart: (enable) => ipcRenderer.invoke('shaila:bridge-autostart', enable),
  saveBridgeConfig: (patch) => ipcRenderer.invoke('shaila:bridge-save-config', patch),
  pickBridgeDir: () => ipcRenderer.invoke('shaila:bridge-pick-dir'),
  installBridgeFromRepo: (repoUrl, targetDir) =>
    ipcRenderer.invoke('shaila:bridge-install-repo', repoUrl, targetDir),
  addBridgeReminder: (title, time, category) =>
    ipcRenderer.invoke('shaila:bridge-add-reminder', title, time, category),
  deleteBridgeReminder: (index) => ipcRenderer.invoke('shaila:bridge-delete-reminder', index),
  onEvent: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: EnginePushEvent) => {
      listener(payload)
    }
    ipcRenderer.on('shaila:event', handler)
    return () => ipcRenderer.removeListener('shaila:event', handler)
  },
}

contextBridge.exposeInMainWorld('shailaDesktop', api)
