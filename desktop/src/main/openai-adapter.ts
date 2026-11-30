import { brandString } from '@deepseek-ai/dsh-brand'
import {
  LlmAdapter,
  LlmError,
  type GenerateOptions,
  type LlmModelInfo,
  type LlmResolvedModelInfo,
  type RequestMessage,
  type StreamChunk,
  type ToolCallId,
} from '@deepseek-ai/dsh-llm'
import type { AppSettings } from '../shared/types.ts'

interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_call_id?: string
  tool_calls?: Array<{
    id: string
    type: 'function'
    function: { name: string; arguments: string }
  }>
}

function blocksToText(blocks: readonly { type: string; text?: string }[]): string {
  return blocks
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text!)
    .join('\n')
}

function serializeMessages(messages: readonly RequestMessage[], topSystem?: string): OpenAIMessage[] {
  const out: OpenAIMessage[] = []
  if (topSystem && topSystem.trim()) {
    out.push({ role: 'system', content: topSystem })
  }
  for (const msg of messages) {
    if (msg.role === 'system') {
      const text = blocksToText(msg.content)
      if (text) out.push({ role: 'system', content: text })
      continue
    }
    if (msg.role === 'developer') {
      const text = blocksToText(msg.content)
      if (text) out.push({ role: 'system', content: text })
      continue
    }
    if (msg.role === 'user') {
      out.push({ role: 'user', content: blocksToText(msg.content) })
      continue
    }
    if (msg.role === 'tool') {
      out.push({
        role: 'tool',
        tool_call_id: msg.toolCallId,
        content: blocksToText(msg.content),
      })
      continue
    }
    if (msg.role === 'assistant') {
      const text = blocksToText(msg.content)
      const toolCalls = msg.content
        .filter((b): b is Extract<typeof b, { type: 'tool-call' }> => b.type === 'tool-call')
        .map((tc) => ({
          id: tc.id,
          type: 'function' as const,
          function: { name: tc.name, arguments: tc.arguments },
        }))
      out.push({
        role: 'assistant',
        content: text || null,
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      })
    }
  }
  return out
}

export class OpenAICompatibleAdapter extends LlmAdapter {
  constructor(private readonly getSettings: () => AppSettings) {
    super()
  }

  override async listModels(provider = 'openai-compatible'): Promise<readonly LlmModelInfo[]> {
    const settings = this.getSettings()
    const baseUrl = settings.baseUrl.replace(/\/+$/, '')
    const fallback: LlmModelInfo[] = [
      { provider, id: 'deepseek-chat', name: 'DeepSeek Chat' },
      { provider, id: 'deepseek-reasoner', name: 'DeepSeek Reasoner' },
    ]
    if (!settings.apiKey && !baseUrl.includes('localhost') && !baseUrl.includes('127.0.0.1')) {
      return fallback
    }
    try {
      const headers: Record<string, string> = {}
      if (settings.apiKey) headers.authorization = `Bearer ${settings.apiKey}`
      const res = await fetch(`${baseUrl}/models`, { headers })
      if (!res.ok) return fallback
      const json = (await res.json()) as { data?: Array<{ id?: string }> }
      const models = (json.data ?? [])
        .filter((m): m is { id: string } => typeof m.id === 'string' && m.id.length > 0)
        .map((m) => ({ provider, id: m.id, name: m.id }))
      return models.length > 0 ? models : fallback
    } catch {
      return fallback
    }
  }

