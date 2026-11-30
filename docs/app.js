// Exact port of Shaila Desktop HomeSplashCanvas.tsx (96x128 = 12,288 audio-reactive spherical lattice)
function buildOrbLattice(rings = 96, segs = 128) {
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

function mountParticleOrb(canvas, options) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const lattice = buildOrbLattice(options.rings || 96, options.segs || 128)
  const { count, ux, uy, uz, theta, phi, band } = lattice

  let pointer = { x: 0, y: 0 }
  let pulseStart = null
  let isLight = Boolean(options.isLight)
  let liveMicRms = 0
  let micActive = false

  const handleMove = (e) => {
    const rect = canvas.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) {
      pointer.x = ((e.clientX - rect.left) / rect.width - 0.5) * 2
      pointer.y = ((e.clientY - rect.top) / rect.height - 0.5) * 2
    }
  }

  if (options.interactiveHost) {
    options.interactiveHost.addEventListener('mousemove', handleMove)
    options.interactiveHost.addEventListener('click', (e) => {
      if (e.target.closest('button')) return
      pulseStart = performance.now()
    })
  }

  const BUCKETS = 6
  const bx = Array.from({ length: BUCKETS }, () => [])
  const by = Array.from({ length: BUCKETS }, () => [])
  const bSize = Array.from({ length: BUCKETS }, () => [])
  const FRAME_MS = 1000 / 48
  let lastDraw = 0
  let smoothTiltX = 0
  let smoothTiltY = 0
  let smoothIn = 0
  let smoothOut = 0
  let phaseBoost = 0

  function draw(now) {
    requestAnimationFrame(draw)
    if (now - lastDraw < FRAME_MS) return
    lastDraw = now

    const rect = canvas.getBoundingClientRect()
    const W = Math.max(240, Math.floor(rect.width))
    const H = Math.max(200, Math.floor(rect.height))
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    if (canvas.width !== Math.floor(W * dpr) || canvas.height !== Math.floor(H * dpr)) {
      canvas.width = Math.floor(W * dpr)
      canvas.height = Math.floor(H * dpr)
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)

    // Alternating aggressive speech cadence (or real mic RMS if enabled) matching Gemini Live Call
    const sec = now * 0.001
    const cycle = (sec * 0.42) % 2
    const simIn = micActive
      ? liveMicRms
      : cycle < 0.85
        ? Math.max(0, 0.35 + 0.45 * Math.sin(sec * 11.5) * Math.sin(sec * 4.3))
        : 0.04
    const simOut = cycle >= 0.92
      ? Math.max(0, 0.42 + 0.52 * Math.abs(Math.sin(sec * 9.8 + 0.7)) * Math.sin(sec * 3.1))
      : 0.05

    const rawIn = Math.min(1, simIn)
    const rawOut = Math.min(1, simOut)

    smoothIn += (rawIn - smoothIn) * (rawIn > smoothIn ? 0.52 : 0.16)
    smoothOut += (rawOut - smoothOut) * (rawOut > smoothOut ? 0.55 : 0.15)
    const voiceEnergy = Math.min(1, Math.max(smoothIn, smoothOut))
    phaseBoost += (smoothIn + smoothOut) * 0.085

    const t = now * 0.00068 + phaseBoost

    let pulseEnv = 0
    let pulseRadiusPhase = 0
    if (pulseStart !== null) {
      const elapsed = (now - pulseStart) / 1400
      if (elapsed >= 1) pulseStart = null
      else {
        pulseEnv = Math.sin(elapsed * Math.PI)
        pulseRadiusPhase = elapsed * Math.PI * 2
      }
    }

    smoothTiltX += (pointer.y * 0.25 - smoothTiltX) * 0.08
    smoothTiltY += (pointer.x * 0.25 - smoothTiltY) * 0.08

    const rotY = t * 0.4 + smoothTiltY
    const rotX = Math.sin(t * 0.35) * 0.22 + smoothTiltX
    const cosY = Math.cos(rotY)
    const sinY = Math.sin(rotY)
    const cosX = Math.cos(rotX)
    const sinX = Math.sin(rotX)

    const cx = W * 0.5
    const cy = H * (options.centerY || 0.48)
    const breathScale = 1 + smoothIn * 0.07 + smoothOut * 0.11 + 0.02
    const baseR = Math.min(W, H) * (options.scale || 0.34) * breathScale
    const focal = 700

    for (let b = 0; b < BUCKETS; b++) {
      bx[b].length = 0
      by[b].length = 0
      bSize[b].length = 0
    }

    const inVibAmp = smoothIn * 0.16
    const outVibAmp = smoothOut * 0.21

    for (let i = 0; i < count; i++) {
      const th = theta[i]
      const ph = phi[i]

      const w1 = Math.sin(th * 3.0 + t * 1.35) * Math.cos(ph * 3.0 - t * 1.1)
      const w2 = Math.sin(th * 4.0 - ph * 3.0 + t * 1.7)
      const w3 = Math.cos(th * 6.0 + ph * 4.0 - t * 1.95)
      const audioVib =
        (inVibAmp > 0.005 ? Math.sin(th * 9.0 + now * 0.018) * inVibAmp : 0) +
        (outVibAmp > 0.005 ? Math.sin(ph * 7.0 - th * 5.0 + now * 0.022) * outVibAmp : 0)
      const ripple = pulseEnv > 0 ? Math.sin(th * 4.0 - pulseRadiusPhase) * 0.14 * pulseEnv : 0

      const radialAmp =
        1.0 +
        (0.105 + smoothOut * 0.05) * w1 +
        (0.062 + smoothIn * 0.04) * w2 +
        0.028 * w3 +
        audioVib +
        ripple
      const r = baseR * radialAmp

      const px0 = ux[i] * r
      const py0 = uy[i] * r
      const pz0 = uz[i] * r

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

      const orangeThreshold = smoothOut > 0.08 ? -0.35 : 0.1
      const isOrangeStrand =
        (band[i] > 0.5 && w2 > orangeThreshold) ||
        (smoothOut > 0.14 && w1 > 0.25) ||
        (pulseEnv > 0.2 && w1 > 0.4)

      let bucket = 0
      if (isOrangeStrand) {
        bucket = intensity > 0.46 || smoothOut > 0.15 ? 5 : 4
      } else {
        bucket = Math.min(3, Math.floor((intensity + smoothIn * 0.3) * 4))
      }

      const sizeBoost = voiceEnergy > 0.08 ? 0.5 * voiceEnergy : 0
      bx[bucket].push(sx)
      by[bucket].push(sy)
      bSize[bucket].push((nz > 0.15 ? 1.3 : 0.95) + sizeBoost)
    }

    ctx.save()
    if (!isLight) {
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
    const palette = isLight ? lightPalette : darkPalette

    for (let b = 0; b < BUCKETS; b++) {
      const xs = bx[b]
      const ys = by[b]
      const ss = bSize[b]
      if (xs.length === 0) continue
      ctx.fillStyle = palette[b]
      for (let k = 0; k < xs.length; k++) {
        const s = ss[k]
        ctx.fillRect(xs[k], ys[k], s, s)
      }
    }

    ctx.restore()
  }

  requestAnimationFrame(draw)
  return {
    setLight: (val) => { isLight = val },
    pulse: () => { pulseStart = performance.now() },
    setMicLevel: (lvl) => { micActive = true; liveMicRms = lvl },
    stopMic: () => { micActive = false; liveMicRms = 0 },
  }
}

