import {
  useCallback,
  useEffect,
  useRef,
  type MouseEvent,
  type MutableRefObject,
  type ReactNode,
} from 'react'

const CONTROLS_SELECTOR =
  'button, a, input, textarea, select, label, [contenteditable], [role="button"]'

function isBlankClick(event: MouseEvent<HTMLDivElement>): boolean {
  const target = event.target as Element
  const frame = event.currentTarget
  const selection = window.getSelection()
  return (
    event.button === 0 &&
    frame.contains(target) &&
    target.closest(CONTROLS_SELECTOR) === null &&
    !(selection !== null && !selection.isCollapsed && frame.contains(selection.anchorNode))
  )
}

interface OrbLattice {
  count: number
  ux: Float32Array
  uy: Float32Array
  uz: Float32Array
  theta: Float32Array
  phi: Float32Array
  band: Float32Array
}

function buildOrbLattice(rings = 96, segs = 128): OrbLattice {
  const count = rings * segs
  const ux = new Float32Array(count)
  const uy = new Float32Array(count)
  const uz = new Float32Array(count)
  const theta = new Float32Array(count)
  const phi = new Float32Array(count)
  const band = new Float32Array(count)

  let idx = 0
  for (let r = 0; r < rings; r++) {
    const v = (r + 0.5) / rings
    const th = Math.acos(1 - 2 * v)
    const sinTh = Math.sin(th)
    const cosTh = Math.cos(th)
    const ringOffset = ((r * 0.6180339887) % 1) * ((Math.PI * 2) / segs) * 2.5

    for (let s = 0; s < segs; s++) {
      const ph = (s / segs) * Math.PI * 2 + ringOffset
      ux[idx] = sinTh * Math.cos(ph)
      uy[idx] = cosTh
      uz[idx] = sinTh * Math.sin(ph)
      theta[idx] = th
      phi[idx] = ph
      band[idx] = r % 6 === 0 || s % 11 === 0 ? 1 : 0
      idx++
    }
  }

  return { count, ux, uy, uz, theta, phi, band }
}

