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

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta'

const FALLBACK_GEMINI_MODELS: LlmModelInfo[] = [
  { provider: 'gemini', id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
  { provider: 'gemini', id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
  { provider: 'gemini', id: 'gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash-Lite' },
]

interface GeminiPart {
  text?: string
  thought?: boolean
  thoughtSignature?: string
  functionCall?: {
    name: string
    args: Record<string, unknown>
  }
  functionResponse?: {
    name: string
    response: Record<string, unknown>
  }
}

interface GeminiContent {
  role: 'user' | 'model'
  parts: GeminiPart[]
}

function blocksToText(blocks: readonly { type: string; text?: string }[]): string {
  return blocks
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text!)
    .join('\n')
}

function sanitizeSchemaForGemini(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map(sanitizeSchemaForGemini)
  }
  if (!node || typeof node !== 'object') {
    return node
  }
  const src = node as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(src)) {
    if (k === '$schema' || k === 'additionalProperties') continue
    out[k] = sanitizeSchemaForGemini(v)
  }
  return out
}

export class GeminiAdapter extends LlmAdapter {
  private readonly toolCallNames = new Map<string, string>()
  private readonly thoughtSignatures = new Map<string, string>()

  constructor(private readonly getSettings: () => AppSettings) {
    super()
  }