// 3D Modular Rubik's Cube Renderer for Hero Stage
function mountRubiksHero(canvas, stageEl) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const mulMat = (a, b) => [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ]

  const rotAxisMat = (axis, ang) => {
    const c = Math.cos(ang)
    const s = Math.sin(ang)
    if (axis === 0) return [1, 0, 0, 0, c, -s, 0, s, c]
    if (axis === 1) return [c, 0, s, 0, 1, 0, -s, 0, c]
    return [c, -s, 0, s, c, 0, 0, 0, 1]
  }

  const tfVec = (m, x, y, z) => [
    m[0] * x + m[1] * y + m[2] * z,
    m[3] * x + m[4] * y + m[5] * z,
    m[6] * x + m[7] * y + m[8] * z,
  ]

  // 6 faces in local cubie space: +X, -X, +Y, -Y, +Z, -Z
  const FACE_DEFS = [
    { n: [1, 0, 0], v: [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]], check: (x) => x === 1, rgb: [20, 21, 24] },     // Obsidian Black
    { n: [-1, 0, 0], v: [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]], check: (x) => x === -1, rgb: [245, 240, 234] }, // Warm Cream
    { n: [0, 1, 0], v: [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]], check: (_, y) => y === 1, rgb: [255, 255, 255] },    // Pure White
    { n: [0, -1, 0], v: [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]], check: (_, y) => y === -1, rgb: [44, 46, 52] }, // Graphite Slate
    { n: [0, 0, 1], v: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], check: (_, __, z) => z === 1, rgb: [255, 76, 0] },   // Burnt Orange
    { n: [0, 0, -1], v: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], check: (_, __, z) => z === -1, rgb: [255, 130, 62] }, // Warm Ember
  ]

  const cubies = []
  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        cubies.push({
          gx: x,
          gy: y,
          gz: z,
          mat: [1, 0, 0, 0, 1, 0, 0, 0, 1],
          faces: FACE_DEFS.map((f) => (f.check(x, y, z) ? f.rgb : null)),
          seed: Math.abs(x * 7 + y * 13 + z * 19),
        })
      }
    }
  }

  // Choreography state machine: twist -> twist -> twist -> explode/stretch -> assemble -> repeat (plus solve on download)
  let mode = 'twist'
  let modeStart = performance.now()
  let twistCount = 0
  let curAxis = 1
  let curLayer = 1
  let curDir = 1
  let explodeMode = 0 // 0 = radial multi-part burst, 1 = front slice stretch-out
  let pointer = { x: 0, y: 0, active: false }
  let tiltX = 0
  let tiltY = 0
  const moveHistory = []
  const captionSpan = stageEl ? stageEl.querySelector('.cube-caption span:last-child') : null
  const defaultCaption = captionSpan ? captionSpan.textContent : ''

  const setCubeStatus = (stateClass, text) => {
    if (stageEl) {
      stageEl.classList.remove('is-solving', 'is-solved')
      if (stateClass) stageEl.classList.add(stateClass)
    }
    if (captionSpan && text) captionSpan.textContent = text
  }

  const commitTwist = (axis, layer, dir, record = false) => {
    const m = rotAxisMat(axis, dir * Math.PI * 0.5)
    cubies.forEach((c) => {
      const coord = axis === 0 ? c.gx : axis === 1 ? c.gy : c.gz
      if (coord === layer) {
        c.mat = mulMat(m, c.mat).map((v) => Math.round(v))
        const [nx, ny, nz] = tfVec(m, c.gx, c.gy, c.gz)
        c.gx = Math.round(nx); c.gy = Math.round(ny); c.gz = Math.round(nz)
      }
    })
    if (record) moveHistory.push({ axis, layer, dir })
  }

  const pickTwist = (now) => {
    mode = 'twist'
    modeStart = now
    curAxis = (curAxis + 1 + Math.floor(Math.random() * 2)) % 3
    curLayer = [-1, 0, 1][Math.floor(Math.random() * 3)]
    curDir = Math.random() > 0.5 ? 1 : -1
  }

  const triggerExplode = (now) => {
    mode = 'explode'
    modeStart = now
    explodeMode = (explodeMode + 1) % 2
  }

  const startNextSolveStep = (now) => {
    if (moveHistory.length === 0) {
      mode = 'solvedHold'
      modeStart = now
      setCubeStatus('is-solved', 'Solved · Shaila Ready for Launch')
      return
    }
    const last = moveHistory.pop()
    curAxis = last.axis
    curLayer = last.layer
    curDir = -last.dir
    mode = 'solve'
    modeStart = now
  }

  const triggerSolve = () => {
    const now = performance.now()
    if (mode === 'solve' || mode === 'solvedHold') return
    if (mode === 'twist') {
      commitTwist(curAxis, curLayer, curDir, true)
    }
    setCubeStatus('is-solving', 'Solving modular core for download...')
    startNextSolveStep(now)
  }

  if (stageEl) {
    stageEl.addEventListener('mousemove', (e) => {
      const r = stageEl.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) {
        pointer.x = ((e.clientX - r.left) / r.width - 0.5) * 2
        pointer.y = ((e.clientY - r.top) / r.height - 0.5) * 2
        pointer.active = true
      }
    })
    stageEl.addEventListener('mouseleave', () => { pointer.active = false })
    stageEl.addEventListener('click', () => {
      if (mode === 'solve' || mode === 'solvedHold') return
      if (mode === 'twist') commitTwist(curAxis, curLayer, curDir, true)
      triggerExplode(performance.now())
    })
  }

  const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
  const easeOutBack = (t) => {
    const c1 = 1.70158
    const c3 = c1 + 1
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
  }

  const TWIST_MS = 480
  const SOLVE_MS = 165
  const SOLVED_HOLD_MS = 3200
  const EXPLODE_MS = 2200
  const HOLD_MS = 380

  function draw(now) {
    requestAnimationFrame(draw)

    const rect = canvas.getBoundingClientRect()
    const W = Math.max(260, Math.floor(rect.width))
    const H = Math.max(260, Math.floor(rect.height))
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    if (canvas.width !== Math.floor(W * dpr) || canvas.height !== Math.floor(H * dpr)) {
      canvas.width = Math.floor(W * dpr)
      canvas.height = Math.floor(H * dpr)
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)

    const elapsed = now - modeStart
    let twistAngle = 0
    let stretchFactor = 0

    if (mode === 'twist') {
      const p = Math.min(1, elapsed / TWIST_MS)
      twistAngle = easeInOut(p) * curDir * Math.PI * 0.5
      if (p >= 1) {
        commitTwist(curAxis, curLayer, curDir, true)
        twistCount++
        if (twistCount >= 4) {
          twistCount = 0
          triggerExplode(now)
        } else {
          mode = 'hold'
          modeStart = now
        }
      }
    } else if (mode === 'hold') {
      if (elapsed >= HOLD_MS) pickTwist(now)
    } else if (mode === 'explode') {
      const p = Math.min(1, elapsed / EXPLODE_MS)
      if (p < 0.42) {
        stretchFactor = easeOutBack(p / 0.42)
      } else if (p < 0.68) {
        stretchFactor = 1.0 + Math.sin(((p - 0.42) / 0.26) * Math.PI) * 0.08
      } else {
        stretchFactor = 1 - easeInOut((p - 0.68) / 0.32)
      }
      if (p >= 1) {
        stretchFactor = 0
        pickTwist(now)
      }
    } else if (mode === 'solve') {
      const p = Math.min(1, elapsed / SOLVE_MS)
      twistAngle = easeInOut(p) * curDir * Math.PI * 0.5
      if (p >= 1) {
        commitTwist(curAxis, curLayer, curDir, false)
        startNextSolveStep(now)
      }
    } else if (mode === 'solvedHold') {
      if (elapsed >= SOLVED_HOLD_MS) {
        setCubeStatus('', defaultCaption)
        pickTwist(now)
      }
    }

    tiltX += ((pointer.active ? pointer.y * 0.35 : 0) - tiltX) * 0.08
    tiltY += ((pointer.active ? pointer.x * 0.45 : 0) - tiltY) * 0.08

    const t = now * 0.00055
    const camMat = mulMat(
      rotAxisMat(0, 0.52 + Math.sin(t * 0.7) * 0.14 + tiltX),
      rotAxisMat(1, t * 0.85 + tiltY),
    )

    const unit = Math.min(W, H) * 0.115
    const gap = 1.06 + stretchFactor * 0.12
    const half = unit * 0.46
    const focal = 760
    const cx = W * 0.5
    const cy = H * 0.44
    const twistMat = mode === 'twist' ? rotAxisMat(curAxis, twistAngle) : null

    const faceList = []

    for (let i = 0; i < cubies.length; i++) {
      const c = cubies[i]
      let cMat = c.mat
      let px = c.gx
      let py = c.gy
      let pz = c.gz

      if (twistMat) {
        const coord = curAxis === 0 ? c.gx : curAxis === 1 ? c.gy : c.gz
        if (coord === curLayer) {
          cMat = mulMat(twistMat, c.mat)
          ;[px, py, pz] = tfVec(twistMat, px, py, pz)
        }
      }

      // Apply modular stretch / fall-out offset during explode phase
      let sxOff = 0
      let syOff = 0
      let szOff = 0
      if (stretchFactor > 0.001) {
        if (explodeMode === 1 && pz > 0.5) {
          // One whole modular layer stretches far forward & fans out
          sxOff = px * stretchFactor * 0.55
          syOff = py * stretchFactor * 0.55 - stretchFactor * 0.18
          szOff = stretchFactor * 1.45
        } else if (explodeMode === 0) {
          // Radial burst + slight gravity drop on outer modules
          const fall = ((c.seed % 5) === 0 ? 0.55 : 0.15) * stretchFactor
          sxOff = px * stretchFactor * 0.72
          syOff = py * stretchFactor * 0.72 + fall
          szOff = pz * stretchFactor * 0.72
        } else {
          sxOff = px * stretchFactor * 0.25
          syOff = py * stretchFactor * 0.25
          szOff = pz * stretchFactor * 0.25
        }
      }

      const worldMat = mulMat(camMat, cMat)
      const [wx, wy, wz] = tfVec(camMat, (px * gap + sxOff) * unit, (py * gap + syOff) * unit, (pz * gap + szOff) * unit)

      for (let f = 0; f < 6; f++) {
        const fd = FACE_DEFS[f]
        const [nx, ny, nz] = tfVec(worldMat, fd.n[0], fd.n[1], fd.n[2])
        if (nz <= 0.02) continue // Back-face cull

        const pts = []
        let zSum = 0
        for (let k = 0; k < 4; k++) {
          const lv = fd.v[k]
          const [vx, vy, vz] = tfVec(worldMat, lv[0] * half, lv[1] * half, lv[2] * half)
          const fx = wx + vx
          const fy = wy + vy
          const fz = wz + vz
          const persp = focal / (focal - fz)
          pts.push([cx + fx * persp, cy + fy * persp])
          zSum += fz
        }

        // Light shading (directional from top-left-front)
        const light = Math.max(0.42, Math.min(1.12, 0.74 + (-nx * 0.28 - ny * 0.34 + nz * 0.38)))
        faceList.push({
          z: zSum * 0.25,
          pts,
          rgb: c.faces[f],
          light,
        })
      }
    }

    // Painter's algorithm back-to-front
    faceList.sort((a, b) => a.z - b.z)

    for (let i = 0; i < faceList.length; i++) {
      const f = faceList[i]
      const p = f.pts

      // Draw cubie body shell
      ctx.beginPath()
      ctx.moveTo(p[0][0], p[0][1])
      ctx.lineTo(p[1][0], p[1][1])
      ctx.lineTo(p[2][0], p[2][1])
      ctx.lineTo(p[3][0], p[3][1])
      ctx.closePath()
      ctx.fillStyle = '#0c0d0f'
      ctx.fill()
      ctx.strokeStyle = 'rgba(255,255,255,0.08)'
      ctx.lineWidth = 1
      ctx.stroke()

      if (f.rgb) {
        // Inset colored module tile (80% scale toward face center)
        const mx = (p[0][0] + p[1][0] + p[2][0] + p[3][0]) * 0.25
        const my = (p[0][1] + p[1][1] + p[2][1] + p[3][1]) * 0.25
        const k = 0.8
        const r = Math.min(255, Math.round(f.rgb[0] * f.light))
        const g = Math.min(255, Math.round(f.rgb[1] * f.light))
        const b = Math.min(255, Math.round(f.rgb[2] * f.light))

        ctx.beginPath()
        ctx.moveTo(mx + (p[0][0] - mx) * k, my + (p[0][1] - my) * k)
        ctx.lineTo(mx + (p[1][0] - mx) * k, my + (p[1][1] - my) * k)
        ctx.lineTo(mx + (p[2][0] - mx) * k, my + (p[2][1] - my) * k)
        ctx.lineTo(mx + (p[3][0] - mx) * k, my + (p[3][1] - my) * k)
        ctx.closePath()
        ctx.fillStyle = `rgb(${r},${g},${b})`
        ctx.fill()
      }
    }
  }

  requestAnimationFrame(draw)
  return {
    solve: triggerSolve,
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const cubeCanvas = document.getElementById('hero-cube-canvas')
  const cubeStage = document.getElementById('hero-cube-stage')
  let rubiksHero = null
  if (cubeCanvas) {
    rubiksHero = mountRubiksHero(cubeCanvas, cubeStage)
  }

  document.querySelectorAll('a[href*="releases/download"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (rubiksHero) rubiksHero.solve()
    })
  })

  const sandboxEl = document.getElementById('orb-sandbox')
  const demoCanvas = document.getElementById('demo-orb-canvas')
  let demoOrb = null
  if (demoCanvas && sandboxEl) {
    demoOrb = mountParticleOrb(demoCanvas, {
      rings: 96,
      segs: 128,
      scale: 0.36,
      centerY: 0.48,
      interactiveHost: sandboxEl,
      isLight: false,
    })
  }

  const toggleThemeBtn = document.getElementById('orb-theme-toggle')
  if (toggleThemeBtn && sandboxEl && demoOrb) {
    let light = false
    toggleThemeBtn.addEventListener('click', () => {
      light = !light
      sandboxEl.classList.toggle('is-light', light)
      demoOrb.setLight(light)
      toggleThemeBtn.textContent = light ? 'Switch to Pure Black' : 'Switch to Pure White'
    })
  }

  // Interactive Workflow Tabs
  const tabsData = {
    builders: {
      title: 'Native multi-pane desktop workspace',
      desc: 'Explore your repository, edit files in place, run PowerShell commands, and keep full Cordis session logs persisted locally.',
      img: 'assets/dark-home.png',
    },
    voice: {
      title: 'Full-duplex Gemini Live voice right beside Send',
      desc: '16kHz PCM mic streaming, 24kHz speaker playback with instant barge-in, live captions, and a real-time vibrating 3D orb.',
      img: 'assets/live-call-bridge.png',
    },
    bridge: {
      title: '1-click Reach Telegram Bridge management',
      desc: 'Clone Amanuel-Tesfaye-R/reach directly inside the Bridge tab, control supervisor PIDs, inspect logs, and toggle Windows login auto-start.',
      img: 'assets/live-call-bridge.png',
    },
    light: {
      title: 'Crisp White & Burnt Orange workspace theme',
      desc: 'Switch anytime between White IDE (#FAF8F6 / #FFFFFF) and OLED Black (#000000 / #050506) with zero visual clutter.',
      img: 'assets/light-home.png',
    },
  }

  const tabBtns = document.querySelectorAll('.tab-btn')
  const titleEl = document.getElementById('tab-title')
  const descEl = document.getElementById('tab-desc')
  const imgEl = document.getElementById('tab-img')

  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-tab')
      const item = tabsData[key]
      if (!item) return
      tabBtns.forEach((b) => b.classList.remove('active'))
      btn.classList.add('active')
      if (titleEl) titleEl.textContent = item.title
      if (descEl) descEl.textContent = item.desc
      if (imgEl) imgEl.setAttribute('src', item.img)
    })
  })

  // Ensure planet video loops cleanly
  const planetVid = document.getElementById('planet-video')
  if (planetVid) {
    planetVid.play().catch(() => {})
  }

  // FAQ Accordion
  document.querySelectorAll('.faq-item').forEach((item) => {
    item.addEventListener('click', () => {
      const wasOpen = item.classList.contains('open')
      document.querySelectorAll('.faq-item').forEach((el) => {
        el.classList.remove('open')
        const icon = el.querySelector('.faq-toggle')
        if (icon) icon.textContent = '+'
      })
      if (!wasOpen) {
        item.classList.add('open')
        const icon = item.querySelector('.faq-toggle')
        if (icon) icon.innerHTML = '&times;'
      }
    })
  })
})
