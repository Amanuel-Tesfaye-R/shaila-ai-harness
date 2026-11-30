// 3D Spherical Lattice Orb renderer (shared between Hero ambient aura and Interactive Sandbox)
function mountParticleOrb(canvas, options) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const rings = options.rings || 64
  const segs = options.segs || 84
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
    const ringOff = ((r * 0.6180339887) % 1) * ((Math.PI * 2) / segs) * 2.4
    for (let s = 0; s < segs; s++) {
      const ph = (s / segs) * Math.PI * 2 + ringOff
      ux[idx] = sinTh * Math.cos(ph)
      uy[idx] = cosTh
      uz[idx] = sinTh * Math.sin(ph)
      theta[idx] = th
      phi[idx] = ph
      band[idx] = r % 6 === 0 || s % 11 === 0 ? 1 : 0
      idx++
    }
  }

  let pointer = { x: 0, y: 0 }
  let pulseAt = null
  let isLight = Boolean(options.isLight)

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
      pulseAt = performance.now()
    })
  }

  const BUCKETS = 5
  const bx = Array.from({ length: BUCKETS }, () => [])
  const by = Array.from({ length: BUCKETS }, () => [])
  const bSize = Array.from({ length: BUCKETS }, () => [])
  let lastDraw = 0
  let tiltX = 0
  let tiltY = 0

  function draw(now) {
    requestAnimationFrame(draw)
    if (now - lastDraw < 22) return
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

    const t = now * 0.00068
    let pulseEnv = 0
    let pulsePhase = 0
    if (pulseAt !== null) {
      const e = (now - pulseAt) / 1400
      if (e >= 1) pulseAt = null
      else {
        pulseEnv = Math.sin(e * Math.PI)
        pulsePhase = e * Math.PI * 2
      }
    }

    tiltX += (pointer.y * 0.28 - tiltX) * 0.08
    tiltY += (pointer.x * 0.28 - tiltY) * 0.08

    const rotY = t * 0.42 + tiltY
    const rotX = Math.sin(t * 0.35) * 0.22 + tiltX
    const cosY = Math.cos(rotY)
    const sinY = Math.sin(rotY)
    const cosX = Math.cos(rotX)
    const sinX = Math.sin(rotX)

    const cx = W * 0.5
    const cy = H * (options.centerY || 0.5)
    const baseR = Math.min(W, H) * (options.scale || 0.36)
    const focal = 680

    for (let b = 0; b < BUCKETS; b++) {
      bx[b].length = 0
      by[b].length = 0
      bSize[b].length = 0
    }

    for (let i = 0; i < count; i++) {
      const th = theta[i]
      const ph = phi[i]
      const w1 = Math.sin(th * 3 + t * 1.35) * Math.cos(ph * 3 - t * 1.1)
      const w2 = Math.sin(th * 4 - ph * 3 + t * 1.7)
      const ripple = pulseEnv > 0 ? Math.sin(th * 4 - pulsePhase) * 0.16 * pulseEnv : 0
      const r = baseR * (1 + 0.11 * w1 + 0.065 * w2 + ripple)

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
      const rim = 1 - Math.min(1, Math.abs(nz))
      const intensity = Math.min(1, (Math.pow(rim, 1.5) * 0.92 + 0.08) * (nz > 0 ? 1 : 0.45))
      if (intensity < 0.08) continue

      const orange = (band[i] > 0.5 && w2 > 0.05) || (pulseEnv > 0.2 && w1 > 0.35)
      const bucket = orange ? 4 : Math.min(3, Math.floor(intensity * 4))
      bx[bucket].push(sx)
      by[bucket].push(sy)
      bSize[bucket].push(nz > 0.15 ? 1.4 : 1.0)
    }

    const darkPal = [
      'rgba(255,255,255,0.10)',
      'rgba(255,255,255,0.22)',
      'rgba(255,255,255,0.38)',
      'rgba(255,255,255,0.68)',
      'rgba(255,76,0,0.82)',
    ]
    const lightPal = [
      'rgba(19,21,21,0.08)',
      'rgba(19,21,21,0.16)',
      'rgba(19,21,21,0.28)',
      'rgba(19,21,21,0.45)',
      'rgba(255,76,0,0.75)',
    ]
    const pal = isLight ? lightPal : darkPal

    for (let b = 0; b < BUCKETS; b++) {
      if (bx[b].length === 0) continue
      ctx.fillStyle = pal[b]
      for (let k = 0; k < bx[b].length; k++) {
        const s = bSize[b][k]
        ctx.fillRect(bx[b][k], by[b][k], s, s)
      }
    }
  }

  requestAnimationFrame(draw)
  return {
    setLight: (val) => { isLight = val },
    pulse: () => { pulseAt = performance.now() },
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const heroCanvas = document.getElementById('hero-orb-canvas')
  if (heroCanvas) {
    mountParticleOrb(heroCanvas, { rings: 56, segs: 72, scale: 0.48, centerY: 0.38, isLight: false })
  }

  const sandboxEl = document.getElementById('orb-sandbox')
  const demoCanvas = document.getElementById('demo-orb-canvas')
  let demoOrb = null
  if (demoCanvas && sandboxEl) {
    demoOrb = mountParticleOrb(demoCanvas, {
      rings: 72,
      segs: 96,
      scale: 0.38,
      centerY: 0.5,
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
