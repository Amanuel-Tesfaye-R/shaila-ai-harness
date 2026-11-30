// Aggressive Synchronized Starling Murmuration Renderer (shared between Hero & Interactive Sandbox)
function mountParticleOrb(canvas, options) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const count = options.count || 2800
  const px = new Float32Array(count)
  const py = new Float32Array(count)
  const pz = new Float32Array(count)
  const vx = new Float32Array(count)
  const vy = new Float32Array(count)
  const vz = new Float32Array(count)
  const phase = new Float32Array(count)
  const agility = new Float32Array(count)

  // Seed dots across twisting initial ribbon clusters
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 * 7
    const r = 0.25 + ((i * 0.6180339887) % 1) * 0.65
    const th = Math.acos(1 - 2 * (((i * 0.381966) % 1)))
    px[i] = Math.sin(th) * Math.cos(a) * r
    py[i] = Math.cos(th) * r * 0.72
    pz[i] = Math.sin(th) * Math.sin(a) * r
    vx[i] = -Math.sin(a) * 0.8
    vy[i] = Math.cos(a * 0.5) * 0.35
    vz[i] = Math.cos(a) * 0.8
    phase[i] = (i % 13) * 0.11
    agility[i] = 0.82 + ((i * 0.754877) % 1) * 0.38
  }

  let pointer = { x: 0, y: 0, active: false }
  let burstAt = null
  let isLight = Boolean(options.isLight)

  const handleMove = (e) => {
    const rect = canvas.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) {
      pointer.x = ((e.clientX - rect.left) / rect.width - 0.5) * 2
      pointer.y = ((e.clientY - rect.top) / rect.height - 0.5) * 2
      pointer.active = true
    }
  }

  if (options.interactiveHost) {
    options.interactiveHost.addEventListener('mousemove', handleMove)
    options.interactiveHost.addEventListener('mouseleave', () => { pointer.active = false })
    options.interactiveHost.addEventListener('click', (e) => {
      if (e.target.closest('button')) return
      burstAt = performance.now()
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
    if (now - lastDraw < 18) return
    const dt = Math.min(0.036, lastDraw ? (now - lastDraw) * 0.001 : 0.02)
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

    const t = now * 0.00115
    let burstEnv = 0
    if (burstAt !== null) {
      const elapsed = (now - burstAt) / 1100
      if (elapsed >= 1) burstAt = null
      else burstEnv = Math.sin(elapsed * Math.PI) * (1 - elapsed * 0.5)
    }

    tiltX += ((pointer.active ? pointer.y * 0.34 : 0) - tiltX) * 0.09
    tiltY += ((pointer.active ? pointer.x * 0.34 : 0) - tiltY) * 0.09

    // Synchronized starling murmuration strictly contained inside a spherical / circular tunnel
    const bankPulse = Math.pow(Math.max(0, Math.sin(t * 1.05)), 3)
    const dirFlip = Math.sin(t * 0.48) >= 0 ? 1 : -1

    const cx = W * 0.5
    const cy = H * (options.centerY || 0.5)
    const baseR = Math.min(W, H) * (options.scale || 0.39)
    const focal = 720

    const cosY = Math.cos(tiltY + t * 0.14)
    const sinY = Math.sin(tiltY + t * 0.14)
    const cosX = Math.cos(tiltX)
    const sinX = Math.sin(tiltX)

    for (let b = 0; b < BUCKETS; b++) {
      bx[b].length = 0
      by[b].length = 0
      bSize[b].length = 0
    }

    const maxSpeed = 2.45 + bankPulse * 1.35 + burstEnv * 1.4
    const minSpeed = 0.85

    for (let i = 0; i < count; i++) {
      let x = px[i]
      let y = py[i]
      let z = pz[i]
      let ux = vx[i]
      let uy = vy[i]
      let uz = vz[i]

      // 1. Keep dots in a dynamic swirling spherical tunnel shell (0.62..1.00)
      const rSq = x * x + y * y + z * z + 0.0001
      const r = Math.sqrt(rSq)
      const invR = 1 / r
      const nx = x * invR
      const ny = y * invR
      const nz = z * invR

      const lag = phase[i] * 0.45
      const lt = t - lag

      // Target shell radius breathes gently & snaps on click while staying inside circle <= 1.0
      const targetR = 0.78 + 0.16 * Math.sin(lt * 1.8 + nx * 2.4 - ny * 1.8) - burstEnv * 0.22 * Math.sin(r * 6)
      const radialPull = (targetR - r) * 5.2

      // 2. Synchronized tangential starling vortex + sharp curl waves along the sphere
      const wave = Math.sin(nx * 2.8 + t * 2.5 - lag * 1.6)
      const sw1 = Math.cos(ny * 3.1 - nz * 2.4 + t * 2.8)
      const sw2 = Math.sin(nz * 2.9 + nx * 2.3 - t * 2.4)

      // Tangential swirl axis tilted by cursor + time so the tunnel twists aggressively
      const axisX = Math.sin(lt * 0.9) * 0.45 + (pointer.active ? pointer.y * 0.45 : 0)
      const axisY = 1.0 * dirFlip
      const axisZ = Math.cos(lt * 0.8) * 0.45 + (pointer.active ? pointer.x * 0.45 : 0)

      // Cross product (axis x n) gives pure circular/spherical tangential velocity
      const vxTan = axisY * nz - axisZ * ny
      const vyTan = axisZ * nx - axisX * nz
      const vzTan = axisX * ny - axisY * nx

      const ag = agility[i]
      const forceScale = (2.2 + bankPulse * 2.4 + burstEnv * 1.8) * ag
      const ax = (vxTan * forceScale + sw1 * 0.95 + nx * radialPull)
      const ay = (vyTan * forceScale + wave * 0.95 + ny * radialPull)
      const az = (vzTan * forceScale + sw2 * 0.95 + nz * radialPull)

      ux += ax * dt * 2.8
      uy += ay * dt * 2.8
      uz += az * dt * 2.8

      const spd = Math.sqrt(ux * ux + uy * uy + uz * uz) || 0.001
      if (spd > maxSpeed) {
        const s = maxSpeed / spd
        ux *= s; uy *= s; uz *= s
      } else if (spd < minSpeed) {
        const s = minSpeed / spd
        ux *= s; uy *= s; uz *= s
      }

      x += ux * dt * 0.85
      y += uy * dt * 0.85
      z += uz * dt * 0.85

      // Hard spherical circle boundary clamp (never escape r = 1.0)
      const postRSq = x * x + y * y + z * z
      if (postRSq > 1.0) {
        const inv = 1.0 / Math.sqrt(postRSq)
        x *= inv; y *= inv; z *= inv
        // Reflect radial outward velocity cleanly back along tangent
        const dot = x * ux + y * uy + z * uz
        if (dot > 0) {
          ux -= x * dot * 1.15
          uy -= y * dot * 1.15
          uz -= z * dot * 1.15
        }
      }

      px[i] = x; py[i] = y; pz[i] = z
      vx[i] = ux; vy[i] = uy; vz[i] = uz

      // 3D camera projection
      const wx = x * baseR
      const wy = y * baseR
      const wz = z * baseR
      const x1 = wx * cosY - wz * sinY
      const z1 = wx * sinY + wz * cosY
      const y2 = wy * cosX - z1 * sinX
      const z2 = wy * sinX + z1 * cosX

      const persp = focal / (focal - z2 * 0.6)
      const sx = cx + x1 * persp
      const sy = cy + y2 * persp

      const accelMag = Math.sqrt(ax * ax + ay * ay + az * az)
      const depthNorm = Math.max(0, Math.min(1, (z2 / baseR + 1) * 0.5))
      const orangeSurge = accelMag > 4.6 || (bankPulse > 0.45 && wave > 0.45) || (burstEnv > 0.25 && spd > 1.7)
      const bucket = orangeSurge ? 4 : Math.min(3, Math.floor(depthNorm * 4))

      bx[bucket].push(sx)
      by[bucket].push(sy)
      bSize[bucket].push(depthNorm > 0.62 ? 2.1 : depthNorm > 0.3 ? 1.6 : 1.15)
    }

    const darkPal = [
      'rgba(255,255,255,0.20)',
      'rgba(255,255,255,0.42)',
      'rgba(255,255,255,0.68)',
      'rgba(255,255,255,0.92)',
      'rgba(255,76,0,0.94)',
    ]
    const lightPal = [
      'rgba(19,21,21,0.16)',
      'rgba(19,21,21,0.34)',
      'rgba(19,21,21,0.58)',
      'rgba(19,21,21,0.85)',
      'rgba(255,76,0,0.90)',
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
    pulse: () => { burstAt = performance.now() },
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const heroCanvas = document.getElementById('hero-orb-canvas')
  if (heroCanvas) {
    mountParticleOrb(heroCanvas, { count: 2200, scale: 0.46, centerY: 0.38, isLight: false })
  }

  const sandboxEl = document.getElementById('orb-sandbox')
  const demoCanvas = document.getElementById('demo-orb-canvas')
  let demoOrb = null
  if (demoCanvas && sandboxEl) {
    demoOrb = mountParticleOrb(demoCanvas, {
      count: 3200,
      scale: 0.39,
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
