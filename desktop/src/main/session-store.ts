import { existsSync, mkdirSync, readdirSync, readFileSync, appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import type { ChatMessageView, SessionSummary, ToolActivityItem } from '../shared/types.ts'

interface PersistedMeta {
  id: string
  title: string
  updatedAt: number
  cwd: string
  events: SessionEvent[]
}

export class DesktopSessionDiskStore {
  private readonly dir: string

  constructor(userDataDir: string) {
    this.dir = join(userDataDir, 'sessions')
    mkdirSync(this.dir, { recursive: true })
  }

  private filePath(id: string): string {
    const safe = id.replace(/[^a-zA-Z0-9._-]/g, '_')
    return join(this.dir, `${safe}.jsonl`)
  }

  initSession(id: string, cwd: string): void {
    const file = this.filePath(id)
    if (!existsSync(file)) {
      const header = JSON.stringify({ _meta: true, id, cwd, createdAt: Date.now() })
      writeFileSync(file, `${header}\n`, 'utf8')
    }
  }

  appendEvent(id: string, event: SessionEvent): void {
    const file = this.filePath(id)
    if (!existsSync(file)) this.initSession(id, process.cwd())
    appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
  }

  loadSession(id: string): PersistedMeta | null {
    const file = this.filePath(id)
    if (!existsSync(file)) return null
    const lines = readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0)
    let cwd = process.cwd()
    let updatedAt = 0
    const events: SessionEvent[] = []
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line) as Record<string, unknown>
        if (parsed._meta === true) {
          if (typeof parsed.cwd === 'string') cwd = parsed.cwd
          if (typeof parsed.createdAt === 'number') updatedAt = parsed.createdAt
          continue
        }
        const ev = parsed as unknown as SessionEvent
        events.push(ev)
        if (typeof ev.time === 'number' && ev.time > updatedAt) {
          updatedAt = ev.time
        }
      } catch {
        // Ignore malformed trailing lines.
      }
    }
    return {
      id,
      title: extractTitle(events),
      updatedAt: updatedAt || Date.now(),
      cwd,
      events,
    }
  }

  listSessions(): SessionSummary[] {
    if (!existsSync(this.dir)) return []
    const files = readdirSync(this.dir).filter((f) => f.endsWith('.jsonl'))
    const items: SessionSummary[] = []
    for (const f of files) {
      const id = f.slice(0, -'.jsonl'.length)
      const loaded = this.loadSession(id)
      if (!loaded) continue
      const messageCount = loaded.events.filter(
        (e) => e.type === 'user/message' || e.type === 'assistant/message',
      ).length
      items.push({
        id: loaded.id,
        title: loaded.title,
        updatedAt: loaded.updatedAt,
        messageCount,
        cwd: loaded.cwd,
      })
    }
    items.sort((a, b) => b.updatedAt - a.updatedAt)
    return items
  }
}

function extractTitle(events: readonly SessionEvent[]): string {
  for (const ev of events) {
    if (ev.type === 'user/message') {
      const text = ev.data.content
        .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
        .map((b) => b.text)
        .join(' ')
        .trim()
      if (text) return text.length > 48 ? `${text.slice(0, 48)}...` : text
    }
  }
  return 'New Session'
}

export function eventsToChatMessages(events: readonly SessionEvent[]): ChatMessageView[] {
  const messages: ChatMessageView[] = []
  const toolIndexByCallId = new Map<string, { msgIndex: number; toolIndex: number }>()

  for (const ev of events) {
    if (ev.type === 'user/message') {
      const text = ev.data.content
        .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
        .map((b) => b.text)
        .join('\n')
      messages.push({
        id: ev.data.id,
        role: 'user',
        text,
        timestamp: ev.time,
      })
      continue
    }

    if (ev.type === 'assistant/message') {
      const textParts: string[] = []
      const reasoningParts: string[] = []
      const tools: ToolActivityItem[] = []

      for (const block of ev.data.message.content) {
        if (block.type === 'text') textParts.push(block.text)
        else if (block.type === 'reasoning') reasoningParts.push(block.text)
        else if (block.type === 'tool-call') {
          tools.push({
            id: block.id,
            callId: block.id,
            name: block.name,
            args: block.arguments,
            status: 'running',
          })
        }
      }

      const msgIndex = messages.length
      tools.forEach((t, idx) => {
        toolIndexByCallId.set(t.callId, { msgIndex, toolIndex: idx })
      })

      messages.push({
        id: ev.data.message.id,
        role: 'assistant',
        text: textParts.join('\n'),
        ...(reasoningParts.length > 0 ? { reasoning: reasoningParts.join('\n') } : {}),
        ...(tools.length > 0 ? { tools } : {}),
        timestamp: ev.time,
      })
      continue
    }

    if (ev.type === 'tool/result') {
      const ref = toolIndexByCallId.get(ev.data.message.toolCallId)
      if (ref) {
        const msg = messages[ref.msgIndex]
        const tool = msg?.tools?.[ref.toolIndex]
        if (tool) {
          tool.status = ev.data.message.isError ? 'error' : 'done'
          tool.result = ev.data.message.content
            .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
            .map((b) => b.text)
            .join('\n')
        }
      }
    }
  }

  return messages
}

export type { SessionId }
