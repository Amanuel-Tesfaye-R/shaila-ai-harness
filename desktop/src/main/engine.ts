import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import AgentRegistry, { type Agent, type AgentHandle } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import LlmRuntime, { createUserMessage, errorChain } from '@deepseek-ai/dsh-llm'
import SessionStore, { type SessionId } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type {
  AppSettings,
  ChatMessageView,
  EnginePushEvent,
  EngineStatus,
  ModelOption,
  ProviderKind,
  SessionSummary,
} from '../shared/types.ts'
import { GeminiAdapter } from './gemini-adapter.ts'
import { OpenAICompatibleAdapter } from './openai-adapter.ts'
import { DesktopSessionDiskStore, eventsToChatMessages } from './session-store.ts'
import { registerWorkspaceTools } from './tools.ts'

export function loadShailaPersona(): string {
  const candidates = [
    join(process.resourcesPath ?? '', 'persona'),
    resolve(process.cwd(), '..', 'Shaila'),
    resolve(import.meta.dirname ?? process.cwd(), '..', '..', '..', 'Shaila'),
  ]
  const shailaDir = candidates.find((d) => existsSync(d))
  if (!shailaDir) {
    return 'You are Shaila, a grounded engineering co-pilot and systems ally running inside a native desktop harness.'
  }

  const parts: string[] = []
  for (const file of ['IDENTITY.md', 'SOUL.md', 'USER.md']) {
    const p = join(shailaDir, file)
    if (existsSync(p)) {
      parts.push(readFileSync(p, 'utf8').trim())
    }
  }
  return parts.join('\n\n---\n\n')
}

export class ShailaEngine {
  private ctx: Context | null = null
  private activeHandle: AgentHandle | null = null
  private activeAgent: Agent | null = null
  private activeSessionId: string | null = null
  private activeStreamMsgId: string | null = null
  private running = false
  private toolCount = 0
  private disposeTools: (() => void) | null = null
  private readonly diskStore: DesktopSessionDiskStore

  constructor(
    userDataDir: string,
    private readonly getSettings: () => AppSettings,
    private readonly emit: (event: EnginePushEvent) => void,
  ) {
    this.diskStore = new DesktopSessionDiskStore(userDataDir)
  }

  async boot(): Promise<EngineStatus> {
    if (this.ctx) return this.status()

    const ctx = new Context()
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(SystemPrompt, {
      personaPrefix: loadShailaPersona(),
    })
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(NativeToolRegistry)
    await ctx.plugin(AgentRegistry)
    await ctx.plugin(AgentLoop, { agents: [] })

    ctx.llm.registerAdapter(['gemini'], new GeminiAdapter(this.getSettings))
    ctx.llm.registerAdapter(['openai-compatible'], new OpenAICompatibleAdapter(this.getSettings))
    this.disposeTools = registerWorkspaceTools(
      ctx.tools,
      () => this.getSettings().workspaceDir,
    )
    this.toolCount = 4

    ctx.on('session/event', (session, event) => {
      if (this.activeSessionId === session.id) {
        this.diskStore.appendEvent(session.id, event)
      }
    })

    ctx.on('agent/status', ({ agent, status }) => {
      if (this.activeAgent !== agent) return
      const nextRunning = status === 'running'
      this.running = nextRunning
      this.emit({ type: 'status', status: this.status() })
      if (!nextRunning && this.activeStreamMsgId) {
        const finishedId = this.activeStreamMsgId
        this.activeStreamMsgId = null
        this.emit({
          type: 'turn-done',
          sessionId: agent.id,
          messageId: finishedId,
        })
      }
    })

    ctx.on('agent/assistant-stream', ({ agent, frame }) => {
      if (this.activeAgent !== agent) return
      if (frame.type === 'start') {
        const msgId = randomUUID()
        this.activeStreamMsgId = msgId
        this.emit({ type: 'stream-start', sessionId: agent.id, messageId: msgId })
        return
      }
      if (frame.type === 'chunk') {
        const msgId = this.activeStreamMsgId ?? randomUUID()
        this.activeStreamMsgId = msgId
        if (frame.chunk.type === 'text-delta') {
          this.emit({
            type: 'text-delta',
            sessionId: agent.id,
            messageId: msgId,
            text: frame.chunk.text,
          })
        } else if (frame.chunk.type === 'reasoning-delta') {
          this.emit({
            type: 'reasoning-delta',
            sessionId: agent.id,
            messageId: msgId,
            text: frame.chunk.text,
          })
        }
        return
      }
      if (frame.type === 'end') {
        if (frame.outcome.kind === 'abandoned') {
          const msgId = this.activeStreamMsgId ?? randomUUID()
          this.activeStreamMsgId = null
          this.emit({
            type: 'turn-done',
            sessionId: agent.id,
            messageId: msgId,
            error: 'Turn interrupted.',
          })
        }
      }
    })

    ctx.on('tools/pre-execute', async (exec, next) => {
      this.emit({
        type: 'tool-start',
        sessionId: exec.agent?.id ?? this.activeSessionId ?? 'unknown',
        callId: exec.callId,
        name: exec.name,
        args: JSON.stringify(exec.arguments),
      })
      return next()
    })

    ctx.on('tools/result', (exec, result) => {
      const text = result.content
        .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
        .map((b) => b.text)
        .join('\n')
      this.emit({
        type: 'tool-end',
        sessionId: exec.agent?.id ?? this.activeSessionId ?? 'unknown',
        callId: exec.callId,
        name: exec.name,
        isError: result.isError,
        result: text,
      })
    })

    ctx.on('agent/error', ({ agent, error }) => {
      if (this.activeAgent !== agent) return
      const msgId = this.activeStreamMsgId ?? randomUUID()
      this.activeStreamMsgId = null
      this.emit({
        type: 'turn-done',
        sessionId: agent.id,
        messageId: msgId,
        error: errorChain(error),
      })
    })

    this.ctx = ctx
    return this.status()
  }

