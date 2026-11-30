export type ProviderKind = 'gemini' | 'openai-compatible'
export type ThemeMode = 'light' | 'dark'

export interface AppSettings {
  provider: ProviderKind
  baseUrl: string
  apiKey: string
  geminiApiKey: string
  model: string
  workspaceDir: string
  theme?: ThemeMode
  bridgeDir?: string
  bridgeRepoUrl?: string
  liveModel?: string
  liveVoice?: string
}

export interface BridgeConfigView {
  botToken: string
  allowedChatId: string
  agyPath: string
  workDir: string
  projectsRoot: string
  voiceMode: string
  alertsEnabled: boolean
  diskAlertFloorGB: number
  batteryAlertFloor: number
  briefingEnabled: boolean
  morningBriefingHour: number
  morningBriefingMinute: number
  eveningBriefingHour: number
  eveningBriefingMinute: number
}

export interface BridgeReminder {
  id?: string
  title: string
  time?: string
  dueAt?: string
  category?: string
  done?: boolean
}

export interface BridgeProduct {
  id?: string
  name: string
  notes?: string
  status?: string
}

export interface BridgeStatus {
  installed: boolean
  dir: string
  repoUrl: string
  running: boolean
  supervisorPid: number | null
  bridgePid: number | null
  autoStartEnabled: boolean
  config: BridgeConfigView | null
  logLines: string[]
  reminders: BridgeReminder[]
  products: BridgeProduct[]
  error?: string
}

export interface FsEntry {
  name: string
  path: string
  isDirectory: boolean
}

export interface FileContentResult {
  path: string
  name: string
  content: string
  language: string
}

export interface TerminalExecResult {
  exitCode: number
  output: string
}

export interface ModelOption {
  id: string
  name: string
  provider: ProviderKind
}

export interface SessionSummary {
  id: string
  title: string
  updatedAt: number
  messageCount: number
  cwd: string
}

export interface ToolActivityItem {
  id: string
  callId: string
  name: string
  args: string
  status: 'running' | 'done' | 'error'
  result?: string
}

export interface ChatMessageView {
  id: string
  role: 'user' | 'assistant'
  text: string
  reasoning?: string
  tools?: ToolActivityItem[]
  streaming?: boolean
  error?: string
  timestamp: number
}

export interface EngineStatus {
  ready: boolean
  pluginsLoaded: string[]
  toolCount: number
  activeSessionId: string | null
  running: boolean
  workspaceDir: string
  provider: ProviderKind
  model: string
}

export type EnginePushEvent =
  | { type: 'stream-start'; sessionId: string; messageId: string }
  | { type: 'text-delta'; sessionId: string; messageId: string; text: string }
  | { type: 'reasoning-delta'; sessionId: string; messageId: string; text: string }
  | { type: 'tool-start'; sessionId: string; callId: string; name: string; args: string }
  | { type: 'tool-end'; sessionId: string; callId: string; name: string; isError: boolean; result: string }
  | { type: 'turn-done'; sessionId: string; messageId: string; error?: string }
  | { type: 'status'; status: EngineStatus }
