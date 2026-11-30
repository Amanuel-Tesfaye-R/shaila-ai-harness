import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { AppSettings, ProviderKind, ThemeMode } from '../shared/types.ts'

const DEFAULT_WORKSPACE = join(homedir(), 'Documents', 'Projects')
const LEGACY_BRIDGE_DIR = join(homedir(), 'Documents', 'Projects', 'shaila-telegram')
const REACH_BRIDGE_DIR = join(homedir(), 'Documents', 'Projects', 'reach')
const DEFAULT_BRIDGE_DIR = existsSync(LEGACY_BRIDGE_DIR) ? LEGACY_BRIDGE_DIR : REACH_BRIDGE_DIR
const DEFAULT_BRIDGE_REPO = 'https://github.com/Amanuel-Tesfaye-R/reach.git'

export function defaultSettings(): AppSettings {
  const envGeminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || ''
  const envOpenAiKey = process.env.DEEPSEEK_API_KEY || process.env.OPENAI_API_KEY || ''
  const hasGeminiEnv = envGeminiKey.trim().length > 0
  const provider: ProviderKind = hasGeminiEnv ? 'gemini' : 'openai-compatible'

  return {
    provider,
    baseUrl:
      process.env.OPENAI_BASE_URL ||
      process.env.DEEPSEEK_BASE_URL ||
      'https://api.deepseek.com/v1',
    apiKey: envOpenAiKey,
    geminiApiKey: envGeminiKey,
    model:
      process.env.DSH_MODEL ||
      (provider === 'gemini' ? 'gemini-4-hydrogen' : 'deepseek-chat'),
    workspaceDir: existsSync(DEFAULT_WORKSPACE) ? DEFAULT_WORKSPACE : process.cwd(),
    theme: 'light',
    bridgeDir: DEFAULT_BRIDGE_DIR,
    bridgeRepoUrl: DEFAULT_BRIDGE_REPO,
    liveModel: 'gemini-2.5-flash-native-audio-latest',
    liveVoice: 'Aoede',
  }
}

export class SettingsStore {
  private readonly filePath: string
  private current: AppSettings

  constructor(userDataDir: string) {
    this.filePath = join(userDataDir, 'shaila-settings.json')
    this.current = this.load()
  }

  private load(): AppSettings {
    const defaults = defaultSettings()
    try {
      if (!existsSync(this.filePath)) return defaults
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<AppSettings>
      const provider: ProviderKind =
        parsed.provider === 'gemini' || parsed.provider === 'openai-compatible'
          ? parsed.provider
          : defaults.provider
      const theme: ThemeMode = parsed.theme === 'dark' ? 'dark' : 'light'
      return {
        provider,
        baseUrl:
          typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
            ? parsed.baseUrl.trim()
            : defaults.baseUrl,
        apiKey: typeof parsed.apiKey === 'string' && parsed.apiKey ? parsed.apiKey : defaults.apiKey,
        geminiApiKey:
          typeof parsed.geminiApiKey === 'string' && parsed.geminiApiKey
            ? parsed.geminiApiKey
            : defaults.geminiApiKey,
        model:
          typeof parsed.model === 'string' && parsed.model.trim()
            ? parsed.model.trim()
            : defaults.model,
        workspaceDir:
          typeof parsed.workspaceDir === 'string' && existsSync(parsed.workspaceDir)
            ? parsed.workspaceDir
            : defaults.workspaceDir,
        theme,
        bridgeDir:
          typeof parsed.bridgeDir === 'string' && parsed.bridgeDir.trim()
            ? parsed.bridgeDir.trim()
            : defaults.bridgeDir,
        bridgeRepoUrl:
          typeof parsed.bridgeRepoUrl === 'string' && parsed.bridgeRepoUrl.trim()
            ? parsed.bridgeRepoUrl.trim()
            : defaults.bridgeRepoUrl,
        liveModel:
          parsed.liveModel === 'gemini-3.8-live' ||
          parsed.liveModel === 'gemini-2.5-flash-native-audio-latest'
            ? parsed.liveModel
            : defaults.liveModel,
        liveVoice:
          typeof parsed.liveVoice === 'string' && parsed.liveVoice.trim()
            ? parsed.liveVoice.trim()
            : defaults.liveVoice,
      }
    } catch {
      return defaults
    }
  }

  get(): AppSettings {
    return { ...this.current }
  }

  save(next: Partial<AppSettings>): AppSettings {
    const provider: ProviderKind =
      next.provider === 'gemini' || next.provider === 'openai-compatible'
        ? next.provider
        : this.current.provider
    const theme: ThemeMode =
      next.theme === 'dark' || next.theme === 'light' ? next.theme : (this.current.theme ?? 'light')
    this.current = {
      provider,
      baseUrl:
        typeof next.baseUrl === 'string' && next.baseUrl.trim()
          ? next.baseUrl.trim()
          : this.current.baseUrl,
      apiKey: typeof next.apiKey === 'string' ? next.apiKey.trim() : this.current.apiKey,
      geminiApiKey:
        typeof next.geminiApiKey === 'string'
          ? next.geminiApiKey.trim()
          : this.current.geminiApiKey,
      model:
        typeof next.model === 'string' && next.model.trim()
          ? next.model.trim()
          : this.current.model,
      workspaceDir:
        typeof next.workspaceDir === 'string' && next.workspaceDir.trim()
          ? next.workspaceDir.trim()
          : this.current.workspaceDir,
      theme,
      bridgeDir:
        typeof next.bridgeDir === 'string' && next.bridgeDir.trim()
          ? next.bridgeDir.trim()
          : this.current.bridgeDir,
      bridgeRepoUrl:
        typeof next.bridgeRepoUrl === 'string' && next.bridgeRepoUrl.trim()
          ? next.bridgeRepoUrl.trim()
          : this.current.bridgeRepoUrl,
      liveModel:
        typeof next.liveModel === 'string' && next.liveModel.trim()
          ? next.liveModel.trim()
          : this.current.liveModel,
      liveVoice:
        typeof next.liveVoice === 'string' && next.liveVoice.trim()
          ? next.liveVoice.trim()
          : this.current.liveVoice,
    }
    mkdirSync(dirname(this.filePath), { recursive: true })
    writeFileSync(this.filePath, JSON.stringify(this.current, null, 2), 'utf8')
    return this.get()
  }
}