export function HomeSplashCanvas({
  dark,
  active,
  callActive = false,
  inputLevelRef,
  outputLevelRef,
  children,
}: {
  dark: boolean
  active: boolean
  callActive?: boolean
  inputLevelRef?: MutableRefObject<number>
  outputLevelRef?: MutableRefObject<number>
  children: ReactNode
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const pulseStartRef = useRef<number | null>(null)
  const pointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 })
  const darkRef = useRef(dark)
  const callRef = useRef(callActive)
  darkRef.current = dark
  callRef.current = callActive

  const triggerPulse = useCallback(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced) return
    pulseStartRef.current = performance.now()
  }, [])

  useEffect(() => {
    if (!active) return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const lattice = buildOrbLattice(96, 128)
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    let rafId = 0
    let lastDraw = 0
    const FRAME_MS = 1000 / 48
    let smoothTiltX = 0
    let smoothTiltY = 0
    let smoothIn = 0
    let smoothOut = 0
    let phaseBoost = 0

    const BUCKETS = 6
    const bx: number[][] = Array.from({ length: BUCKETS }, () => [])
    const by: number[][] = Array.from({ length: BUCKETS }, () => [])
    const bSize: number[][] = Array.from({ length: BUCKETS }, () => [])

    const renderFrame = (now: number) => {
      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(renderFrame)
      }
      if (!reducedMotion && now - lastDraw < FRAME_MS) return
      lastDraw = now

      const rect = canvas.getBoundingClientRect()
      const W = Math.max(320, Math.floor(rect.width))
      const H = Math.max(240, Math.floor(rect.height))
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      if (canvas.width !== Math.floor(W * dpr) || canvas.height !== Math.floor(H * dpr)) {
        canvas.width = Math.floor(W * dpr)
        canvas.height = Math.floor(H * dpr)
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, W, H)

      const isDark = darkRef.current
      const rawIn = inputLevelRef?.current ?? 0
      const rawOut = outputLevelRef?.current ?? 0

      // Fast attack / smooth release for crisp audio vibration
      smoothIn += (rawIn - smoothIn) * (rawIn > smoothIn ? 0.52 : 0.16)
      smoothOut += (rawOut - smoothOut) * (rawOut > smoothOut ? 0.55 : 0.15)
      const voiceEnergy = Math.min(1, Math.max(smoothIn, smoothOut))
      phaseBoost += (smoothIn + smoothOut) * 0.085

      const t = (reducedMotion ? 1.4 : now * 0.00068) + phaseBoost

      let pulseEnv = 0
      let pulseRadiusPhase = 0
      if (pulseStartRef.current !== null) {
        const elapsed = (now - pulseStartRef.current) / 1400
        if (elapsed >= 1) {
          pulseStartRef.current = null
        } else {
          pulseEnv = Math.sin(elapsed * Math.PI)
          pulseRadiusPhase = elapsed * Math.PI * 2
        }
      }

      smoothTiltX += (pointerRef.current.y * 0.25 - smoothTiltX) * 0.08
      smoothTiltY += (pointerRef.current.x * 0.25 - smoothTiltY) * 0.08

      const rotY = t * 0.4 + smoothTiltY
      const rotX = Math.sin(t * 0.35) * 0.22 + smoothTiltX
      const cosY = Math.cos(rotY)
      const sinY = Math.sin(rotY)
      const cosX = Math.cos(rotX)
      const sinX = Math.sin(rotX)

      const cx = W * 0.5
      const cy = H * 0.48
      // Expand gently with audio input + output during live call
      const breathScale = 1 + smoothIn * 0.07 + smoothOut * 0.11 + (callRef.current ? 0.02 : 0)
      const baseR = Math.min(W, H) * 0.34 * breathScale
      const focal = 700

      for (let b = 0; b < BUCKETS; b++) {
        bx[b]!.length = 0
        by[b]!.length = 0
        bSize[b]!.length = 0
      }

      const inVibAmp = smoothIn * 0.16
      const outVibAmp = smoothOut * 0.21
      const { count, ux, uy, uz, theta, phi, band } = lattice

      for (let i = 0; i < count; i++) {
        const th = theta[i]!
        const ph = phi[i]!

        const w1 = Math.sin(th * 3.0 + t * 1.35) * Math.cos(ph * 3.0 - t * 1.1)
        const w2 = Math.sin(th * 4.0 - ph * 3.0 + t * 1.7)
        const w3 = Math.cos(th * 6.0 + ph * 4.0 - t * 1.95)
        const audioVib =
          (inVibAmp > 0.005 ? Math.sin(th * 9.0 + now * 0.018) * inVibAmp : 0) +
          (outVibAmp > 0.005
            ? Math.sin(ph * 7.0 - th * 5.0 + now * 0.022) * outVibAmp
            : 0)
        const ripple =
          pulseEnv > 0 ? Math.sin(th * 4.0 - pulseRadiusPhase) * 0.14 * pulseEnv : 0

        const radialAmp =
          1.0 +
          (0.105 + smoothOut * 0.05) * w1 +
          (0.062 + smoothIn * 0.04) * w2 +
          0.028 * w3 +
          audioVib +
          ripple
        const r = baseR * radialAmp

        const px0 = ux[i]! * r
        const py0 = uy[i]! * r
        const pz0 = uz[i]! * r

        const x1 = px0 * cosY - pz0 * sinY
        const z1 = px0 * sinY + pz0 * cosY
        const y2 = py0 * cosX - z1 * sinX
        const z2 = py0 * sinX + z1 * cosX

        const persp = focal / (focal - z2 * 0.65)
        const sx = cx + x1 * persp
        const sy = cy + y2 * persp

        const nz = z2 / baseR
        const rim = 1.0 - Math.min(1.0, Math.abs(nz))
        const foldGlow = Math.max(0, w1 * 0.5 + 0.5)
        const depthFade = nz > 0 ? 1.0 : 0.45
        const intensity = Math.min(
          1.0,
          (Math.pow(rim, 1.55) * 0.92 + 0.09 + voiceEnergy * 0.22) *
            (0.55 + 0.55 * foldGlow) *
            depthFade,
        )

        if (intensity < 0.07) continue

        // Shaila speaking lights up more orange strands; user mic lights up bright kinetic white/silver ripples
        const orangeThreshold = smoothOut > 0.08 ? -0.35 : 0.1
        const isOrangeStrand =
          (band[i]! > 0.5 && w2 > orangeThreshold) ||
          (smoothOut > 0.14 && w1 > 0.25) ||
          (pulseEnv > 0.2 && w1 > 0.4)

        let bucket = 0
        if (isOrangeStrand) {
          bucket = intensity > 0.46 || smoothOut > 0.15 ? 5 : 4
        } else {
          bucket = Math.min(3, Math.floor((intensity + smoothIn * 0.3) * 4))
        }

        const sizeBoost = voiceEnergy > 0.08 ? 0.5 * voiceEnergy : 0
        bx[bucket]!.push(sx)
        by[bucket]!.push(sy)
        bSize[bucket]!.push((nz > 0.15 ? 1.3 : 0.95) + sizeBoost)
      }

      ctx.save()
      if (isDark) {
        ctx.globalCompositeOperation = 'lighter'
      }

      const boostA = Math.min(0.24, voiceEnergy * 0.22)
      const darkPalette = [
        `rgba(228, 228, 231, ${(0.1 + boostA * 0.4).toFixed(2)})`,
        `rgba(244, 244, 245, ${(0.22 + boostA * 0.6).toFixed(2)})`,
        `rgba(250, 250, 250, ${(0.38 + boostA * 0.8).toFixed(2)})`,
        `rgba(255, 255, 255, ${(0.65 + boostA).toFixed(2)})`,
        `rgba(255, 108, 46, ${(0.32 + smoothOut * 0.35).toFixed(2)})`,
        `rgba(255, 90, 31, ${(0.68 + smoothOut * 0.3).toFixed(2)})`,
      ]
      const lightPalette = [
        `rgba(41, 37, 36, ${(0.07 + boostA * 0.3).toFixed(2)})`,
        `rgba(41, 37, 36, ${(0.15 + boostA * 0.5).toFixed(2)})`,
        `rgba(28, 25, 23, ${(0.26 + boostA * 0.7).toFixed(2)})`,
        `rgba(28, 25, 23, ${(0.42 + boostA * 0.8).toFixed(2)})`,
        `rgba(234, 88, 12, ${(0.28 + smoothOut * 0.35).toFixed(2)})`,
        `rgba(255, 90, 31, ${(0.58 + smoothOut * 0.35).toFixed(2)})`,
      ]
      const palette = isDark ? darkPalette : lightPalette

      for (let b = 0; b < BUCKETS; b++) {
        const xs = bx[b]!
        const ys = by[b]!
        const ss = bSize[b]!
        if (xs.length === 0) continue
        ctx.fillStyle = palette[b]!
        for (let k = 0; k < xs.length; k++) {
          const s = ss[k]!
          ctx.fillRect(xs[k]!, ys[k]!, s, s)
        }
      }

      ctx.restore()
    }

    rafId = window.requestAnimationFrame(renderFrame)
    return () => window.cancelAnimationFrame(rafId)
  }, [active, inputLevelRef, outputLevelRef])

  return (
    <div
      onMouseMove={(e) => {
        if (!active) return
        const rect = e.currentTarget.getBoundingClientRect()
        if (rect.width > 0 && rect.height > 0) {
          pointerRef.current = {
            x: ((e.clientX - rect.left) / rect.width - 0.5) * 2,
            y: ((e.clientY - rect.top) / rect.height - 0.5) * 2,
          }
        }
      }}
      onClick={(e) => {
        if (active && isBlankClick(e)) triggerPulse()
      }}
      className="relative flex-1 overflow-y-auto px-6 py-6 select-text"
    >
      {active && (
        <canvas
          ref={canvasRef}
          data-shaila-splash=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
      )}
      <div className={active ? 'relative z-10 h-full' : 'relative z-10'}>{children}</div>
    </div>
  )
}