  status(): EngineStatus {
    const settings = this.getSettings()
    return {
      ready: this.ctx !== null,
      pluginsLoaded: [
        'cordis',
        'dsh-llm',
        'dsh-session',
        'dsh-session-projection',
        'dsh-system-prompt',
        'dsh-tools',
        'dsh-tool-registry-native',
        'dsh-agent',
        'dsh-agent-loop',
      ],
      toolCount: this.toolCount,
      activeSessionId: this.activeSessionId,
      running: this.running,
      workspaceDir: settings.workspaceDir,
      provider: settings.provider,
      model: settings.model,
    }
  }

  async listModels(provider?: ProviderKind): Promise<ModelOption[]> {
    const ctx = await this.ensureBooted()
    const target = provider ?? this.getSettings().provider
    const list = await ctx.llm.listModels(target)
    return list.map((m) => ({
      id: m.id,
      name: m.name ?? m.id,
      provider: target,
    }))
  }

  listSessions(): SessionSummary[] {
    return this.diskStore.listSessions()
  }

  async createNewSession(): Promise<{ sessionId: string; messages: ChatMessageView[] }> {
    const ctx = await this.ensureBooted()
    await this.disposeActiveAgent()

    const rawId = `shaila-${Date.now()}-${randomUUID().slice(0, 8)}`
    const sessionId = brandString<SessionId>(rawId)
    const settings = this.getSettings()
    this.diskStore.initSession(rawId, settings.workspaceDir)

    this.activeSessionId = rawId
    this.activeHandle = await ctx.agents.create({
      sessionId,
      agentOptions: {
        provider: settings.provider,
        model: settings.model,
      },
      meta: { cwd: settings.workspaceDir },
    })
    this.activeAgent = this.activeHandle.agent
    this.emit({ type: 'status', status: this.status() })
    return { sessionId: rawId, messages: [] }
  }

  async loadSession(rawId: string): Promise<{ sessionId: string; messages: ChatMessageView[] }> {
    const ctx = await this.ensureBooted()
    const saved = this.diskStore.loadSession(rawId)
    if (!saved) {
      return this.createNewSession()
    }

    await this.disposeActiveAgent()

    const sessionId = brandString<SessionId>(rawId)
    const settings = this.getSettings()
    this.activeSessionId = rawId
    this.activeHandle = await ctx.agents.create({
      sessionId,
      agentOptions: {
        provider: settings.provider,
        model: settings.model,
      },
      meta: { cwd: saved.cwd },
      ...(saved.events.length > 0 ? { seed: saved.events } : {}),
    })
    this.activeAgent = this.activeHandle.agent

    this.emit({ type: 'status', status: this.status() })
    return {
      sessionId: rawId,
      messages: eventsToChatMessages(saved.events),
    }
  }

  async sendMessage(text: string): Promise<void> {
    const trimmed = text.trim()
    if (!trimmed) return
    if (!this.activeAgent) {
      await this.createNewSession()
    }
    const agent = this.activeAgent!
    const settings = this.getSettings()
    agent.model.select({
      provider: settings.provider,
      model: settings.model,
    })
    agent.followup(
      createUserMessage({
        content: [{ type: 'text', text: trimmed }],
        source: { kind: 'user' },
      }),
    )
  }

  cancelActive(): void {
    if (!this.activeAgent) return
    this.activeAgent.cancel({ kind: 'user' })
  }

  private async ensureBooted(): Promise<Context> {
    if (!this.ctx) await this.boot()
    return this.ctx!
  }

  private async disposeActiveAgent(): Promise<void> {
    const prev = this.activeHandle
    this.activeHandle = null
    this.activeAgent = null
    this.activeSessionId = null
    this.activeStreamMsgId = null
    this.running = false
    if (prev) {
      await prev.dispose().catch(() => undefined)
    }
  }

  async shutdown(): Promise<void> {
    await this.disposeActiveAgent()
    this.disposeTools?.()
    this.disposeTools = null
    if (this.ctx) {
      await this.ctx.fiber.dispose().catch(() => undefined)
      this.ctx = null
    }
  }
}
