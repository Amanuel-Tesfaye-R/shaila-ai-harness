import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Cpu,
  FileText,
  Folder,
  FolderOpen,
  Loader2,
  Moon,
  PanelLeft,
  PanelRight,
  Phone,
  PhoneOff,
  Plus,
  RefreshCw,
  Save,
  Send,
  Settings,
  Square,
  Sun,
  Terminal,
  X,
} from 'lucide-react'
import type {
  AppSettings,
  BridgeStatus,
  ChatMessageView,
  EnginePushEvent,
  EngineStatus,
  FileContentResult,
  FsEntry,
  ModelOption,
  ProviderKind,
  SessionSummary,
  ToolActivityItem,
} from '../shared/types.ts'
import type { ShailaDesktopApi } from '../preload/index.ts'
import shailaIcon from './assets/shaila.png'
import { BridgePanel } from './components/BridgePanel.tsx'
import { LiveCallDock, useGeminiLiveCall } from './components/GeminiLiveCall.tsx'
import { HomeSplashCanvas } from './components/HomeSplashCanvas.tsx'

declare global {
  interface Window {
    shailaDesktop: ShailaDesktopApi
  }
}

const OPENAI_PRESETS = [
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: 'DeepSeek R1', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-reasoner' },
  { label: 'Ollama', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5-coder:14b' },
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
]

function FileTreeNode({
  entry,
  depth,
  dark,
  activeFilePath,
  onOpenFile,
}: {
  entry: FsEntry
  depth: number
  dark: boolean
  activeFilePath: string | null
  onOpenFile: (path: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [children, setChildren] = useState<FsEntry[] | null>(null)

  const toggleDir = async () => {
    if (!entry.isDirectory) {
      onOpenFile(entry.path)
      return
    }
    const next = !expanded
    setExpanded(next)
    if (next && children === null) {
      const items = await window.shailaDesktop.listDir(entry.path)
      setChildren(items)
    }
  }

  const selected = !entry.isDirectory && activeFilePath === entry.path

  return (
    <div>
      <button
        type="button"
        onClick={() => void toggleDir()}
        style={{ paddingLeft: `${8 + depth * 12}px` }}
        className={`flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-[12px] transition ${
          selected
            ? dark
              ? 'bg-[#FF5A1F]/16 text-[#FF7A45] font-medium'
              : 'bg-orange-50 text-orange-800 font-medium ring-1 ring-orange-200/80'
            : dark
              ? 'text-zinc-300 hover:bg-zinc-900'
              : 'text-stone-700 hover:bg-orange-50/50'
        }`}
      >
        {entry.isDirectory ? (
          <>
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-stone-400" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-stone-400" />
            )}
            <Folder
              className={`h-3.5 w-3.5 shrink-0 ${
                expanded
                  ? 'text-[#FF5A1F]'
                  : dark
                    ? 'text-orange-400/75'
                    : 'text-orange-500/80'
              }`}
            />
          </>
        ) : (
          <>
            <span className="w-3.5 shrink-0" />
            <FileText
              className={`h-3.5 w-3.5 shrink-0 ${
                selected ? 'text-[#FF5A1F]' : 'text-stone-400'
              }`}
            />
          </>
        )}
        <span className="truncate">{entry.name}</span>
      </button>
      {expanded && children && (
        <div>
          {children.map((child) => (
            <FileTreeNode
              key={child.path}
              entry={child}
              depth={depth + 1}
              dark={dark}
              activeFilePath={activeFilePath}
              onOpenFile={onOpenFile}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function ToolRow({
  tool,
  dark,
  onOpenPath,
}: {
  tool: ToolActivityItem
  dark: boolean
  onOpenPath: (path: string) => void
}) {
  const [open, setOpen] = useState(false)

  let maybePath: string | null = null
  try {
    const parsed = JSON.parse(tool.args) as { path?: unknown }
    if ((tool.name === 'read_file' || tool.name === 'write_file') && typeof parsed.path === 'string') {
      maybePath = parsed.path
    }
  } catch {
    // Ignore unparseable args.
  }

  return (
    <div
      className={`overflow-hidden rounded-lg border text-xs ${
        dark ? 'border-[#1E1E22] bg-[#0A0A0C]' : 'border-[#EDE4DC] bg-[#FCF9F6]'
      }`}
    >
      <div className="flex items-center gap-2 px-3 py-1.5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          {tool.status === 'running' ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#FF5A1F]" />
          ) : tool.status === 'error' ? (
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#FF5A1F]" />
          )}
          <span className={`font-mono font-medium ${dark ? 'text-zinc-200' : 'text-stone-800'}`}>
            {tool.name}
          </span>
          <span className="truncate font-mono text-[11px] text-zinc-500">{tool.args}</span>
        </button>
        {maybePath && (
          <button
            type="button"
            onClick={() => onOpenPath(maybePath)}
            className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium transition ${
              dark
                ? 'bg-[#18181B] text-[#FF7A45] hover:bg-[#27272A]'
                : 'bg-orange-50 text-orange-700 hover:bg-orange-100'
            }`}
          >
            Open
          </button>
        )}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="text-zinc-400 hover:text-zinc-200"
        >
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>
      </div>
      {open && (
        <div
          className={`space-y-2 border-t px-3 py-2 font-mono text-[11px] ${
            dark ? 'border-[#1E1E22] bg-black' : 'border-[#EDE4DC] bg-white'
          }`}
        >
          <div>
            <div className="mb-0.5 text-[10px] font-semibold uppercase text-zinc-500">Args</div>
            <pre className="overflow-x-auto whitespace-pre-wrap break-all">{tool.args}</pre>
          </div>
          {tool.result !== undefined && (
            <div>
              <div className="mb-0.5 text-[10px] font-semibold uppercase text-zinc-500">Output</div>
              <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-words">
                {tool.result}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function App() {
  const [status, setStatus] = useState<EngineStatus | null>(null)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [models, setModels] = useState<ModelOption[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [sessions, setSessions] = useState<SessionSummary[]>([])
  const [messages, setMessages] = useState<ChatMessageView[]>([])
  const [input, setInput] = useState('')

  // Layout state
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [sidebarTab, setSidebarTab] = useState<'sessions' | 'files'>('files')
  const [sidebarWidth, setSidebarWidth] = useState(268)
  const [rightOpen, setRightOpen] = useState(true)
  const [rightTab, setRightTab] = useState<'editor' | 'terminal' | 'bridge' | 'plugins'>('editor')
  const [rightWidth, setRightWidth] = useState(440)

  // Telegram Bridge & Gemini Live Call state
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus | null>(null)
  const call = useGeminiLiveCall(settings, (liveModel, liveVoice) => {
    void window.shailaDesktop.saveSettings({ liveModel, liveVoice }).then((saved) => {
      setSettings(saved)
      setDraftSettings(saved)
    })
  })

  // Explorer + Editor state
  const [rootEntries, setRootEntries] = useState<FsEntry[]>([])
  const [openFile, setOpenFile] = useState<FileContentResult | null>(null)
  const [editorText, setEditorText] = useState('')
  const [savedNotice, setSavedNotice] = useState(false)

  // Terminal state
  const [termCmd, setTermCmd] = useState('')
  const [termRunning, setTermRunning] = useState(false)
  const [termLogs, setTermLogs] = useState<Array<{ cmd: string; code: number; output: string }>>([])

  // Settings modal
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [draftSettings, setDraftSettings] = useState<AppSettings | null>(null)

  const feedEndRef = useRef<HTMLDivElement>(null)
  const dark = settings?.theme === 'dark'

  const refreshSessions = async () => {
    setSessions(await window.shailaDesktop.listSessions())
  }

  const refreshFiles = async () => {
    setRootEntries(await window.shailaDesktop.listDir())
  }

  const refreshModels = async (provider?: ProviderKind) => {
    setLoadingModels(true)
    try {
      setModels(await window.shailaDesktop.listModels(provider))
    } finally {
      setLoadingModels(false)
    }
  }

  const handleOpenFile = async (filePath: string) => {
    try {
      const target =
        settings && !/^[a-zA-Z]:[\\/]|^\//.test(filePath)
          ? `${settings.workspaceDir}\\${filePath}`
          : filePath
      const res = await window.shailaDesktop.readFile(target)
      setOpenFile(res)
      setEditorText(res.content)
      setRightOpen(true)
      setRightTab('editor')
    } catch {
      // Ignore unreadable targets.
    }
  }

  const handleSaveFile = async () => {
    if (!openFile) return
    await window.shailaDesktop.writeFile(openFile.path, editorText)
    setOpenFile({ ...openFile, content: editorText })
    setSavedNotice(true)
    setTimeout(() => setSavedNotice(false), 1500)
  }

  const handleRunTerminal = async () => {
    const cmd = termCmd.trim()
    if (!cmd || termRunning) return
    setTermCmd('')
    setTermRunning(true)
    try {
      const res = await window.shailaDesktop.runTerminal(cmd)
      setTermLogs((prev) => [...prev, { cmd, code: res.exitCode, output: res.output }])
    } finally {
      setTermRunning(false)
    }
  }

  useEffect(() => {
    const requestedTab = new URLSearchParams(window.location.search).get('tab')
    if (requestedTab === 'bridge') {
      setRightOpen(true)
      setRightTab('bridge')
    }
    void (async () => {
      const [st, cfg, list, modelList, entries, br] = await Promise.all([
        window.shailaDesktop.getEngineStatus(),
        window.shailaDesktop.getSettings(),
        window.shailaDesktop.listSessions(),
        window.shailaDesktop.listModels(),
        window.shailaDesktop.listDir(),
        window.shailaDesktop.getBridgeStatus(),
      ])
      setStatus(st)
      setSettings(cfg)
      setDraftSettings(cfg)
      setSessions(list)
      setModels(modelList)
      setRootEntries(entries)
      setBridgeStatus(br)
      if (st.activeSessionId) {
        const loaded = await window.shailaDesktop.loadSession(st.activeSessionId)
        setMessages(loaded.messages)
      }
      const needsKey =
        cfg.provider === 'gemini'
          ? !cfg.geminiApiKey
          : !cfg.apiKey && !cfg.baseUrl.includes('127.0.0.1') && !cfg.baseUrl.includes('localhost')
      if (needsKey) {
        setSettingsOpen(true)
      }
    })()
  }, [])

  useEffect(() => {
    const off = window.shailaDesktop.onEvent((ev: EnginePushEvent) => {
      if (ev.type === 'status') {
        setStatus(ev.status)
        return
      }
      if (ev.type === 'stream-start') {
        setMessages((prev) => {
          if (prev.some((m) => m.id === ev.messageId)) return prev
          return [
            ...prev,
            {
              id: ev.messageId,
              role: 'assistant',
              text: '',
              reasoning: '',
              tools: [],
              streaming: true,
              timestamp: Date.now(),
            },
          ]
        })
        return
      }
      if (ev.type === 'text-delta') {
        setMessages((prev) => {
          const idx = prev.findIndex((m) => m.id === ev.messageId)
          if (idx === -1) {
            return [
              ...prev,
              {
                id: ev.messageId,
                role: 'assistant',
                text: ev.text,
                tools: [],
                streaming: true,
                timestamp: Date.now(),
              },
            ]
          }
          const copy = [...prev]
          const cur = copy[idx]!
          copy[idx] = { ...cur, text: cur.text + ev.text }
          return copy
        })
        return
      }
      if (ev.type === 'reasoning-delta') {
        setMessages((prev) => {
          const idx = prev.findIndex((m) => m.id === ev.messageId)
          if (idx === -1) {
            return [
              ...prev,
              {
                id: ev.messageId,
                role: 'assistant',
                text: '',
                reasoning: ev.text,
                tools: [],
                streaming: true,
                timestamp: Date.now(),
              },
            ]
          }
          const copy = [...prev]
          const cur = copy[idx]!
          copy[idx] = { ...cur, reasoning: (cur.reasoning ?? '') + ev.text }
          return copy
        })
        return
      }
      if (ev.type === 'tool-start') {
        setMessages((prev) => {
          const copy = [...prev]
          const lastIdx = copy.length - 1
          const target = copy[lastIdx]
          const item: ToolActivityItem = {
            id: ev.callId,
            callId: ev.callId,
            name: ev.name,
            args: ev.args,
            status: 'running',
          }
          if (target && target.role === 'assistant') {
            copy[lastIdx] = { ...target, tools: [...(target.tools ?? []), item] }
            return copy
          }
          return [
            ...copy,
            {
              id: `tool-msg-${ev.callId}`,
              role: 'assistant',
              text: '',
              tools: [item],
              streaming: true,
              timestamp: Date.now(),
            },
          ]
        })
        return
      }
      if (ev.type === 'tool-end') {
        setMessages((prev) =>
          prev.map((m) => {
            if (!m.tools?.some((t) => t.callId === ev.callId)) return m
            return {
              ...m,
              tools: m.tools.map((t) =>
                t.callId === ev.callId
                  ? { ...t, status: ev.isError ? 'error' : 'done', result: ev.result }
                  : t,
              ),
            }
          }),
        )
        void refreshFiles()
        return
      }
      if (ev.type === 'turn-done') {
        setMessages((prev) => {
          const idx = prev.findIndex((m) => m.id === ev.messageId)
          if (idx === -1 && ev.error) {
            return [
              ...prev,
              {
                id: ev.messageId,
                role: 'assistant',
                text: '',
                error: ev.error,
                streaming: false,
                timestamp: Date.now(),
              },
            ]
          }
          return prev.map((m) =>
            m.id === ev.messageId
              ? { ...m, streaming: false, ...(ev.error ? { error: ev.error } : {}) }
              : { ...m, streaming: false },
          )
        })
        void refreshSessions()
      }
    })
    return off
  }, [])

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const startResizeLeft = (e: React.MouseEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startW = sidebarWidth
    const onMove = (ev: MouseEvent) => {
      setSidebarWidth(Math.min(420, Math.max(220, startW + ev.clientX - startX)))
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const startResizeRight = (e: React.MouseEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startW = rightWidth
    const onMove = (ev: MouseEvent) => {
      setRightWidth(Math.min(720, Math.max(300, startW - (ev.clientX - startX))))
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const handleSend = async () => {
    const trimmed = input.trim()
    if (!trimmed || status?.running) return
    setInput('')
    setMessages((prev) => [
      ...prev,
      {
        id: `user-${Date.now()}`,
        role: 'user',
        text: trimmed,
        timestamp: Date.now(),
      },
    ])
    await window.shailaDesktop.sendMessage(trimmed)
    void refreshSessions()
  }

  const handleQuickModelChange = async (modelId: string) => {
    if (!settings) return
    const saved = await window.shailaDesktop.saveSettings({ model: modelId })
    setSettings(saved)
    setDraftSettings(saved)
  }

  const handleToggleTheme = async () => {
    if (!settings) return
    const nextTheme = settings.theme === 'dark' ? 'light' : 'dark'
    const saved = await window.shailaDesktop.saveSettings({ theme: nextTheme })
    setSettings(saved)
    setDraftSettings(saved)
  }

  const handleNewSession = async () => {
    const res = await window.shailaDesktop.newSession()
    setMessages(res.messages)
    await refreshSessions()
  }

  const handleSelectSession = async (id: string) => {
    const res = await window.shailaDesktop.loadSession(id)
    setMessages(res.messages)
  }

  const handlePickWorkspace = async () => {
    const dir = await window.shailaDesktop.pickWorkspace()
    if (dir) {
      const cfg = await window.shailaDesktop.getSettings()
      setSettings(cfg)
      setDraftSettings(cfg)
      setOpenFile(null)
      await refreshFiles()
    }
  }

  const handleSaveSettings = async () => {
    if (!draftSettings) return
    const saved = await window.shailaDesktop.saveSettings(draftSettings)
    setSettings(saved)
    setDraftSettings(saved)
    setSettingsOpen(false)
    await refreshModels(saved.provider)
  }

  const switchDraftProvider = async (provider: ProviderKind) => {
    if (!draftSettings) return
    const defaultModel = provider === 'gemini' ? 'gemini-4-hydrogen' : 'deepseek-chat'
    const next: AppSettings = {
      ...draftSettings,
      provider,
      model: provider === settings?.provider ? settings.model : defaultModel,
    }
    setDraftSettings(next)
    await window.shailaDesktop.saveSettings({ provider, model: next.model })
    const saved = await window.shailaDesktop.getSettings()
    setSettings(saved)
    await refreshModels(provider)
  }

  const modelChoices =
    settings && !models.some((m) => m.id === settings.model)
      ? [{ id: settings.model, name: settings.model, provider: settings.provider }, ...models]
      : models

  const folderName = settings?.workspaceDir.split(/[/\\]/).filter(Boolean).pop() ?? 'Workspace'
  const fileDirty = openFile !== null && editorText !== openFile.content

  return (
    <div
      className={`flex h-screen flex-col select-none ${
        dark ? 'bg-black text-zinc-100' : 'bg-[#FAF8F6] text-stone-900'
      }`}
    >
      {/* Integrated Windows Chrome Header */}
      <header className="titlebar-drag flex h-[38px] shrink-0 items-center justify-between px-3 pr-36">
        <div className="titlebar-nodrag flex items-center gap-1.5">
          <div className="mr-1 flex items-center gap-1.5 px-1">
            <img src={shailaIcon} alt="Shaila" className="h-4.5 w-4.5 rounded-md shadow-2xs" />
            <span className="text-xs font-semibold tracking-tight">Shaila</span>
          </div>

          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            title="Toggle Sidebar"
            className={`rounded-md p-1.5 transition ${
              dark
                ? 'text-zinc-400 hover:bg-zinc-900 hover:text-[#FF7A45]'
                : 'text-stone-500 hover:bg-orange-100/60 hover:text-orange-700'
            }`}
          >
            <PanelLeft className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={handleNewSession}
            title="New Session"
            className={`rounded-md p-1.5 transition ${
              dark
                ? 'text-zinc-400 hover:bg-zinc-900 hover:text-[#FF7A45]'
                : 'text-stone-500 hover:bg-orange-100/60 hover:text-orange-700'
            }`}
          >
            <Plus className="h-4 w-4" />
          </button>

          <div
            className={`mx-1 h-4 w-px ${dark ? 'bg-zinc-800' : 'bg-[#E8DFD7]'}`}
          />

          <button
            type="button"
            onClick={handlePickWorkspace}
            title={settings?.workspaceDir}
            className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition ${
              dark
                ? 'text-zinc-200 hover:bg-zinc-900'
                : 'text-stone-700 hover:bg-orange-100/50'
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5 text-[#FF5A1F]" />
            <span className="max-w-[180px] truncate">{folderName}</span>
          </button>
        </div>

        <div className="titlebar-nodrag flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setRightOpen((v) => (v && rightTab === 'editor' ? false : true))
              setRightTab('editor')
            }}
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs transition ${
              rightOpen && rightTab === 'editor'
                ? dark
                  ? 'bg-[#FF5A1F]/16 text-[#FF7A45] font-medium'
                  : 'bg-orange-50 text-orange-700 font-medium ring-1 ring-orange-200/80'
                : dark
                  ? 'text-zinc-400 hover:bg-zinc-900'
                  : 'text-stone-600 hover:bg-orange-100/50'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>Files</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setRightOpen((v) => (v && rightTab === 'terminal' ? false : true))
              setRightTab('terminal')
            }}
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs transition ${
              rightOpen && rightTab === 'terminal'
                ? dark
                  ? 'bg-[#FF5A1F]/16 text-[#FF7A45] font-medium'
                  : 'bg-orange-50 text-orange-700 font-medium ring-1 ring-orange-200/80'
                : dark
                  ? 'text-zinc-400 hover:bg-zinc-900'
                  : 'text-stone-600 hover:bg-orange-100/50'
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            <span>Terminal</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setRightOpen((v) => (v && rightTab === 'bridge' ? false : true))
              setRightTab('bridge')
              void window.shailaDesktop.getBridgeStatus().then(setBridgeStatus)
            }}
            title="Telegram Bridge Manager"
            className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition ${
              rightOpen && rightTab === 'bridge'
                ? dark
                  ? 'bg-[#FF5A1F]/16 text-[#FF7A45] font-medium'
                  : 'bg-orange-50 text-orange-700 font-medium ring-1 ring-orange-200/80'
                : dark
                  ? 'text-zinc-400 hover:bg-zinc-900'
                  : 'text-stone-600 hover:bg-orange-100/50'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                bridgeStatus?.running ? 'bg-emerald-500' : 'bg-zinc-500'
              }`}
            />
            <Send className="h-3 w-3" />
            <span>Bridge</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setRightOpen((v) => (v && rightTab === 'plugins' ? false : true))
              setRightTab('plugins')
            }}
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs transition ${
              rightOpen && rightTab === 'plugins'
                ? dark
                  ? 'bg-[#FF5A1F]/16 text-[#FF7A45] font-medium'
                  : 'bg-orange-50 text-orange-700 font-medium ring-1 ring-orange-200/80'
                : dark
                  ? 'text-zinc-400 hover:bg-zinc-900'
                  : 'text-stone-600 hover:bg-orange-100/50'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>{status ? status.pluginsLoaded.length : 0}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleToggleTheme()}
            title="Toggle White+Orange / Dark+Orange"
            className={`rounded-md p-1.5 transition ${
              dark
                ? 'text-[#FF7A45] hover:bg-zinc-900'
                : 'text-stone-500 hover:bg-orange-100/60 hover:text-orange-700'
            }`}
          >
            {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setDraftSettings(settings)
              setSettingsOpen(true)
              if (settings) void refreshModels(settings.provider)
            }}
            title="Model & Provider Settings"
            className={`rounded-md p-1.5 transition ${
              dark
                ? 'text-zinc-400 hover:bg-zinc-900 hover:text-[#FF7A45]'
                : 'text-stone-500 hover:bg-orange-100/60 hover:text-orange-700'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setRightOpen((v) => !v)}
            title="Toggle Inspector Panel"
            className={`rounded-md p-1.5 transition ${
              dark
                ? 'text-zinc-400 hover:bg-zinc-900 hover:text-[#FF7A45]'
                : 'text-stone-500 hover:bg-orange-100/60 hover:text-orange-700'
            }`}
          >
            <PanelRight className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Three-Column IDE / Harness Frame */}
      <div className="flex min-h-0 flex-1">
        {/* Left Sidebar */}
        {sidebarOpen && (
          <>
            <aside
              style={{ width: `${sidebarWidth}px` }}
              className="flex shrink-0 flex-col px-2 pb-2"
            >
              <div
                className={`mb-2 grid grid-cols-2 rounded-lg p-0.5 text-xs ${
                  dark ? 'bg-[#0C0C0E] ring-1 ring-zinc-900' : 'bg-[#EFE9E3]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSidebarTab('files')}
                  className={`rounded-md py-1 font-medium transition ${
                    sidebarTab === 'files'
                      ? dark
                        ? 'bg-[#18181B] text-[#FF7A45] shadow-xs'
                        : 'bg-white text-orange-700 shadow-xs'
                      : 'text-zinc-500'
                  }`}
                >
                  Explorer
                </button>
                <button
                  type="button"
                  onClick={() => setSidebarTab('sessions')}
                  className={`rounded-md py-1 font-medium transition ${
                    sidebarTab === 'sessions'
                      ? dark
                        ? 'bg-[#18181B] text-[#FF7A45] shadow-xs'
                        : 'bg-white text-orange-700 shadow-xs'
                      : 'text-zinc-500'
                  }`}
                >
                  Sessions
                </button>
              </div>

              {sidebarTab === 'files' ? (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="mb-1 flex items-center justify-between px-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                    <span className="truncate">{folderName}</span>
                    <button
                      type="button"
                      onClick={() => void refreshFiles()}
                      className="rounded p-0.5 hover:bg-zinc-900 hover:text-[#FF7A45]"
                    >
                      <RefreshCw className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="flex-1 overflow-y-auto pr-1">
                    {rootEntries.map((entry) => (
                      <FileTreeNode
                        key={entry.path}
                        entry={entry}
                        depth={0}
                        dark={dark}
                        activeFilePath={openFile?.path ?? null}
                        onOpenFile={(p) => void handleOpenFile(p)}
                      />
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex min-h-0 flex-1 flex-col">
                  <button
                    type="button"
                    onClick={handleNewSession}
                    className={`mb-2 flex w-full items-center justify-center gap-1.5 rounded-lg border py-1.5 text-xs font-medium transition ${
                      dark
                        ? 'border-zinc-800 bg-[#0A0A0C] text-[#FF7A45] hover:border-[#FF5A1F]/50'
                        : 'border-orange-200/80 bg-white text-orange-700 shadow-2xs hover:bg-orange-50'
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    New Session
                  </button>
                  <div className="flex-1 space-y-0.5 overflow-y-auto">
                    {sessions.map((s) => {
                      const active = status?.activeSessionId === s.id
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => void handleSelectSession(s.id)}
                          className={`w-full rounded-lg px-2.5 py-2 text-left transition ${
                            active
                              ? dark
                                ? 'bg-[#FF5A1F]/15 text-[#FF8C5A] ring-1 ring-[#FF5A1F]/35'
                                : 'bg-white text-stone-900 shadow-2xs ring-1 ring-orange-200'
                              : dark
                                ? 'text-zinc-400 hover:bg-zinc-900'
                                : 'text-stone-600 hover:bg-orange-100/40'
                          }`}
                        >
                          <div className="truncate text-xs font-medium">{s.title}</div>
                          <div className="mt-0.5 flex items-center justify-between text-[10px] text-zinc-500">
                            <span>{s.messageCount} messages</span>
                            <span>
                              {new Date(s.updatedAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </aside>
            <div
              onMouseDown={startResizeLeft}
              className="w-1 shrink-0 cursor-col-resize hover:bg-[#FF5A1F]/40"
            />
          </>
        )}

        {/* Center Sheet (Rounded top-left IDE sheet) */}
        <main
          className={`flex min-w-0 flex-1 flex-col overflow-hidden border-t ${
            sidebarOpen ? 'rounded-tl-2xl border-l' : ''
          } ${
            dark
              ? 'border-[#18181B] bg-[#050506]'
              : 'border-[#EDE4DC] bg-white shadow-[0_0_24px_rgba(234,88,12,0.04)]'
          }`}
        >
          {/* Feed */}
          <HomeSplashCanvas
            dark={dark}
            active={messages.length === 0}
            callActive={call.phase === 'connected' || call.phase === 'connecting'}
            inputLevelRef={call.inputLevelRef}
            outputLevelRef={call.outputLevelRef}
          >
            {messages.length === 0 ? (
              <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center text-center">
                <img
                  src={shailaIcon}
                  alt="Shaila"
                  className="mb-4 h-14 w-14 rounded-2xl shadow-md ring-1 ring-orange-500/25"
                />
                <h1
                  className={`text-2xl font-semibold tracking-tight ${
                    dark ? 'text-white' : 'text-stone-900'
                  }`}
                >
                  Shaila
                </h1>
                <p className="mt-1.5 text-sm text-zinc-500">
                  Working in <span className="font-mono text-xs">{settings?.workspaceDir}</span>
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  {[
                    'Inspect the files in this workspace',
                    'Check git status across repositories',
                    'Summarize the architecture of this workspace',
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => setInput(prompt)}
                      className={`rounded-full border px-3.5 py-1.5 text-xs transition ${
                        dark
                          ? 'border-[#1E1E22] bg-[#0B0B0D] text-zinc-300 hover:border-[#FF5A1F]/60 hover:text-[#FF7A45]'
                          : 'border-[#EDE4DC] bg-[#FCF9F6] text-stone-700 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-800'
                      }`}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-3xl space-y-5">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    {m.role === 'user' ? (
                      <div
                        className={`max-w-[82%] rounded-2xl rounded-br-sm border px-4 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap ${
                          dark
                            ? 'border-[#FF5A1F]/30 bg-[#121215] text-zinc-100'
                            : 'border-[#FFE2CE] bg-[#FFF4EC] text-stone-900'
                        }`}
                      >
                        {m.text}
                      </div>
                    ) : (
                      <div className="w-full space-y-2.5">
                        {m.reasoning && m.reasoning.trim() && (
                          <details
                            className={`rounded-lg border px-3 py-2 text-xs ${
                              dark
                                ? 'border-[#1E1E22] bg-[#0A0A0C] text-zinc-400'
                                : 'border-[#EDE4DC] bg-[#FCF9F6] text-stone-600'
                            }`}
                          >
                            <summary className="cursor-pointer text-[11px] font-medium text-zinc-500">
                              Thought process
                            </summary>
                            <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] leading-relaxed">
                              {m.reasoning}
                            </pre>
                          </details>
                        )}
                        {m.tools && m.tools.length > 0 && (
                          <div className="space-y-1.5">
                            {m.tools.map((tool) => (
                              <ToolRow
                                key={tool.id}
                                tool={tool}
                                dark={dark}
                                onOpenPath={(p) => void handleOpenFile(p)}
                              />
                            ))}
                          </div>
                        )}
                        {m.text && (
                          <div
                            className={`whitespace-pre-wrap text-[14px] leading-relaxed ${
                              dark ? 'text-zinc-200' : 'text-stone-800'
                            }`}
                          >
                            {m.text}
                          </div>
                        )}
                        {m.streaming && !m.text && (!m.tools || m.tools.length === 0) && (
                          <div className="flex items-center gap-2 text-xs text-[#FF5A1F]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Working...</span>
                          </div>
                        )}
                        {m.error && (
                          <div
                            className={`rounded-lg border px-3 py-2 text-xs ${
                              dark
                                ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                                : 'border-rose-200 bg-rose-50 text-rose-700'
                            }`}
                          >
                            {m.error}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
                <div ref={feedEndRef} />
              </div>
            )}
          </HomeSplashCanvas>

          {/* Composer + Inline Call Dock */}
          <div className="px-6 pb-4 pt-2">
            <LiveCallDock dark={dark} call={call} />
            <div
              className={`mx-auto max-w-3xl rounded-2xl border p-2.5 transition ${
                dark
                  ? 'border-[#1E1E22] bg-[#0A0A0C] focus-within:border-[#FF5A1F]'
                  : 'border-[#E9DFD6] bg-white shadow-[0_2px_12px_rgba(234,88,12,0.06)] focus-within:border-orange-300'
              }`}
            >
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void handleSend()
                  }
                }}
                placeholder="Ask anything, inspect files, or run commands..."
                className={`max-h-40 min-h-[44px] w-full resize-none bg-transparent px-1.5 py-1 text-[14px] focus:outline-none ${
                  dark ? 'text-zinc-100 placeholder:text-zinc-600' : 'text-stone-900 placeholder:text-stone-400'
                }`}
              />
              <div className="mt-1.5 flex items-center justify-between pt-1">
                <div className="flex items-center gap-2">
                  {settings && (
                    <select
                      value={settings.model}
                      onChange={(e) => void handleQuickModelChange(e.target.value)}
                      className={`max-w-[230px] rounded-md border px-2 py-1 font-mono text-[11px] focus:outline-none ${
                        dark
                          ? 'border-[#1E1E22] bg-black text-zinc-300'
                          : 'border-[#EDE4DC] bg-[#FAF8F6] text-stone-700'
                      }`}
                    >
                      {modelChoices.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id}
                        </option>
                      ))}
                    </select>
                  )}
                  <span className="text-[11px] text-zinc-500">
                    {status?.toolCount ?? 0} tools
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (call.phase === 'idle' || call.phase === 'error') {
                        void call.startCall()
                      } else {
                        call.endCall()
                      }
                    }}
                    title={
                      call.phase === 'connected' || call.phase === 'connecting'
                        ? 'End Voice Call'
                        : 'Call Shaila (Gemini Live)'
                    }
                    className={`flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition ${
                      call.phase === 'connected' || call.phase === 'connecting'
                        ? 'bg-rose-600 text-white hover:bg-rose-500'
                        : dark
                          ? 'border border-[#1E1E22] bg-[#121215] text-[#FF7A45] hover:border-[#FF5A1F]'
                          : 'border border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100'
                    }`}
                  >
                    {call.phase === 'connected' || call.phase === 'connecting' ? (
                      <>
                        <PhoneOff className="h-3.5 w-3.5" />
                        <span>End</span>
                      </>
                    ) : (
                      <>
                        <Phone className="h-3.5 w-3.5" />
                        <span>Call</span>
                      </>
                    )}
                  </button>

                  {status?.running ? (
                    <button
                      type="button"
                      onClick={() => void window.shailaDesktop.cancelRun()}
                      className="flex h-8 items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-medium text-white hover:bg-rose-500"
                    >
                      <Square className="h-3 w-3 fill-current" />
                      Stop
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleSend()}
                      disabled={!input.trim()}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FF5A1F] text-white shadow-xs transition hover:bg-[#E54B12] disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </main>

        {/* Right Inspector Column (Editor / Terminal / Engine) */}
        {rightOpen && (
          <>
            <div
              onMouseDown={startResizeRight}
              className="w-1 shrink-0 cursor-col-resize hover:bg-[#FF5A1F]/40"
            />
            <aside
              style={{ width: `${rightWidth}px` }}
              className={`flex shrink-0 flex-col border-t border-l ${
                dark ? 'border-[#18181B] bg-[#030304]' : 'border-[#EDE4DC] bg-[#FCF9F6]'
              }`}
            >
              <div
                className={`flex h-9 shrink-0 items-center justify-between border-b px-3 text-xs ${
                  dark ? 'border-[#18181B]' : 'border-[#EDE4DC]'
                }`}
              >
                <div className="flex items-center gap-1">
                  {(['editor', 'terminal', 'bridge', 'plugins'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => {
                        setRightTab(tab)
                        if (tab === 'bridge') {
                          void window.shailaDesktop.getBridgeStatus().then(setBridgeStatus)
                        }
                      }}
                      className={`rounded-md px-2 py-1 capitalize transition ${
                        rightTab === tab
                          ? dark
                            ? 'bg-[#18181B] font-medium text-[#FF7A45]'
                            : 'bg-white font-medium text-orange-700 shadow-2xs ring-1 ring-orange-200/80'
                          : 'text-zinc-500 hover:text-[#FF7A45]'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
                {rightTab === 'editor' && openFile && (
                  <button
                    type="button"
                    onClick={() => void handleSaveFile()}
                    disabled={!fileDirty && !savedNotice}
                    className={`flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition ${
                      savedNotice
                        ? 'bg-emerald-50 text-emerald-700'
                        : fileDirty
                          ? 'bg-[#FF5A1F] text-white hover:bg-[#E54B12]'
                          : 'text-zinc-500'
                    }`}
                  >
                    {savedNotice ? <Check className="h-3 w-3" /> : <Save className="h-3 w-3" />}
                    <span>{savedNotice ? 'Saved' : 'Save'}</span>
                  </button>
                )}
              </div>

              {rightTab === 'editor' && (
                <div className="flex min-h-0 flex-1 flex-col select-text">
                  {openFile ? (
                    <>
                      <div
                        className={`truncate border-b px-3 py-1.5 font-mono text-[11px] text-zinc-500 ${
                          dark ? 'border-[#18181B] bg-[#08080A]' : 'border-[#EDE4DC] bg-white'
                        }`}
                      >
                        {openFile.path}
                      </div>
                      <textarea
                        value={editorText}
                        onChange={(e) => setEditorText(e.target.value)}
                        spellCheck={false}
                        className={`flex-1 resize-none p-3 font-mono text-[12px] leading-relaxed focus:outline-none ${
                          dark ? 'bg-black text-zinc-200' : 'bg-white text-stone-800'
                        }`}
                      />
                    </>
                  ) : (
                    <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-zinc-500">
                      Select any file in Explorer or click Open on a file tool step.
                    </div>
                  )}
                </div>
              )}

              {rightTab === 'terminal' && (
                <div className="flex min-h-0 flex-1 flex-col select-text">
                  <div
                    className={`flex-1 space-y-3 overflow-y-auto p-3 font-mono text-[11px] ${
                      dark ? 'bg-black text-zinc-200' : 'bg-white text-stone-800'
                    }`}
                  >
                    {termLogs.length === 0 && (
                      <div className="text-zinc-500">
                        PowerShell in {settings?.workspaceDir}
                      </div>
                    )}
                    {termLogs.map((item, idx) => (
                      <div key={idx} className="space-y-1">
                        <div className="flex items-center justify-between font-semibold">
                          <span className="text-[#FF5A1F]">&gt; {item.cmd}</span>
                          <span className={item.code === 0 ? 'text-emerald-500' : 'text-rose-500'}>
                            [{item.code}]
                          </span>
                        </div>
                        {item.output && (
                          <pre className="whitespace-pre-wrap break-words text-zinc-400">
                            {item.output}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                  <div
                    className={`flex items-center gap-2 border-t p-2 ${
                      dark ? 'border-[#18181B] bg-[#050506]' : 'border-[#EDE4DC] bg-[#FAF8F6]'
                    }`}
                  >
                    <input
                      type="text"
                      value={termCmd}
                      onChange={(e) => setTermCmd(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleRunTerminal()
                      }}
                      placeholder="Run command..."
                      className={`flex-1 rounded-md border px-2.5 py-1.5 font-mono text-xs focus:outline-none ${
                        dark
                          ? 'border-[#1E1E22] bg-black text-zinc-100 focus:border-[#FF5A1F]'
                          : 'border-[#E6DDD4] bg-white text-stone-900 focus:border-orange-300'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => void handleRunTerminal()}
                      disabled={termRunning || !termCmd.trim()}
                      className="rounded-md bg-[#FF5A1F] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#E54B12] disabled:opacity-40"
                    >
                      {termRunning ? '...' : 'Run'}
                    </button>
                  </div>
                </div>
              )}

              {rightTab === 'bridge' && (
                <BridgePanel
                  dark={dark}
                  status={bridgeStatus}
                  onStatusChange={setBridgeStatus}
                />
              )}

              {rightTab === 'plugins' && (
                <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
                  <div>
                    <div className="mb-1.5 font-semibold text-zinc-500 uppercase">
                      Cordis Runtime
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(status?.pluginsLoaded ?? []).map((p) => (
                        <span
                          key={p}
                          className={`rounded-md border px-2 py-1 font-mono text-[11px] ${
                            dark
                              ? 'border-[#1E1E22] bg-[#0A0A0C] text-[#FF8C5A]'
                              : 'border-orange-200/70 bg-white text-stone-700'
                          }`}
                        >
                          {p}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 font-semibold text-zinc-500 uppercase">Session ID</div>
                    <div className="font-mono text-[11px] text-zinc-500">
                      {status?.activeSessionId ?? 'none'}
                    </div>
                  </div>
                </div>
              )}
            </aside>
          </>
        )}
      </div>

      {/* Settings Modal */}
      {settingsOpen && draftSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs">
          <div
            className={`w-full max-w-md rounded-2xl border p-5 shadow-2xl ${
              dark ? 'border-[#1E1E22] bg-[#08080A] text-zinc-100' : 'border-[#EDE4DC] bg-white text-stone-900'
            }`}
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <img src={shailaIcon} alt="Shaila" className="h-5 w-5 rounded-md" />
                <h2 className="text-sm font-semibold">Provider & Models</h2>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="text-zinc-400 hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void switchDraftProvider('gemini')}
                className={`rounded-lg border px-3 py-2 text-xs font-medium transition ${
                  draftSettings.provider === 'gemini'
                    ? 'border-[#FF5A1F] bg-[#FF5A1F] text-white'
                    : dark
                      ? 'border-[#1E1E22] bg-black text-zinc-400'
                      : 'border-[#EDE4DC] bg-[#FAF8F6] text-stone-600'
                }`}
              >
                Google Gemini
              </button>
              <button
                type="button"
                onClick={() => void switchDraftProvider('openai-compatible')}
                className={`rounded-lg border px-3 py-2 text-xs font-medium transition ${
                  draftSettings.provider === 'openai-compatible'
                    ? 'border-[#FF5A1F] bg-[#FF5A1F] text-white'
                    : dark
                      ? 'border-[#1E1E22] bg-black text-zinc-400'
                      : 'border-[#EDE4DC] bg-[#FAF8F6] text-stone-600'
                }`}
              >
                OpenAI-Compatible
              </button>
            </div>

            {draftSettings.provider === 'gemini' ? (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="mb-1 block text-zinc-500">Gemini API Key</label>
                  <input
                    type="password"
                    value={draftSettings.geminiApiKey}
                    onChange={(e) =>
                      setDraftSettings({ ...draftSettings, geminiApiKey: e.target.value })
                    }
                    placeholder="AIza..."
                    className={`w-full rounded-lg border px-3 py-2 font-mono text-xs focus:outline-none ${
                      dark
                        ? 'border-[#1E1E22] bg-black focus:border-[#FF5A1F]'
                        : 'border-[#E6DDD4] bg-[#FAF8F6] focus:border-orange-300'
                    }`}
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap gap-1.5">
                  {OPENAI_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() =>
                        setDraftSettings((prev) =>
                          prev ? { ...prev, baseUrl: p.baseUrl, model: p.model } : prev,
                        )
                      }
                      className={`rounded-md border px-2.5 py-1 text-[11px] ${
                        dark
                          ? 'border-[#1E1E22] bg-black text-zinc-300 hover:border-[#FF5A1F]/50'
                          : 'border-[#EDE4DC] bg-[#FAF8F6] text-stone-700 hover:bg-orange-50'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="mb-1 block text-zinc-500">Base URL</label>
                  <input
                    type="text"
                    value={draftSettings.baseUrl}
                    onChange={(e) =>
                      setDraftSettings({ ...draftSettings, baseUrl: e.target.value })
                    }
                    className={`w-full rounded-lg border px-3 py-2 font-mono text-xs focus:outline-none ${
                      dark
                        ? 'border-[#1E1E22] bg-black focus:border-[#FF5A1F]'
                        : 'border-[#E6DDD4] bg-[#FAF8F6] focus:border-orange-300'
                    }`}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-zinc-500">API Key</label>
                  <input
                    type="password"
                    value={draftSettings.apiKey}
                    onChange={(e) =>
                      setDraftSettings({ ...draftSettings, apiKey: e.target.value })
                    }
                    placeholder="sk-..."
                    className={`w-full rounded-lg border px-3 py-2 font-mono text-xs focus:outline-none ${
                      dark
                        ? 'border-[#1E1E22] bg-black focus:border-[#FF5A1F]'
                        : 'border-[#E6DDD4] bg-[#FAF8F6] focus:border-orange-300'
                    }`}
                  />
                </div>
              </div>
            )}

            <div className="mt-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <label className="text-zinc-500">Model ID</label>
                <button
                  type="button"
                  onClick={() => void refreshModels(draftSettings.provider)}
                  className="flex items-center gap-1 text-[11px] font-medium text-[#FF5A1F] hover:text-[#E54B12]"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingModels ? 'animate-spin' : ''}`} />
                  Fetch models
                </button>
              </div>
              <input
                type="text"
                value={draftSettings.model}
                onChange={(e) => setDraftSettings({ ...draftSettings, model: e.target.value })}
                className={`w-full rounded-lg border px-3 py-2 font-mono text-xs focus:outline-none ${
                  dark
                    ? 'border-[#1E1E22] bg-black focus:border-[#FF5A1F]'
                    : 'border-[#E6DDD4] bg-[#FAF8F6] focus:border-orange-300'
                }`}
              />
              {models.length > 0 && (
                <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto pt-1">
                  {models.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setDraftSettings({ ...draftSettings, model: m.id })}
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                        draftSettings.model === m.id
                          ? 'border-[#FF5A1F] bg-[#FF5A1F] text-white'
                          : dark
                            ? 'border-[#1E1E22] bg-black text-zinc-400'
                            : 'border-[#EDE4DC] bg-[#FAF8F6] text-stone-600 hover:bg-orange-50'
                      }`}
                    >
                      {m.id}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className={`rounded-lg border px-3 py-1.5 text-xs ${
                  dark ? 'border-[#1E1E22] text-zinc-300 hover:bg-zinc-900' : 'border-[#EDE4DC] text-stone-600 hover:bg-[#FAF8F6]'
                }`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSaveSettings()}
                className="rounded-lg bg-[#FF5A1F] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#E54B12]"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