  override async resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return {
      provider,
      id: model,
      name: model,
    }
  }

  override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const settings = this.getSettings()
    const baseUrl = settings.baseUrl.replace(/\/+$/, '')
    const endpoint = baseUrl.endsWith('/chat/completions')
      ? baseUrl
      : `${baseUrl}/chat/completions`

    if (!settings.apiKey && !baseUrl.includes('localhost') && !baseUrl.includes('127.0.0.1')) {
      throw new LlmError('API key is not configured. Open Settings to enter your API key.', 'AUTH')
    }

    const body: Record<string, unknown> = {
      model: options.model || settings.model,
      messages: serializeMessages(options.messages, options.system),
      stream: true,
      stream_options: { include_usage: true },
    }
    if (options.tools && options.tools.length > 0) {
      body.tools = options.tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }))
    }
    if (options.maxTokens !== undefined) body.max_tokens = options.maxTokens
    if (options.temperature !== undefined) body.temperature = options.temperature
    if (options.stop && options.stop.length > 0) body.stop = options.stop

    const headers: Record<string, string> = {
      'content-type': 'application/json',
    }
    if (settings.apiKey) {
      headers.authorization = `Bearer ${settings.apiKey}`
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: options.signal,
    })

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => res.statusText)
      throw new LlmError(
        `Provider HTTP ${res.status}: ${errText.slice(0, 400)}`,
        res.status === 401 ? 'AUTH' : res.status === 429 ? 'RATE_LIMIT' : 'SERVER',
        { status: res.status },
      )
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    let nextIndex = 0
    let textBlockIndex: number | null = null
    let textBuffer = ''
    let reasoningBlockIndex: number | null = null
    let reasoningBuffer = ''

    const toolBlocks = new Map<
      number,
      { blockIndex: number; id: string; name: string; args: string }
    >()

    let finishReason: 'stop' | 'tool-calls' | 'max-tokens' = 'stop'
    let usage: { inputTokens: number; outputTokens: number; totalTokens?: number } | null = null

    const closeText = function* (): Iterable<StreamChunk> {
      if (textBlockIndex !== null) {
        yield { type: 'block-end', index: textBlockIndex, block: { type: 'text', text: textBuffer } }
        textBlockIndex = null
        textBuffer = ''
      }
    }

    const closeReasoning = function* (): Iterable<StreamChunk> {
      if (reasoningBlockIndex !== null) {
        yield {
          type: 'block-end',
          index: reasoningBlockIndex,
          block: { type: 'reasoning', text: reasoningBuffer },
        }
        reasoningBlockIndex = null
        reasoningBuffer = ''
      }
    }

    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      let newlineIdx: number
      while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
        const rawLine = buffer.slice(0, newlineIdx).trim()
        buffer = buffer.slice(newlineIdx + 1)
        if (!rawLine || !rawLine.startsWith('data:')) continue
        const payload = rawLine.slice(5).trim()
        if (payload === '[DONE]') continue

        let parsed: {
          choices?: Array<{
            delta?: {
              content?: string | null
              reasoning_content?: string | null
              tool_calls?: Array<{
                index: number
                id?: string
                function?: { name?: string; arguments?: string }
              }>
            }
            finish_reason?: string | null
          }>
          usage?: {
            prompt_tokens?: number
            completion_tokens?: number
            total_tokens?: number
          }
        }
        try {
          parsed = JSON.parse(payload)
        } catch {
          continue
        }

        if (parsed.usage) {
          usage = {
            inputTokens: parsed.usage.prompt_tokens ?? 0,
            outputTokens: parsed.usage.completion_tokens ?? 0,
            ...(parsed.usage.total_tokens !== undefined
              ? { totalTokens: parsed.usage.total_tokens }
              : {}),
          }
        }

        const choice = parsed.choices?.[0]
        if (!choice) continue

        if (choice.finish_reason === 'tool_calls') finishReason = 'tool-calls'
        else if (choice.finish_reason === 'length') finishReason = 'max-tokens'
        else if (choice.finish_reason === 'stop') finishReason = 'stop'

        const delta = choice.delta
        if (!delta) continue

        if (delta.reasoning_content) {
          if (reasoningBlockIndex === null) {
            reasoningBlockIndex = nextIndex++
            yield { type: 'block-start', index: reasoningBlockIndex, blockType: 'reasoning' }
          }
          reasoningBuffer += delta.reasoning_content
          yield {
            type: 'reasoning-delta',
            index: reasoningBlockIndex,
            text: delta.reasoning_content,
          }
        }

        if (delta.content) {
          yield* closeReasoning()
          if (textBlockIndex === null) {
            textBlockIndex = nextIndex++
            yield { type: 'block-start', index: textBlockIndex, blockType: 'text' }
          }
          textBuffer += delta.content
          yield { type: 'text-delta', index: textBlockIndex, text: delta.content }
        }

        if (delta.tool_calls) {
          yield* closeReasoning()
          yield* closeText()
          for (const tc of delta.tool_calls) {
            let entry = toolBlocks.get(tc.index)
            if (!entry) {
              const id = tc.id || `call_${tc.index}_${Date.now()}`
              entry = {
                blockIndex: nextIndex++,
                id,
                name: tc.function?.name ?? '',
                args: '',
              }
              toolBlocks.set(tc.index, entry)
              yield { type: 'block-start', index: entry.blockIndex, blockType: 'tool-call' }
            } else if (tc.function?.name && !entry.name) {
              entry.name = tc.function.name
            }
            const argsDelta = tc.function?.arguments ?? ''
            if (argsDelta || tc.function?.name) {
              entry.args += argsDelta
              yield {
                type: 'tool-call-delta',
                index: entry.blockIndex,
                id: brandString<ToolCallId>(entry.id),
                ...(tc.function?.name ? { name: tc.function.name } : {}),
                argumentsDelta: argsDelta,
              }
            }
          }
        }
      }
    }

    yield* closeReasoning()
    yield* closeText()
    for (const entry of toolBlocks.values()) {
      yield {
        type: 'block-end',
        index: entry.blockIndex,
        block: {
          type: 'tool-call',
          id: brandString<ToolCallId>(entry.id),
          name: entry.name,
          arguments: entry.args || '{}',
        },
      }
    }
    if (toolBlocks.size > 0 && finishReason === 'stop') {
      finishReason = 'tool-calls'
    }
    if (usage) {
      yield { type: 'usage', usage }
    }
    yield { type: 'finish', reason: { kind: finishReason } }
  }
}
