import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react'
import { ChevronDown, ChevronUp, Mic, MicOff, PhoneOff } from 'lucide-react'
import type { AppSettings } from '../../shared/types.ts'
import shailaIcon from '../assets/shaila.png'

export const LIVE_MODELS = [
  'gemini-2.5-flash-native-audio-latest',
  'gemini-3.8-live',
] as const

export const LIVE_VOICES = ['Aoede', 'Kore', 'Puck', 'Charon', 'Fenrir'] as const

function downsampleToInt16Base64(input: Float32Array, inRate: number, outRate = 16000): string {
  const ratio = inRate / outRate
  const newLen = Math.max(1, Math.floor(input.length / ratio))
  const pcm = new Int16Array(newLen)
  for (let i = 0; i < newLen; i++) {
    const idx = Math.min(input.length - 1, Math.floor(i * ratio))
    const s = Math.max(-1, Math.min(1, input[idx]!))
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  const bytes = new Uint8Array(pcm.buffer)
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!)
  return btoa(bin)
}

function base64Pcm24kToFloat32(b64: string): Float32Array {
  const bin = atob(b64)
  const buf = new ArrayBuffer(bin.length)
  const view = new Uint8Array(buf)
  for (let i = 0; i < bin.length; i++) view[i] = bin.charCodeAt(i)
  const int16 = new Int16Array(buf)
  const f32 = new Float32Array(int16.length)
  for (let i = 0; i < int16.length; i++) {
    f32[i] = int16[i]! / 32768
  }
  return f32
}

export interface LiveTranscriptLine {
  id: string
  role: 'you' | 'shaila' | 'system'
  text: string
}

export type LiveCallPhase = 'idle' | 'connecting' | 'connected' | 'error'

export interface LiveCallController {
  phase: LiveCallPhase
  muted: boolean
  elapsedSec: number
  errorMsg: string | null
  captions: LiveTranscriptLine[]
  liveModel: string
  liveVoice: string
  inputLevelRef: MutableRefObject<number>
  outputLevelRef: MutableRefObject<number>
  setLiveModel: (m: string) => void
  setLiveVoice: (v: string) => void
  toggleMute: () => void
  startCall: (overrideModel?: string, overrideVoice?: string) => Promise<void>
  endCall: () => void
  dismissError: () => void
  sendTextDuringCall: (text: string) => void
}

