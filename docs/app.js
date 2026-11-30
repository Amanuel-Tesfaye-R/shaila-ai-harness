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

document.addEventListener('DOMContentLoaded', () => {
  const heroCanvas = document.getElementById('hero-orb-canvas')
  if (heroCanvas) {
    mountParticleOrb(heroCanvas, { rings: 72, segs: 96, scale: 0.42, centerY: 0.38, isLight: false })
  }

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