  override async listModels(): Promise<readonly LlmModelInfo[]> {
    const key = this.getSettings().geminiApiKey.trim()
    if (!key) return FALLBACK_GEMINI_MODELS
    try {
      const res = await fetch(
        `${GEMINI_API_BASE}/models?pageSize=100&key=${encodeURIComponent(key)}`,
      )
      if (!res.ok) return FALLBACK_GEMINI_MODELS
      const json = (await res.json()) as {
        models?: Array<{
          name?: string
          displayName?: string
          supportedGenerationMethods?: string[]
        }>
      }
      const models = (json.models ?? [])
        .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m) => {
          const id = (m.name ?? '').replace(/^models\//, '')
          return {
            provider: 'gemini',
            id,
            name: m.displayName || id,
          }
        })
        .filter((m) => m.id.startsWith('gemini-'))
      return models.length > 0 ? models : FALLBACK_GEMINI_MODELS
    } catch {
      return FALLBACK_GEMINI_MODELS
    }
  }

  override async resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return {
      provider,
      id: model,
      name: model,
    }
  }

  private serializeConversation(
    messages: readonly RequestMessage[],
    topSystem?: string,
  ): { systemInstruction?: { parts: Array<{ text: string }> }; contents: GeminiContent[] } {
    const systemTexts: string[] = []
    if (topSystem && topSystem.trim()) systemTexts.push(topSystem.trim())

    const contents: GeminiContent[] = []
    const pushContent = (role: 'user' | 'model', parts: GeminiPart[]) => {
      if (parts.length === 0) return
      const prev = contents[contents.length - 1]
      if (prev && prev.role === role) {
        prev.parts.push(...parts)
      } else {
        contents.push({ role, parts })
      }
    }

    for (const msg of messages) {
      if (msg.role === 'system' || msg.role === 'developer') {
        const t = blocksToText(msg.content)
        if (t.trim()) systemTexts.push(t.trim())
        continue
      }
      if (msg.role === 'user') {
        const t = blocksToText(msg.content)
        if (t) pushContent('user', [{ text: t }])
        continue
      }
      if (msg.role === 'assistant') {
        const parts: GeminiPart[] = []
        for (const block of msg.content) {
          if (block.type === 'text' && block.text) {
            parts.push({ text: block.text })
          } else if (block.type === 'tool-call') {
            this.toolCallNames.set(block.id, block.name)
            let parsedArgs: Record<string, unknown> = {}
            try {
              const obj = JSON.parse(block.arguments || '{}') as unknown
              if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
                parsedArgs = obj as Record<string, unknown>
              }
            } catch {
              parsedArgs = {}
            }
            const sig = this.thoughtSignatures.get(block.id)
            parts.push({
              functionCall: {
                name: block.name,
                args: parsedArgs,
              },
              ...(sig ? { thoughtSignature: sig } : {}),
            })
          }
        }
        pushContent('model', parts)
        continue
      }
      if (msg.role === 'tool') {
        const fnName = this.toolCallNames.get(msg.toolCallId) ?? 'tool_result'
        const outputText = blocksToText(msg.content)
        pushContent('user', [
          {
            functionResponse: {
              name: fnName,
              response: msg.isError ? { error: outputText } : { result: outputText },
            },
          },
        ])
      }
    }

    return {
      ...(systemTexts.length > 0
        ? { systemInstruction: { parts: [{ text: systemTexts.join('\n\n') }] } }
        : {}),
      contents,
    }
  }

  override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const settings = this.getSettings()
    const key = settings.geminiApiKey.trim()
    if (!key) {
      throw new LlmError(
        'Gemini API key is not configured. Open Settings to enter your Gemini API key.',
        'AUTH',
      )
    }

    const modelId = (options.model || settings.model || 'gemini-2.5-flash').replace(/^models\//, '')
    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`

    const { systemInstruction, contents } = this.serializeConversation(
      options.messages,
      options.system,
    )

    const generationConfig: Record<string, unknown> = {}
    if (options.maxTokens !== undefined) generationConfig.maxOutputTokens = options.maxTokens
    if (options.temperature !== undefined) generationConfig.temperature = options.temperature
    if (options.stop && options.stop.length > 0) generationConfig.stopSequences = options.stop

    const body: Record<string, unknown> = {
      contents,
      ...(systemInstruction ? { systemInstruction } : {}),
      ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
    }

    if (options.tools && options.tools.length > 0) {
      body.tools = [
        {
          functionDeclarations: options.tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: sanitizeSchemaForGemini(t.parameters),
          })),
        },
      ]
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: options.signal,
    })

    if (!res.ok || !res.body) {
      const rawText = await res.text().catch(() => res.statusText)
      let cleanMessage = rawText.slice(0, 400)
      try {
        const errJson = JSON.parse(rawText) as { error?: { message?: string } }
        if (errJson?.error?.message) {
          cleanMessage = errJson.error.message.split('\n')[0] ?? errJson.error.message
        }
      } catch {
        // Keep raw fallback.
      }
      throw new LlmError(
        `Gemini (${res.status}): ${cleanMessage}`,
        res.status === 401 || res.status === 403
          ? 'AUTH'
          : res.status === 429
            ? 'RATE_LIMIT'
            : 'SERVER',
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
    let sawToolCalls = false
    let finishReason: 'stop' | 'tool-calls' | 'max-tokens' = 'stop'
    let usage: {
      inputTokens: number
      outputTokens: number
      totalTokens?: number
      cacheReadTokens?: number
    } | null = null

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
        if (!payload || payload === '[DONE]') continue

        let parsed: {
          candidates?: Array<{
            content?: { parts?: GeminiPart[] }
            finishReason?: string
          }>
          usageMetadata?: {
            promptTokenCount?: number
            candidatesTokenCount?: number
            totalTokenCount?: number
            cachedContentTokenCount?: number
          }
        }
        try {
          parsed = JSON.parse(payload)
        } catch {
          continue
        }

        if (parsed.usageMetadata) {
          const cached = parsed.usageMetadata.cachedContentTokenCount ?? 0
          const prompt = parsed.usageMetadata.promptTokenCount ?? 0
          usage = {
            inputTokens: Math.max(0, prompt - cached),
            outputTokens: parsed.usageMetadata.candidatesTokenCount ?? 0,
            ...(parsed.usageMetadata.totalTokenCount !== undefined
              ? { totalTokens: parsed.usageMetadata.totalTokenCount }
              : {}),
            ...(cached > 0 ? { cacheReadTokens: cached } : {}),
          }
        }

        const candidate = parsed.candidates?.[0]
        if (!candidate) continue

        if (candidate.finishReason === 'MAX_TOKENS') {
          finishReason = 'max-tokens'
        }

        for (const part of candidate.content?.parts ?? []) {
          if (part.thought && typeof part.text === 'string' && part.text.length > 0) {
            if (reasoningBlockIndex === null) {
              reasoningBlockIndex = nextIndex++
              yield { type: 'block-start', index: reasoningBlockIndex, blockType: 'reasoning' }
            }
            reasoningBuffer += part.text
            yield { type: 'reasoning-delta', index: reasoningBlockIndex, text: part.text }
            continue
          }

          if (typeof part.text === 'string' && part.text.length > 0) {
            yield* closeReasoning()
            if (textBlockIndex === null) {
              textBlockIndex = nextIndex++
              yield { type: 'block-start', index: textBlockIndex, blockType: 'text' }
            }
            textBuffer += part.text
            yield { type: 'text-delta', index: textBlockIndex, text: part.text }
            continue
          }

          if (part.functionCall) {
            yield* closeReasoning()
            yield* closeText()
            sawToolCalls = true
            const rawId = `gemini_call_${nextIndex}_${Date.now()}`
            const callId = brandString<ToolCallId>(rawId)
            const fnName = part.functionCall.name
            const argsJson = JSON.stringify(part.functionCall.args ?? {})
            this.toolCallNames.set(rawId, fnName)
            if (part.thoughtSignature) {
              this.thoughtSignatures.set(rawId, part.thoughtSignature)
            }
            const idx = nextIndex++
            yield { type: 'block-start', index: idx, blockType: 'tool-call' }
            yield {
              type: 'tool-call-delta',
              index: idx,
              id: callId,
              name: fnName,
              argumentsDelta: argsJson,
            }
            yield {
              type: 'block-end',
              index: idx,
              block: { type: 'tool-call', id: callId, name: fnName, arguments: argsJson },
            }
          }
        }
      }
    }

    yield* closeReasoning()
    yield* closeText()
    if (sawToolCalls) finishReason = 'tool-calls'
    if (usage) yield { type: 'usage', usage }
    yield { type: 'finish', reason: { kind: finishReason } }
  }
}