export function useGeminiLiveCall(
  settings: AppSettings | null,
  onSaveCallPrefs: (liveModel: string, liveVoice: string) => void,
): LiveCallController {
  const [liveModel, setLiveModelState] = useState(
    settings?.liveModel === 'gemini-3.8-live'
      ? 'gemini-3.8-live'
      : 'gemini-2.5-flash-native-audio-latest',
  )
  const [liveVoice, setLiveVoiceState] = useState(settings?.liveVoice || 'Aoede')
  const [phase, setPhase] = useState<LiveCallPhase>('idle')
  const [muted, setMuted] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [captions, setCaptions] = useState<LiveTranscriptLine[]>([])

  const inputLevelRef = useRef(0)
  const outputLevelRef = useRef(0)
  const wsRef = useRef<WebSocket | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const inCtxRef = useRef<AudioContext | null>(null)
  const outCtxRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const processorRef = useRef<ScriptProcessorNode | null>(null)
  const liveReadyRef = useRef(false)
  const nextPlayTimeRef = useRef(0)
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([])
  const mutedRef = useRef(muted)
  mutedRef.current = muted

  useEffect(() => {
    if (
      settings?.liveModel === 'gemini-2.5-flash-native-audio-latest' ||
      settings?.liveModel === 'gemini-3.8-live'
    ) {
      setLiveModelState(settings.liveModel)
    }
    if (settings?.liveVoice) setLiveVoiceState(settings.liveVoice)
  }, [settings?.liveModel, settings?.liveVoice])

  const appendCaption = useCallback((role: LiveTranscriptLine['role'], chunk: string) => {
    const clean = chunk.trim()
    if (!clean) return
    setCaptions((prev) => {
      const last = prev[prev.length - 1]
      if (last && last.role === role) {
        const copy = [...prev]
        copy[copy.length - 1] = { ...last, text: `${last.text} ${clean}` }
        return copy.slice(-24)
      }
      return [...prev, { id: `${Date.now()}-${Math.random()}`, role, text: clean }].slice(-24)
    })
  }, [])

  const flushPlayback = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop()
      } catch {
        // Ignore already stopped source.
      }
    }
    activeSourcesRef.current = []
    if (outCtxRef.current) {
      nextPlayTimeRef.current = outCtxRef.current.currentTime
    }
    outputLevelRef.current = 0
  }, [])

  const teardownCall = useCallback(() => {
    liveReadyRef.current = false
    flushPlayback()
    try {
      processorRef.current?.disconnect()
    } catch {}
    processorRef.current = null
    analyserRef.current = null
    try {
      wsRef.current?.close()
    } catch {}
    wsRef.current = null
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop()
      streamRef.current = null
    }
    if (inCtxRef.current) {
      void inCtxRef.current.close()
      inCtxRef.current = null
    }
    if (outCtxRef.current) {
      void outCtxRef.current.close()
      outCtxRef.current = null
    }
    inputLevelRef.current = 0
    outputLevelRef.current = 0
  }, [flushPlayback])

  // Real-time output AnalyserNode metering for Shaila's spoken audio
  useEffect(() => {
    if (phase !== 'connected') return
    let rafId = 0
    const samples = new Uint8Array(256)
    const tick = () => {
      rafId = window.requestAnimationFrame(tick)
      const analyser = analyserRef.current
      if (!analyser || activeSourcesRef.current.length === 0) {
        outputLevelRef.current *= 0.82
        if (outputLevelRef.current < 0.005) outputLevelRef.current = 0
        return
      }
      analyser.getByteTimeDomainData(samples)
      let sum = 0
      for (let i = 0; i < samples.length; i++) {
        sum += Math.abs(samples[i]! - 128) / 128
      }
      const level = Math.min(1, (sum / samples.length) * 5.2)
      outputLevelRef.current = level
    }
    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [phase])

  useEffect(() => {
    if (phase !== 'connected') return
    const timer = window.setInterval(() => setElapsedSec((s) => s + 1), 1000)
    return () => window.clearInterval(timer)
  }, [phase])

  useEffect(() => {
    return () => teardownCall()
  }, [teardownCall])

  const startCall = useCallback(
    async (overrideModel?: string, overrideVoice?: string) => {
      const modelToUse = overrideModel ?? liveModel
      const voiceToUse = overrideVoice ?? liveVoice
      const apiKey = settings?.geminiApiKey?.trim()
      if (!apiKey) {
        setPhase('error')
        setErrorMsg('Add your Gemini API key in Settings before starting a Live call.')
        return
      }

      teardownCall()
      onSaveCallPrefs(modelToUse, voiceToUse)
      setErrorMsg(null)
      setCaptions([])
      setElapsedSec(0)
      setMuted(false)
      setPhase('connecting')

      try {
        const [persona, mediaStream] = await Promise.all([
          window.shailaDesktop.getPersonaText(),
          navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          }),
        ])
        streamRef.current = mediaStream

        const outCtx = new AudioContext({ sampleRate: 24000 })
        await outCtx.resume()
        const outAnalyser = outCtx.createAnalyser()
        outAnalyser.fftSize = 256
        outAnalyser.connect(outCtx.destination)
        outCtxRef.current = outCtx
        analyserRef.current = outAnalyser
        nextPlayTimeRef.current = outCtx.currentTime

        const inCtx = new AudioContext()
        await inCtx.resume()
        inCtxRef.current = inCtx

        // ScriptProcessorNode + 0-gain sink works reliably on file:// origins in Electron.
        const source = inCtx.createMediaStreamSource(mediaStream)
        const processor = inCtx.createScriptProcessor(2048, 1, 1)
        const zeroGain = inCtx.createGain()
        zeroGain.gain.value = 0
        processorRef.current = processor
        source.connect(processor)
        processor.connect(zeroGain)
        zeroGain.connect(inCtx.destination)

        const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`
        const ws = new WebSocket(wsUrl)
        wsRef.current = ws
        liveReadyRef.current = false

        processor.onaudioprocess = (ev: AudioProcessingEvent) => {
          if (!liveReadyRef.current || mutedRef.current || ws.readyState !== WebSocket.OPEN) {
            inputLevelRef.current *= 0.8
            return
          }
          const chunk = ev.inputBuffer.getChannelData(0)
          let rms = 0
          for (let i = 0; i < chunk.length; i += 8) rms += Math.abs(chunk[i]!)
          const lvl = Math.min(1, (rms / (chunk.length / 8)) * 7)
          inputLevelRef.current = lvl
          const b64 = downsampleToInt16Base64(chunk, inCtx.sampleRate, 16000)
          ws.send(
            JSON.stringify({
              realtimeInput: {
                mediaChunks: [{ mimeType: 'audio/pcm;rate=16000', data: b64 }],
              },
            }),
          )
        }

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              setup: {
                model: `models/${modelToUse}`,
                generationConfig: {
                  responseModalities: ['AUDIO'],
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: { voiceName: voiceToUse },
                    },
                  },
                },
                systemInstruction: {
                  parts: [
                    {
                      text:
                        `${persona}\n\n` +
                        `Live Voice Call Mode: Keep every spoken reply natural, brief (1 to 3 sentences), warm, and spoken-ready. ` +
                        `Speak exclusively in English or natural Amharic.`,
                    },
                  ],
                },
                inputAudioTranscription: {},
                outputAudioTranscription: {},
              },
            }),
          )
        }

        ws.onmessage = async (ev) => {
          const raw = typeof ev.data === 'string' ? ev.data : await ev.data.text()
          const msg = JSON.parse(raw) as {
            setupComplete?: unknown
            serverContent?: {
              interrupted?: boolean
              inputTranscription?: { text?: string }
              outputTranscription?: { text?: string }
              modelTurn?: {
                parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }>
              }
            }
          }

          if (msg.setupComplete) {
            liveReadyRef.current = true
            setPhase('connected')
            appendCaption('system', 'Connected via Gemini Live.')
            return
          }

          if (msg.serverContent?.interrupted) {
            flushPlayback()
          }
          if (msg.serverContent?.inputTranscription?.text) {
            appendCaption('you', msg.serverContent.inputTranscription.text)
          }
          if (msg.serverContent?.outputTranscription?.text) {
            appendCaption('shaila', msg.serverContent.outputTranscription.text)
          }

          const parts = msg.serverContent?.modelTurn?.parts ?? []
          for (const p of parts) {
            if (p.inlineData?.data && p.inlineData.mimeType?.includes('audio/pcm')) {
              const floatSamples = base64Pcm24kToFloat32(p.inlineData.data)
              const ctx = outCtxRef.current
              const analyser = analyserRef.current
              if (!ctx || !analyser) continue
              const audioBuf = ctx.createBuffer(1, floatSamples.length, 24000)
              audioBuf.getChannelData(0).set(floatSamples)
              const node = ctx.createBufferSource()
              node.buffer = audioBuf
              node.connect(analyser)
              const when = Math.max(ctx.currentTime, nextPlayTimeRef.current)
              node.start(when)
              nextPlayTimeRef.current = when + audioBuf.duration
              activeSourcesRef.current.push(node)
              node.onended = () => {
                activeSourcesRef.current = activeSourcesRef.current.filter((n) => n !== node)
              }
            }
          }
        }

        ws.onerror = () => {
          setPhase('error')
          setErrorMsg('Gemini Live WebSocket connection failed.')
        }

        ws.onclose = (ev) => {
          teardownCall()
          setPhase((prev) => {
            if (prev === 'error') return 'error'
            if (ev.code !== 1000 && ev.reason) {
              setErrorMsg(`Call ended (${ev.code}): ${ev.reason}`)
              return 'error'
            }
            return 'idle'
          })
        }
      } catch (e) {
        teardownCall()
        setPhase('error')
        setErrorMsg(e instanceof Error ? e.message : String(e))
      }
    },
    [appendCaption, flushPlayback, liveModel, liveVoice, onSaveCallPrefs, settings?.geminiApiKey, teardownCall],
  )

  const endCall = useCallback(() => {
    teardownCall()
    setPhase('idle')
    setErrorMsg(null)
  }, [teardownCall])

  const setLiveModel = (m: string) => {
    setLiveModelState(m)
    onSaveCallPrefs(m, liveVoice)
    if (phase === 'connected' || phase === 'connecting') {
      void startCall(m, liveVoice)
    }
  }

  const setLiveVoice = (v: string) => {
    setLiveVoiceState(v)
    onSaveCallPrefs(liveModel, v)
    if (phase === 'connected' || phase === 'connecting') {
      void startCall(liveModel, v)
    }
  }

  const sendTextDuringCall = useCallback(
    (text: string) => {
      const trimmed = text.trim()
      if (!trimmed || wsRef.current?.readyState !== WebSocket.OPEN) return
      appendCaption('you', trimmed)
      wsRef.current.send(
        JSON.stringify({
          clientContent: {
            turns: [{ role: 'user', parts: [{ text: trimmed }] }],
            turnComplete: true,
          },
        }),
      )
    },
    [appendCaption],
  )

  return {
    phase,
    muted,
    elapsedSec,
    errorMsg,
    captions,
    liveModel,
    liveVoice,
    inputLevelRef,
    outputLevelRef,
    setLiveModel,
    setLiveVoice,
    toggleMute: () => setMuted((m) => !m),
    startCall,
    endCall,
    dismissError: () => {
      setErrorMsg(null)
      setPhase('idle')
    },
    sendTextDuringCall,
  }
}

export function LiveCallDock({
  dark,
  call,
}: {
  dark: boolean
  call: LiveCallController
}) {
  const [showCaptions, setShowCaptions] = useState(true)
  const [meter, setMeter] = useState({ inL: 0, outL: 0 })

  useEffect(() => {
    if (call.phase !== 'connected') return
    let rafId = 0
    let last = 0
    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick)
      if (now - last < 60) return
      last = now
      setMeter({
        inL: call.inputLevelRef.current,
        outL: call.outputLevelRef.current,
      })
    }
    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [call.phase, call.inputLevelRef, call.outputLevelRef])

  if (call.phase === 'idle') return null

  const mins = String(Math.floor(call.elapsedSec / 60)).padStart(2, '0')
  const secs = String(call.elapsedSec % 60).padStart(2, '0')
  const latestCaption = call.captions[call.captions.length - 1]
  const activeEnergy = Math.max(meter.inL, meter.outL)

  return (
    <div
      className={`mx-auto mb-2.5 max-w-3xl rounded-2xl border px-3.5 py-2.5 transition ${
        dark
          ? 'border-[#FF5A1F]/40 bg-[#0A0A0C]/95 text-zinc-100 shadow-[0_0_24px_rgba(255,90,31,0.12)]'
          : 'border-orange-200 bg-white/95 text-stone-900 shadow-[0_4px_20px_rgba(234,88,12,0.10)]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="relative flex h-8 w-8 shrink-0 items-center justify-center">
            <span
              style={{
                transform: `scale(${1 + activeEnergy * 0.45})`,
                opacity: call.phase === 'connected' ? 0.35 + activeEnergy * 0.6 : 0.2,
              }}
              className="absolute inset-0 rounded-full border border-[#FF5A1F] transition-transform duration-75"
            />
            <img src={shailaIcon} alt="Shaila" className="h-7 w-7 rounded-lg" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <span>
                {call.phase === 'connecting' && 'Connecting Live Call...'}
                {call.phase === 'connected' &&
                  (call.muted ? 'Call Muted' : 'Shaila Live')}
                {call.phase === 'error' && 'Call Error'}
              </span>
              {call.phase === 'connected' && (
                <span className="rounded-full bg-[#FF5A1F]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#FF7A45]">
                  {mins}:{secs}
                </span>
              )}
              {call.phase === 'connected' && (
                <div className="flex h-3 items-center gap-0.5" aria-hidden="true">
                  {[0.35, 0.7, 1, 0.7, 0.35].map((w, idx) => (
                    <span
                      key={idx}
                      style={{
                        height: `${Math.max(3, Math.round((3 + activeEnergy * 10) * w))}px`,
                      }}
                      className={`w-0.5 rounded-full transition-all duration-75 ${
                        meter.outL > meter.inL ? 'bg-[#FF5A1F]' : dark ? 'bg-zinc-200' : 'bg-stone-700'
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>
            {call.errorMsg ? (
              <div className="truncate text-[11px] text-rose-400">{call.errorMsg}</div>
            ) : latestCaption ? (
              <div className="max-w-[380px] truncate text-[11px] text-zinc-500">
                <span className="mr-1 font-semibold uppercase text-[#FF7A45]">
                  {latestCaption.role}:
                </span>
                {latestCaption.text}
              </div>
            ) : (
              <div className="text-[11px] text-zinc-500">Speak naturally anytime</div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <select
            value={call.liveModel}
            onChange={(e) => call.setLiveModel(e.target.value)}
            title="Live Call Model"
            className={`max-w-[168px] rounded-md border px-2 py-1 font-mono text-[10.5px] focus:outline-none ${
              dark
                ? 'border-[#1E1E22] bg-black text-zinc-300'
                : 'border-[#EDE4DC] bg-[#FAF8F6] text-stone-700'
            }`}
          >
            {LIVE_MODELS.map((m) => (
              <option key={m} value={m}>
                {m === 'gemini-2.5-flash-native-audio-latest' ? 'gemini-2.5-native-audio' : m}
              </option>
            ))}
          </select>

          <select
            value={call.liveVoice}
            onChange={(e) => call.setLiveVoice(e.target.value)}
            title="Voice"
            className={`rounded-md border px-1.5 py-1 font-mono text-[10.5px] focus:outline-none ${
              dark
                ? 'border-[#1E1E22] bg-black text-zinc-300'
                : 'border-[#EDE4DC] bg-[#FAF8F6] text-stone-700'
            }`}
          >
            {LIVE_VOICES.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>

          {call.captions.length > 0 && (
            <button
              type="button"
              onClick={() => setShowCaptions((v) => !v)}
              title="Toggle Captions"
              className={`rounded-md p-1.5 transition ${
                dark ? 'text-zinc-400 hover:bg-zinc-900' : 'text-stone-500 hover:bg-orange-50'
              }`}
            >
              {showCaptions ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
            </button>
          )}

          {call.phase === 'connected' && (
            <button
              type="button"
              onClick={call.toggleMute}
              title={call.muted ? 'Unmute Mic' : 'Mute Mic'}
              className={`flex h-7 w-7 items-center justify-center rounded-full border transition ${
                call.muted
                  ? 'border-rose-500/40 bg-rose-500/15 text-rose-400'
                  : dark
                    ? 'border-[#1E1E22] bg-black text-zinc-200 hover:border-[#FF5A1F]'
                    : 'border-[#EDE4DC] bg-[#FAF8F6] text-stone-700 hover:border-orange-300'
              }`}
            >
              {call.muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            </button>
          )}

          <button
            type="button"
            onClick={call.phase === 'error' ? call.dismissError : call.endCall}
            title="End Call"
            className="flex h-7 items-center gap-1 rounded-full bg-rose-600 px-2.5 text-[11px] font-semibold text-white hover:bg-rose-500"
          >
            <PhoneOff className="h-3 w-3" />
            <span>{call.phase === 'error' ? 'Close' : 'End'}</span>
          </button>
        </div>
      </div>

      {showCaptions && call.captions.length > 1 && (
        <div
          className={`mt-2 max-h-24 space-y-1 overflow-y-auto border-t pt-2 text-[11px] select-text ${
            dark ? 'border-[#18181B]' : 'border-[#EDE4DC]'
          }`}
        >
          {call.captions.slice(-6).map((c) => (
            <div key={c.id}>
              <span
                className={`mr-1.5 font-semibold uppercase text-[10px] ${
                  c.role === 'shaila'
                    ? 'text-[#FF5A1F]'
                    : c.role === 'you'
                      ? dark
                        ? 'text-zinc-200'
                        : 'text-stone-800'
                      : 'text-zinc-500'
                }`}
              >
                {c.role}:
              </span>
              <span className={dark ? 'text-zinc-400' : 'text-stone-700'}>{c.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
