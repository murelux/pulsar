/**
 * Pure Canvas 2D Chinese ink-wash bamboo & landscape engine (写意水墨山水墨竹).
 *
 * Layered classical scroll composition:
 *   1. Cached ink-wash landscape backdrop (painted once per theme & resize):
 *      - FBM mottled wet-ink wash texture (渗墨宣纸底韵)
 *      - Dark-mode moon behind drifting bamboo / Light-mode subtle corner seal
 *      - Three layered ridge-noise ink mountains (重峦叠嶂) with Cunfa slope
 *        brushstrokes (皴法) and valley cloud belts (云海截山腰)
 *      - Foreground ink scholar rocks (坡石 / 峻石) with moss dots (点苔)
 *   2. Parallax scrolling FBM ink-mist ribbons (流淌水墨烟岚) between far & near layers
 *   3. Multi-depth bamboo groves (远淡、中重、近浓) emerging from the rocks with
 *      tapered cylindrical brush internodes, crab-claw bamboo nodes (蟹爪竹节),
 *      two-tier twigs, and layered "个 / 介 / 分" calligraphic leaf clusters
 *   4. Tiny distant ink geese/birds (远山飞雁) gliding slowly across the peaks
 *   5. Interactive pointer breeze: sways stalks & twigs, shakes loose 3D-tumbling
 *      ink bamboo leaves, and stirs faint dissipating ink-smoke wisps
 *   6. Soft feathered `destination-out` mask protecting `[data-ink-dim]` text areas
 */

export type Density = "sparse" | "medium" | "lush"

export type DimBox = {
  left: number
  top: number
  right: number
  bottom: number
}

export type BambooOptions = {
  theme: "light" | "dark"
  density?: Density
  fps?: number
  maxDpr?: number | (() => number)
  getDimBoxes?: () => DimBox[]
}

export type BambooInstance = {
  canvas: HTMLCanvasElement
  setTheme: (dark: boolean, duration?: number) => void
  breeze: (at?: { x: number; y: number }, strength?: number) => void
  measure: () => void
  sync: () => void
  destroy: () => void
}

type RGB = readonly [number, number, number]

type Palette = {
  /** Deepest burnt ink (焦墨) — foreground nodes, moss dots, sharpest leaves. */
  deep: RGB
  /** Rich ink (浓墨) — primary foreground stalks, rocks & leaves. */
  rich: RGB
  /** Medium ink (重墨) — midground stalks, mountain crests & rock facets. */
  mid: RGB
  /** Pale ink (淡墨) — distant stalks & middle mountains. */
  pale: RGB
  /** Mist / wash ink (清墨) — far peaks, wet wash & drifting smoke. */
  mist: RGB
  /** Paper / moonlight rim highlight (飞白 / 月辉). */
  rim: RGB
  /** Cinnabar red for subtle weathered corner seal in light mode. */
  seal: RGB
  /** Global opacity multiplier for bamboo & birds. */
  inkAlpha: number
  /** Global opacity multiplier for mountains, rocks & mist washes. */
  washAlpha: number
  /** Soft moon glow in dark mode (null in light mode). */
  moonGlow: RGB | null
}

const PALETTES: Record<"light" | "dark", Palette> = {
  light: {
    deep: [22, 21, 18],
    rich: [42, 40, 35],
    mid: [76, 72, 64],
    pale: [118, 113, 102],
    mist: [150, 144, 132],
    rim: [238, 232, 218],
    seal: [181, 56, 42],
    inkAlpha: 0.92,
    washAlpha: 1,
    moonGlow: null,
  },
  dark: {
    deep: [228, 224, 214],
    rich: [192, 188, 178],
    mid: [142, 140, 132],
    pale: [96, 98, 92],
    mist: [68, 72, 68],
    rim: [246, 242, 232],
    seal: [216, 100, 82],
    inkAlpha: 0.82,
    washAlpha: 0.95,
    moonGlow: [228, 232, 220],
  },
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const easeInOutSine = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * t)

function mixRgb(a: RGB, b: RGB, t: number): [number, number, number] {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ]
}

function rgba(c: RGB | number[], a = 1): string {
  return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${+a.toFixed(3)})`
}

/** Deterministic PRNG (Mulberry32). */
function mulberry32(seed: number) {
  let s = seed | 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Fast deterministic 2D hash for value noise & FBM ink clouds. */
function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)
  n = (n ^ (n >>> 13)) | 0
  n = Math.imul(n, 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

function valueNoise2(x: number, y: number, seed: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const a = hash2(ix, iy, seed)
  const b = hash2(ix + 1, iy, seed)
  const c = hash2(ix, iy + 1, seed)
  const d = hash2(ix + 1, iy + 1, seed)
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy)
}

function fbm2(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0
  let amp = 0.5
  let freq = 1
  let norm = 0
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2(x * freq, y * freq, seed + i * 31) * amp
    norm += amp
    amp *= 0.5
    freq *= 2.04
  }
  return sum / norm
}

/** Ridged 1D FBM for authentic Guilin/Song ink mountain silhouettes. */
function ridgeNoise1(x: number, seed: number, octaves = 4): number {
  let sum = 0
  let amp = 0.55
  let freq = 1
  let norm = 0
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise2(x * freq, i * 3.7, seed + i * 19)
    // Fold into sharp yet organic peaks
    const r = 1 - Math.abs(n * 2 - 1)
    sum += r * r * amp
    norm += amp
    amp *= 0.48
    freq *= 2.15
  }
  return sum / norm
}

type LeafSpec = {
  angle: number
  len: number
  wid: number
  bend: number
  shade: number
  alpha: number
  ox: number
  oy: number
}

type LeafCluster = {
  t: number
  angle: number
  leaves: LeafSpec[]
  flutter: number
  flutterVel: number
  wx: number
  wy: number
  cooldownUntil: number
  phase: number
}

type Twig = {
  nodeIndex: number
  side: -1 | 1
  angle: number
  length: number
  curve: number
  width: number
  /** Optional sub-fork branching off this twig for lush realistic canopy. */
  fork?: {
    t: number
    angle: number
    length: number
    curve: number
    cluster: LeafCluster
  }
  clusters: LeafCluster[]
  sway: number
  swayVel: number
  phase: number
}

type StalkSegment = {
  len: number
  wBottom: number
  wTop: number
  bend: number
}

type BambooStalk = {
  layer: 0 | 1 | 2
  x: number
  y: number
  baseAngle: number
  hanging?: boolean
  segments: StalkSegment[]
  twigs: Twig[]
  alpha: number
  richness: number
  sway: number
  swayVel: number
  flex: number
  phase: number
  midX: number
  midY: number
  tipX: number
  tipY: number
}

type FallingLeaf = {
  x: number
  y: number
  vx: number
  vy: number
  len: number
  wid: number
  bend: number
  rot: number
  rotVel: number
  flip: number
  flipVel: number
  shade: number
  alpha: number
  age: number
  life: number
  swayPhase: number
  swayAmp: number
}

type SmokeWisp = {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  maxR: number
  age: number
  life: number
  alpha: number
}

type InkBird = {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  wingPhase: number
  wingSpeed: number
  alpha: number
}

function blendPalette(a: Palette, b: Palette, t: number): Palette {
  return {
    deep: mixRgb(a.deep, b.deep, t),
    rich: mixRgb(a.rich, b.rich, t),
    mid: mixRgb(a.mid, b.mid, t),
    pale: mixRgb(a.pale, b.pale, t),
    mist: mixRgb(a.mist, b.mist, t),
    rim: mixRgb(a.rim, b.rim, t),
    seal: mixRgb(a.seal, b.seal, t),
    inkAlpha: lerp(a.inkAlpha, b.inkAlpha, t),
    washAlpha: lerp(a.washAlpha, b.washAlpha, t),
    moonGlow: t < 0.5 ? a.moonGlow : b.moonGlow,
  }
}

function inkTone(pal: Palette, shade: number): RGB {
  if (shade <= 0.25) return mixRgb(pal.mist, pal.pale, shade / 0.25)
  if (shade <= 0.55) return mixRgb(pal.pale, pal.mid, (shade - 0.25) / 0.3)
  if (shade <= 0.82) return mixRgb(pal.mid, pal.rich, (shade - 0.55) / 0.27)
  return mixRgb(pal.rich, pal.deep, (shade - 0.82) / 0.18)
}

/**
 * Draw one authentic calligraphic bamboo leaf (撇叶):
 * narrow ink-dipped stem -> full tapered belly -> razor-sharp sweeping flick tip.
 */
function drawInkLeaf(
  ctx: CanvasRenderingContext2D,
  len: number,
  wid: number,
  bend: number,
  flipScale = 1,
) {
  const w = wid * clamp(Math.abs(flipScale), 0.16, 1)
  const dir = flipScale >= 0 ? 1 : -1
  const tipX = len
  const tipY = bend * len * 0.28 * dir

  const u1x = len * 0.14
  const u1y = -w * 0.64 + bend * len * 0.04 * dir
  const u2x = len * 0.45
  const u2y = -w * 0.46 + bend * len * 0.14 * dir

  const l1x = len * 0.43
  const l1y = w * 0.54 + bend * len * 0.2 * dir
  const l2x = len * 0.12
  const l2y = w * 0.46 + bend * len * 0.05 * dir

  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.bezierCurveTo(u1x, u1y, u2x, u2y, tipX, tipY)
  ctx.bezierCurveTo(l1x, l1y, l2x, l2y, 0, 0)
  ctx.closePath()
  ctx.fill()
}

/** Create a traditional "个" / "介" / "分" / "惊雁" cluster of bamboo leaves. */
function makeCluster(rand: () => number, scale: number, baseShade: number, isTip: boolean): LeafSpec[] {
  const count = isTip ? (rand() < 0.45 ? 4 : 5) : (rand() < 0.4 ? 3 : 4)
  const leaves: LeafSpec[] = []
  const spread = count === 3 ? 0.96 : count === 4 ? 1.24 : 1.44

  for (let i = 0; i < count; i++) {
    const frac = i / (count - 1) - 0.5
    const angle = frac * spread + (rand() - 0.5) * 0.18
    const prominence = 1 - Math.abs(frac) * 0.38
    const len = scale * (31 + rand() * 22) * prominence
    const wid = len * (0.145 + rand() * 0.045)
    const bend = frac * 0.52 + 0.36 + (rand() - 0.5) * 0.34
    const shade = clamp(baseShade + (0.22 - Math.abs(frac) * 0.36) + (rand() - 0.5) * 0.14, 0.1, 1)
    const alpha = 0.62 + prominence * 0.34
    leaves.push({
      angle,
      len,
      wid,
      bend,
      shade,
      alpha,
      ox: (rand() - 0.5) * 2.5,
      oy: (rand() - 0.5) * 2.5,
    })
  }
  return leaves
}

/** Generate a seamlessly tileable horizontal FBM ink-mist ribbon canvas. */
function buildMistRibbon(width: number, height: number, tone: RGB, alphaScale: number, seed: number): HTMLCanvasElement {
  const mw = Math.max(96, Math.min(220, Math.round(width / 6)))
  const mh = Math.max(32, Math.min(84, Math.round(height / 5)))
  const c = document.createElement("canvas")
  c.width = mw
  c.height = mh
  const g = c.getContext("2d")
  if (!g) return c

  const img = g.createImageData(mw, mh)
  const d = img.data
  const r = tone[0]
  const gr = tone[1]
  const b = tone[2]

  for (let y = 0; y < mh; y++) {
    const ny = y / (mh - 1)
    // Soft bell envelope vertically so top and bottom dissolve seamlessly
    const vEnv = Math.sin(ny * Math.PI)
    const vFade = vEnv * vEnv
    for (let x = 0; x < mw; x++) {
      // Seamless horizontal wrap using circle projection in 2D noise space
      const theta = (x / mw) * Math.PI * 2
      const nx = Math.cos(theta) * 1.45 + 3.2
      const nz = Math.sin(theta) * 1.45 + 3.2
      const n1 = fbm2(nx, ny * 2.6 + nz * 0.35, seed, 4)
      const n2 = fbm2(nx * 1.9 + 5.1, ny * 3.8 - nz * 0.4, seed + 77, 3)
      const density = clamp((n1 * 0.65 + n2 * 0.35 - 0.34) * 2.2, 0, 1)
      const a = Math.round(density * vFade * alphaScale * 255)
      const idx = (y * mw + x) * 4
      d[idx] = r
      d[idx + 1] = gr
      d[idx + 2] = b
      d[idx + 3] = a
    }
  }
  g.putImageData(img, 0, 0)
  return c
}

export function mountBamboo(canvas: HTMLCanvasElement, opts: BambooOptions): BambooInstance {
  const maybeCtx = canvas.getContext("2d")
  if (!maybeCtx) {
    return {
      canvas,
      setTheme() {},
      breeze() {},
      measure() {},
      sync() {},
      destroy() {},
    }
  }
  const ctx: CanvasRenderingContext2D = maybeCtx

  const density: Density = opts.density ?? "medium"
  const targetFps = opts.fps ?? 30
  const frameInterval = targetFps > 0 ? 1000 / targetFps : 0
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)")

  let isDark = opts.theme === "dark"
  let currentPal: Palette = PALETTES[isDark ? "dark" : "light"]
  let themeTrans: { from: Palette; to: Palette; start: number; duration: number } | null = null

  let W = 0
  let H = 0
  let dpr = 1
  let stalks: BambooStalk[] = []
  let fallingLeaves: FallingLeaf[] = []
  let smokeWisps: SmokeWisp[] = []
  let birds: InkBird[] = []
  let dimBoxes: DimBox[] = []
  let dimMaskCanvas: HTMLCanvasElement | null = null

  // Cached static layers per theme key
  let backdropCache: Partial<Record<"light" | "dark", HTMLCanvasElement>> = {}
  let mistCache: Partial<Record<"light" | "dark", { far: HTMLCanvasElement; near: HTMLCanvasElement }>> = {}
  let noisePattern: CanvasPattern | null = null

  const ptr = {
    x: -9999,
    y: -9999,
    vx: 0,
    vy: 0,
    active: false,
    lastTime: 0,
    lastSmokeTime: 0,
  }

  let simTime = 0
  let nextAmbientLeaf = 2.6
  let nextBirdFlock = 4.5
  let destroyed = false
  let visible = true
  let rafId = 0
  let lastFrameMs = 0
  let lastDrawMs = 0

  const baseSeed = 20260417

  function readDpr() {
    const cap = typeof opts.maxDpr === "function" ? opts.maxDpr() : (opts.maxDpr ?? 2)
    return Math.min(cap, window.devicePixelRatio || 1)
  }

  function ensureNoisePattern() {
    if (noisePattern) return noisePattern
    const tile = document.createElement("canvas")
    tile.width = 96
    tile.height = 96
    const tctx = tile.getContext("2d")
    if (!tctx) return null
    const img = tctx.createImageData(96, 96)
    const d = img.data
    const r = mulberry32(99173)
    for (let i = 0; i < d.length; i += 4) {
      const v = r() < 0.5 ? 0 : 255
      d[i] = v
      d[i + 1] = v
      d[i + 2] = v
      d[i + 3] = (r() * 6) | 0
    }
    tctx.putImageData(img, 0, 0)
    noisePattern = ctx.createPattern(tile, "repeat")
    return noisePattern
  }

  function ensureMist(key: "light" | "dark") {
    if (mistCache[key]) return mistCache[key]!
    const pal = PALETTES[key]
    const entry = {
      far: buildMistRibbon(W, H * 0.45, pal.mist, key === "dark" ? 0.22 : 0.19, baseSeed + 301),
      near: buildMistRibbon(W, H * 0.35, pal.pale, key === "dark" ? 0.16 : 0.15, baseSeed + 607),
    }
    mistCache[key] = entry
    return entry
  }

  /** Draw a painterly faceted Chinese ink scholar rock (坡石 / 峻石) with Cunfa strokes and moss dots. */
  function drawInkRock(
    b: CanvasRenderingContext2D,
    rand: () => number,
    pal: Palette,
    cx: number,
    baseY: number,
    rw: number,
    rh: number,
    lean: number,
    alpha: number,
  ) {
    // Organic faceted rock polygon (7-9 control vertices)
    const pts: [number, number][] = [
      [cx - rw * 0.56, baseY + 12],
      [cx - rw * (0.48 - lean * 0.08), baseY - rh * (0.42 + rand() * 0.14)],
      [cx - rw * (0.24 - lean * 0.12), baseY - rh * (0.88 + rand() * 0.14)],
      [cx + rw * (0.04 + lean * 0.14), baseY - rh * (0.98 + rand() * 0.1)],
      [cx + rw * (0.28 + lean * 0.1), baseY - rh * (0.76 + rand() * 0.14)],
      [cx + rw * 0.48, baseY - rh * (0.38 + rand() * 0.12)],
      [cx + rw * 0.6, baseY + 12],
    ]

    b.save()
    b.beginPath()
    b.moveTo(pts[0][0], pts[0][1])
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1]
      const cur = pts[i]
      const mx = (prev[0] + cur[0]) * 0.5 + (rand() - 0.5) * rw * 0.04
      const my = (prev[1] + cur[1]) * 0.5 + (rand() - 0.5) * rh * 0.04
      b.quadraticCurveTo(mx, my, cur[0], cur[1])
    }
    b.closePath()

    // Wet ink wash fill: deeper along the upper-shadow crest, softening toward the base
    const grad = b.createLinearGradient(cx - rw * 0.25, baseY - rh, cx + rw * 0.3, baseY + 10)
    grad.addColorStop(0, rgba(pal.rich, alpha * 0.55 * pal.washAlpha))
    grad.addColorStop(0.45, rgba(pal.mid, alpha * 0.34 * pal.washAlpha))
    grad.addColorStop(0.82, rgba(pal.pale, alpha * 0.14 * pal.washAlpha))
    grad.addColorStop(1, rgba(pal.mist, 0))
    b.fillStyle = grad
    b.fill()

    // Clip inside the rock to paint traditional axe-cut / hemp-fiber Cunfa brushstrokes (皴笔)
    b.save()
    b.clip()
    const strokes = 11
    for (let i = 0; i < strokes; i++) {
      const fx = cx + (rand() - 0.5) * rw * 0.78
      const fy = baseY - rh * (0.22 + rand() * 0.68)
      const slen = rh * (0.25 + rand() * 0.4)
      const sang = 1.15 + lean * 0.28 + (rand() - 0.5) * 0.32
      b.strokeStyle = rgba(pal.rich, alpha * (0.14 + rand() * 0.2) * pal.washAlpha)
      b.lineWidth = 1 + rand() * 2.2
      b.lineCap = "round"
      b.beginPath()
      b.moveTo(fx, fy)
      b.quadraticCurveTo(
        fx + Math.cos(sang) * slen * 0.5 + (rand() - 0.5) * 6,
        fy + Math.sin(sang) * slen * 0.5,
        fx + Math.cos(sang) * slen,
        fy + Math.sin(sang) * slen,
      )
      b.stroke()
    }
    b.restore()

    // Expressive broken calligraphic outline along the top ridges
    b.strokeStyle = rgba(pal.deep, alpha * 0.52 * pal.washAlpha)
    b.lineWidth = 1.6
    b.lineCap = "round"
    b.beginPath()
    b.moveTo(pts[1][0], pts[1][1])
    for (let i = 2; i <= 5; i++) {
      const prev = pts[i - 1]
      const cur = pts[i]
      b.quadraticCurveTo((prev[0] + cur[0]) * 0.5, (prev[1] + cur[1]) * 0.5 - 2, cur[0], cur[1])
    }
    b.stroke()

    // Traditional ink moss dots (点苔) scattered along upper rock crevices
    const mossCount = 7 + Math.floor(rand() * 6)
    for (let i = 0; i < mossCount; i++) {
      const idx = 1 + Math.floor(rand() * 4)
      const [px, py] = pts[idx]
      const mx = px + (rand() - 0.5) * rw * 0.22
      const my = py + (rand() - 0.35) * rh * 0.22
      b.save()
      b.translate(mx, my)
      b.rotate((rand() - 0.5) * 1.2)
      b.fillStyle = rgba(pal.deep, alpha * (0.48 + rand() * 0.35) * pal.washAlpha)
      b.beginPath()
      b.ellipse(0, 0, 2.2 + rand() * 2.6, 1.3 + rand() * 1.4, 0, 0, Math.PI * 2)
      b.fill()
      b.restore()
    }

    b.restore()
  }

  /** Build the rich static ink-wash landscape backdrop (mountains, wash texture, rocks, moon). */
  function buildBackdrop(key: "light" | "dark"): HTMLCanvasElement {
    const pal = PALETTES[key]
    const c = document.createElement("canvas")
    c.width = Math.max(1, canvas.width)
    c.height = Math.max(1, canvas.height)
    const b = c.getContext("2d")
    if (!b) return c
    b.scale(dpr, dpr)

    const r = mulberry32(baseSeed + 17)
    const narrow = W < 640

    // 1. Mottled wet-ink Xuan paper wash (FBM watercolor blotches — genuine sumi-e atmosphere)
    const washW = Math.max(80, Math.min(180, Math.round(W / 8)))
    const washH = Math.max(48, Math.min(110, Math.round(H / 6)))
    const wc = document.createElement("canvas")
    wc.width = washW
    wc.height = washH
    const wctx = wc.getContext("2d")
    if (wctx) {
      const img = wctx.createImageData(washW, washH)
      const d = img.data
      for (let py = 0; py < washH; py++) {
        const ny = py / (washH - 1)
        for (let px = 0; px < washW; px++) {
          const nx = px / (washW - 1)
          const n = fbm2(nx * 3.4 + 1.3, ny * 2.4 + 0.7, baseSeed + 53, 4)
          // Concentrate wet ink blooms across the open right painting stage & lower mountain horizon
          const rightBloom = Math.exp(-(((nx - 0.84) / 0.28) ** 2 + ((ny - 0.45) / 0.48) ** 2))
          const leftBloom = narrow ? 0 : Math.exp(-(((nx - 0.05) / 0.14) ** 2 + ((ny - 0.25) / 0.3) ** 2)) * 0.5
          const horizonBloom = Math.exp(-(((ny - 0.84) / 0.24) ** 2)) * 0.58
          const mask = clamp(rightBloom + leftBloom + horizonBloom, 0, 1.2)
          const inkAmt = clamp((n - 0.28) * 1.85, 0, 1) * mask
          const tone = inkAmt > 0.48 ? pal.pale : pal.mist
          const idx = (py * washW + px) * 4
          d[idx] = tone[0]
          d[idx + 1] = tone[1]
          d[idx + 2] = tone[2]
          d[idx + 3] = Math.round(inkAmt * (key === "dark" ? 44 : 48) * pal.washAlpha)
        }
      }
      wctx.putImageData(img, 0, 0)
      b.drawImage(wc, 0, 0, W, H)
    }

    // 2. Dark mode: unobstructed serene pale moon behind the right bamboo grove (月夜清竹)
    if (pal.moonGlow) {
      const mx = W * (narrow ? 0.78 : 0.79)
      const my = H * (narrow ? 0.18 : 0.27)
      const moonR = clamp(Math.min(W, H) * 0.105, 30, 50)
      // Wide ethereal moonlight halo
      const halo = b.createRadialGradient(mx, my, moonR * 0.55, mx, my, moonR * 6.8)
      halo.addColorStop(0, rgba(pal.moonGlow, 0.21))
      halo.addColorStop(0.3, rgba(pal.moonGlow, 0.09))
      halo.addColorStop(0.68, rgba(pal.moonGlow, 0.025))
      halo.addColorStop(1, rgba(pal.moonGlow, 0))
      b.fillStyle = halo
      b.fillRect(0, 0, W, H)

      // Soft veiled moon disc framed cleanly behind bamboo leaves
      const disc = b.createRadialGradient(mx - moonR * 0.14, my - moonR * 0.1, moonR * 0.14, mx, my, moonR * 1.15)
      disc.addColorStop(0, rgba(pal.moonGlow, 0.34))
      disc.addColorStop(0.7, rgba(pal.moonGlow, 0.22))
      disc.addColorStop(0.92, rgba(pal.moonGlow, 0.07))
      disc.addColorStop(1, rgba(pal.moonGlow, 0))
      b.fillStyle = disc
      b.beginPath()
      b.arc(mx, my, moonR * 1.15, 0, Math.PI * 2)
      b.fill()
    }

    // 3. Three layered ridge-noise ink mountains (重峦叠嶂 + 皴法笔触 + 留白云带)
    const drawMountainLayer = (cfg: {
      baseY: number
      peakAmp: number
      freq: number
      seedOffset: number
      topAlpha: number
      bodyTone: RGB
      crestTone: RGB
      fadeDepth: number
      cunfaCount: number
      mossCount: number
      centerDip: number
    }) => {
      b.save()
      const step = Math.max(5, Math.round(W / 180))
      const pts: [number, number][] = []
      let minY = H

      for (let x = 0; x <= W + step; x += step) {
        const nx = x / Math.max(W, 1)
        // Frame composition: majestic peaks on left & right flanks, gentler valley in the center for overview text
        const valley = 1 - cfg.centerDip * Math.exp(-(((nx - 0.38) / 0.28) ** 2))
        const rVal = ridgeNoise1(nx * cfg.freq + cfg.seedOffset * 0.13, baseSeed + cfg.seedOffset, 4)
        const swell = 0.65 + 0.35 * Math.sin(nx * Math.PI * 2.1 + cfg.seedOffset)
        const y = cfg.baseY - rVal * swell * valley * cfg.peakAmp
        if (y < minY) minY = y
        pts.push([x, y])
      }

      // Main ink-wash mountain body: dark near peaks, dissolving cleanly into valley mist (留白云海)
      b.beginPath()
      b.moveTo(0, H)
      for (const [x, y] of pts) b.lineTo(x, y)
      b.lineTo(W, H)
      b.closePath()

      const grad = b.createLinearGradient(0, minY, 0, Math.min(H, cfg.baseY + cfg.fadeDepth))
      grad.addColorStop(0, rgba(cfg.bodyTone, cfg.topAlpha * pal.washAlpha))
      grad.addColorStop(0.28, rgba(cfg.bodyTone, cfg.topAlpha * 0.62 * pal.washAlpha))
      grad.addColorStop(0.62, rgba(cfg.bodyTone, cfg.topAlpha * 0.2 * pal.washAlpha))
      grad.addColorStop(1, rgba(cfg.bodyTone, 0))
      b.fillStyle = grad
      b.fill()

      // Painterly Cunfa (皴法) shadow brushstrokes cascading down mountain flanks
      if (cfg.cunfaCount > 0) {
        b.save()
        b.clip()
        for (let i = 0; i < cfg.cunfaCount; i++) {
          const pi = Math.floor(r() * (pts.length - 2)) + 1
          const [px, py] = pts[pi]
          const slope = pts[pi + 1][1] - pts[pi - 1][1]
          const len = cfg.peakAmp * (0.28 + r() * 0.45)
          const dir = slope >= 0 ? 1 : -1
          const ang = Math.PI * 0.5 + dir * (0.22 + r() * 0.42)
          b.strokeStyle = rgba(cfg.crestTone, cfg.topAlpha * (0.26 + r() * 0.24) * pal.washAlpha)
          b.lineWidth = 0.9 + r() * 1.9
          b.lineCap = "round"
          b.beginPath()
          b.moveTo(px, py + r() * 6)
          b.quadraticCurveTo(
            px + Math.cos(ang) * len * 0.5 + dir * 6,
            py + Math.sin(ang) * len * 0.5,
            px + Math.cos(ang) * len,
            py + Math.sin(ang) * len,
          )
          b.stroke()
        }
        b.restore()
      }

      // Expressive ink ridge line (山脊浓墨线)
      b.beginPath()
      for (let i = 0; i < pts.length; i++) {
        const [x, y] = pts[i]
        if (i === 0) b.moveTo(x, y)
        else b.lineTo(x, y)
      }
      b.strokeStyle = rgba(cfg.crestTone, cfg.topAlpha * 0.72 * pal.washAlpha)
      b.lineWidth = 1.4
      b.stroke()

      // Distant hill moss dots (远山点苔)
      for (let i = 0; i < cfg.mossCount; i++) {
        const pi = Math.floor(r() * pts.length)
        const [px, py] = pts[pi]
        b.fillStyle = rgba(cfg.crestTone, cfg.topAlpha * (0.65 + r() * 0.35) * pal.washAlpha)
        b.beginPath()
        b.ellipse(px + (r() - 0.5) * 6, py + 2 + r() * 10, 1.8 + r() * 2, 1.1 + r() * 1.1, (r() - 0.5) * 0.8, 0, Math.PI * 2)
        b.fill()
      }

      b.restore()
    }

    // Far pale peak chain (远山如黛 — gracefully visible across the open sky)
    drawMountainLayer({
      baseY: H * 0.65,
      peakAmp: H * 0.27,
      freq: 2.8,
      seedOffset: 101,
      topAlpha: 0.15,
      bodyTone: pal.mist,
      crestTone: pal.pale,
      fadeDepth: H * 0.26,
      cunfaCount: 20,
      mossCount: 0,
      centerDip: 0.22,
    })

    // Midground layered mountain range (中景云山)
    drawMountainLayer({
      baseY: H * 0.78,
      peakAmp: H * 0.21,
      freq: 3.6,
      seedOffset: 233,
      topAlpha: 0.21,
      bodyTone: pal.pale,
      crestTone: pal.mid,
      fadeDepth: H * 0.2,
      cunfaCount: 28,
      mossCount: 14,
      centerDip: 0.34,
    })

    // Near ink foothills (近坡重墨)
    drawMountainLayer({
      baseY: H * 0.91,
      peakAmp: H * 0.115,
      freq: 4.6,
      seedOffset: 419,
      topAlpha: 0.24,
      bodyTone: pal.mid,
      crestTone: pal.rich,
      fadeDepth: H * 0.11,
      cunfaCount: 22,
      mossCount: 18,
      centerDip: 0.58,
    })

    // 4. Ink Scholar Rocks anchoring the sprawling right bamboo grove (无石不竹 — 群石压脚)
    const rockScale = narrow ? 0.68 : clamp(W / 1440, 0.82, 1.18)
    // Right multi-tiered rock cluster spanning cleanly beneath the open-scroll bamboo
    drawInkRock(b, r, pal, W * (narrow ? 0.88 : 0.875), H * 0.99, 250 * rockScale, 108 * rockScale, -0.35, 0.9)
    drawInkRock(b, r, pal, W * (narrow ? 0.98 : 0.965), H * 0.99, 190 * rockScale, 146 * rockScale, -0.48, 0.96)
    if (!narrow) {
      drawInkRock(b, r, pal, W * 0.765, H * 1.0, 175 * rockScale, 66 * rockScale, -0.22, 0.66)
      drawInkRock(b, r, pal, W * 0.675, H * 1.01, 120 * rockScale, 38 * rockScale, -0.12, 0.42)
      // Left companion ink rock tucked neatly along the far-left edge so 今日流量 stays crisp
      drawInkRock(b, r, pal, W * 0.012, H * 1.0, 125 * rockScale, 64 * rockScale, 0.3, 0.68)
    }

    // 5. Subtle anti-banding dither
    const pat = ensureNoisePattern()
    if (pat) {
      b.save()
      b.setTransform(1, 0, 0, 1, 0, 0)
      b.fillStyle = pat
      b.fillRect(0, 0, c.width, c.height)
      b.restore()
    }

    return c
  }

  /** Build a single bamboo stalk with organic segments, crab-claw nodes, 2-tier twigs, and leaf clusters. */
  function createStalk(
    rand: () => number,
    cfg: {
      layer: 0 | 1 | 2
      x: number
      y: number
      height: number
      baseWidth: number
      baseAngle: number
      leanCurve: number
      alpha: number
      richness: number
      leafScale: number
      twigBias?: -1 | 0 | 1
      hanging?: boolean
    },
  ): BambooStalk {
    const segCount = cfg.hanging ? 3 + Math.floor(rand() * 2) : 5 + Math.floor(rand() * 3)
    const segments: StalkSegment[] = []
    let remaining = cfg.height
    for (let i = 0; i < segCount; i++) {
      const frac = i / segCount
      const weight = 0.74 + Math.sin(frac * Math.PI * 0.85 + 0.22) * 0.46
      const segLen = (remaining / (segCount - i)) * clamp(weight * (0.88 + rand() * 0.24), 0.7, 1.26)
      remaining = Math.max(20, remaining - segLen)
      const wBottom = cfg.baseWidth * Math.pow(1 - frac * 0.58, 0.9)
      const wTop = cfg.baseWidth * Math.pow(1 - ((i + 1) / segCount) * 0.58, 0.9)
      const bend = cfg.leanCurve * (0.042 + frac * 0.092) + (rand() - 0.5) * 0.024
      segments.push({ len: segLen, wBottom, wTop, bend })
    }

    const twigs: Twig[] = []
    const startNode = cfg.hanging ? 0 : Math.max(1, Math.floor(segCount * 0.28))
    let lastSide: -1 | 1 = cfg.twigBias === -1 ? -1 : cfg.twigBias === 1 ? 1 : (rand() < 0.5 ? -1 : 1)

    for (let n = startNode; n < segCount; n++) {
      const isTop = n === segCount - 1
      const twigsAtNode = isTop ? 2 : (rand() < 0.62 ? 1 : 2)
      for (let k = 0; k < twigsAtNode; k++) {
        const side: -1 | 1 =
          cfg.twigBias && rand() < 0.72
            ? cfg.twigBias
            : (k === 0 ? lastSide : (lastSide === 1 ? -1 : 1))
        lastSide = side === 1 ? -1 : 1

        const heightFrac = (n + 1) / segCount
        const twigLen = cfg.leafScale * (52 + rand() * 48) * (0.76 + heightFrac * 0.44)
        const angle = side * (0.4 + rand() * 0.46)
        const curve = side * (0.28 + rand() * 0.38) + (cfg.hanging ? 0.26 : 0.16)
        const width = Math.max(1.05, cfg.baseWidth * 0.21 * (1 - heightFrac * 0.24))

        const clusters: LeafCluster[] = []
        const clusterCount = isTop ? 2 : (rand() < 0.65 ? 2 : 1)
        for (let c = 0; c < clusterCount; c++) {
          const ct = clusterCount === 1 ? 0.86 : (c === 0 ? 0.48 + rand() * 0.14 : 0.95)
          const cAngle = side * (0.2 + rand() * 0.34) + 0.38
          clusters.push({
            t: ct,
            angle: cAngle,
            leaves: makeCluster(rand, cfg.leafScale * (0.86 + ct * 0.24), cfg.richness, ct > 0.8),
            flutter: 0,
            flutterVel: 0,
            wx: cfg.x,
            wy: cfg.y,
            cooldownUntil: 0,
            phase: rand() * Math.PI * 2,
          })
        }

        // Secondary delicate fork on larger foreground/midground twigs
        let fork: Twig["fork"]
        if (cfg.layer >= 1 && !cfg.hanging && rand() < 0.58) {
          const forkSide = side * (rand() < 0.65 ? 1 : -1)
          fork = {
            t: 0.42 + rand() * 0.2,
            angle: forkSide * (0.36 + rand() * 0.35),
            length: twigLen * (0.45 + rand() * 0.2),
            curve: forkSide * (0.22 + rand() * 0.25) + 0.18,
            cluster: {
              t: 0.94,
              angle: forkSide * 0.26 + 0.42,
              leaves: makeCluster(rand, cfg.leafScale * 0.84, clamp(cfg.richness - 0.12, 0.2, 1), false),
              flutter: 0,
              flutterVel: 0,
              wx: cfg.x,
              wy: cfg.y,
              cooldownUntil: 0,
              phase: rand() * Math.PI * 2,
            },
          }
        }

        twigs.push({
          nodeIndex: n,
          side,
          angle,
          length: twigLen,
          curve,
          width,
          fork,
          clusters,
          sway: 0,
          swayVel: 0,
          phase: rand() * Math.PI * 2,
        })
      }
    }

    return {
      layer: cfg.layer,
      x: cfg.x,
      y: cfg.y,
      baseAngle: cfg.baseAngle,
      hanging: cfg.hanging,
      segments,
      twigs,
      alpha: cfg.alpha,
      richness: cfg.richness,
      sway: 0,
      swayVel: 0,
      flex: cfg.layer === 2 ? 0.95 : cfg.layer === 1 ? 1.15 : 1.32,
      phase: rand() * Math.PI * 2,
      midX: cfg.x,
      midY: cfg.y - cfg.height * 0.5,
      tipX: cfg.x,
      tipY: cfg.y - cfg.height,
    }
  }

  /** Compose multi-layered ink bamboo groves and distant ink birds. */
  function buildScene() {
    const r = mulberry32(baseSeed)
    const narrow = W < 640
    const compact = W < 1024
    const unit = clamp(Math.min(W * 0.001, H * 0.0021), 0.74, 1.2)
    const scale = narrow ? 0.78 : unit

    const list: BambooStalk[] = []
    const isSparse = density === "sparse"
    const isLush = density === "lush"

    // --- 1. Far Misty Bamboo Grove (远景烟中竹林 — 舒展铺开在右侧山岚之间) ---
    const farSpots = narrow
      ? [0.7, 0.84, 0.94]
      : [0.66, 0.73, 0.81, 0.91, 0.6, 0.06]
    const farCount = isSparse ? 3 : narrow ? 3 : (isLush ? 6 : 5)
    for (let i = 0; i < farCount; i++) {
      const rx = farSpots[i % farSpots.length] + (r() - 0.5) * 0.022
      const lean = rx > 0.5 ? -1 : 1
      list.push(
        createStalk(r, {
          layer: 0,
          x: W * rx,
          y: H * (0.98 + r() * 0.05),
          height: H * (0.64 + r() * 0.32),
          baseWidth: (5.4 + r() * 2.2) * scale,
          baseAngle: -Math.PI / 2 + lean * (0.04 + r() * 0.09),
          leanCurve: lean * (0.5 + r() * 0.45),
          alpha: 0.23 + r() * 0.11,
          richness: 0.28 + r() * 0.15,
          leafScale: scale * 0.88,
          twigBias: lean < 0 ? -1 : 1,
        }),
      )
    }

    // --- 2. Sprawling Right Hero Bamboo Grove (右侧无遮挡竹石主画境 — 疏密交错) ---
    // Midground tall bamboo arching gracefully into the open right sky
    list.push(
      createStalk(r, {
        layer: 1,
        x: W * (narrow ? 0.88 : compact ? 0.85 : 0.785),
        y: H * 1.02,
        height: H * (narrow ? 0.68 : 0.88),
        baseWidth: (8.0 + r() * 1.6) * scale,
        baseAngle: -Math.PI / 2 - 0.14,
        leanCurve: -0.78,
        alpha: 0.56,
        richness: 0.62,
        leafScale: scale * 1.02,
        twigBias: -1,
      }),
    )

    // Midground inner companion rising behind the sloping stone
    if (!isSparse && !narrow) {
      list.push(
        createStalk(r, {
          layer: 1,
          x: W * 0.735,
          y: H * 1.03,
          height: H * 0.66,
          baseWidth: 6.2 * scale,
          baseAngle: -Math.PI / 2 - 0.04,
          leanCurve: -0.45,
          alpha: 0.4,
          richness: 0.5,
          leafScale: scale * 0.9,
          twigBias: -1,
        }),
      )
    }

    // Primary foreground hero bamboo rising boldly from the main right scholar rock
    list.push(
      createStalk(r, {
        layer: 2,
        x: W * (narrow ? 0.95 : 0.905),
        y: H * 1.01,
        height: H * (narrow ? 0.82 : 0.98),
        baseWidth: (11.8 + r() * 1.8) * scale,
        baseAngle: -Math.PI / 2 - 0.08,
        leanCurve: -0.68,
        alpha: 0.9,
        richness: 0.94,
        leafScale: scale * 1.18,
        twigBias: -1,
      }),
    )

    // Secondary foreground crossing stalk ("交叉破势") sweeping across the hero culm
    if (!isSparse) {
      list.push(
        createStalk(r, {
          layer: 2,
          x: W * (narrow ? 0.83 : 0.968),
          y: H * 1.02,
          height: H * (narrow ? 0.52 : 0.76),
          baseWidth: (7.8 + r() * 1.4) * scale,
          baseAngle: -Math.PI / 2 - (narrow ? 0.05 : 0.25),
          leanCurve: -0.78,
          alpha: 0.8,
          richness: 0.84,
          leafScale: scale * 1.02,
          twigBias: -1,
        }),
      )
    }

    // Young graceful foreground shoot emerging upright from the lower-right rock crevice
    if (!narrow && !isSparse) {
      list.push(
        createStalk(r, {
          layer: 2,
          x: W * 0.845,
          y: H * 1.03,
          height: H * (isLush ? 0.62 : 0.52),
          baseWidth: 5.8 * scale,
          baseAngle: -Math.PI / 2 + 0.07,
          leanCurve: -0.4,
          alpha: 0.76,
          richness: 0.84,
          leafScale: scale * 0.92,
          twigBias: -1,
        }),
      )
    }

    // --- 3. Left Framing Bamboo & Overhanging Branch (左侧崖竹与探枝 — 彻底避让总览文字) ---
    if (!narrow) {
      // Midground slender bamboo tucked neatly along the far-left edge
      list.push(
        createStalk(r, {
          layer: 1,
          x: W * 0.008,
          y: H * 1.02,
          height: H * (isSparse ? 0.58 : 0.72),
          baseWidth: (6.2 + r() * 1.1) * scale,
          baseAngle: -Math.PI / 2 + 0.015,
          leanCurve: 0.14,
          alpha: 0.36,
          richness: 0.5,
          leafScale: scale * 0.8,
          twigBias: -1,
        }),
      )

      // Upper-left delicate overhanging ink branch grazing only the very top corner above the status bar
      list.push(
        createStalk(r, {
          layer: 2,
          x: -14,
          y: H * 0.025,
          height: Math.min(W * 0.095, 125) * scale,
          baseWidth: 3.8 * scale,
          baseAngle: 0.03,
          leanCurve: 0.22,
          alpha: 0.54,
          richness: 0.72,
          leafScale: scale * 0.78,
          twigBias: 1,
          hanging: true,
        }),
      )

      if (isLush) {
        list.push(
          createStalk(r, {
            layer: 2,
            x: W * 0.935,
            y: H * 1.02,
            height: H * 0.78,
            baseWidth: 7.0 * scale,
            baseAngle: -Math.PI / 2 - 0.18,
            leanCurve: -0.78,
            alpha: 0.66,
            richness: 0.74,
            leafScale: scale * 0.94,
            twigBias: -1,
          }),
        )
      }
    } else {
      list.push(
        createStalk(r, {
          layer: 2,
          x: -8,
          y: H * 0.09,
          height: W * 0.34,
          baseWidth: 4.0 * scale,
          baseAngle: 0.32,
          leanCurve: 0.72,
          alpha: 0.68,
          richness: 0.78,
          leafScale: scale * 0.9,
          twigBias: 1,
          hanging: true,
        }),
      )
    }

    list.sort((a, b) => a.layer - b.layer)
    stalks = list

    // Seed an initial serene pair of distant ink birds over the valley
    birds = []
    spawnBirdFlock(true)
  }

  function spawnBirdFlock(initial = false) {
    if (W < 420 || birds.length >= 5) return
    const fromLeft = Math.random() < 0.6
    const baseX = initial ? W * (0.56 + Math.random() * 0.14) : (fromLeft ? -30 : W + 30)
    const baseY = H * (0.2 + Math.random() * 0.22)
    const dir = fromLeft ? 1 : -1
    const count = 2 + (Math.random() < 0.45 ? 1 : 0)
    for (let i = 0; i < count; i++) {
      birds.push({
        x: baseX - dir * i * (16 + Math.random() * 12),
        y: baseY + (i - 1) * (8 + Math.random() * 7),
        vx: dir * (13 + Math.random() * 6),
        vy: (Math.random() - 0.5) * 2.2,
        size: 4.5 + Math.random() * 2.4,
        wingPhase: Math.random() * Math.PI * 2,
        wingSpeed: 4.2 + Math.random() * 1.4,
        alpha: 0.24 + Math.random() * 0.14,
      })
    }
  }

  /** Pre-render a soft feathered alpha mask of `[data-ink-dim]` text areas. */
  function rebuildDimMask() {
    if (!W || !H || dimBoxes.length === 0) {
      dimMaskCanvas = null
      return
    }
    const c = dimMaskCanvas ?? (dimMaskCanvas = document.createElement("canvas"))
    const mw = Math.max(1, Math.ceil(W * 0.5))
    const mh = Math.max(1, Math.ceil(H * 0.5))
    if (c.width !== mw || c.height !== mh) {
      c.width = mw
      c.height = mh
    }
    const m = c.getContext("2d")
    if (!m) return
    m.clearRect(0, 0, mw, mh)
    m.scale(0.5, 0.5)

    for (const box of dimBoxes) {
      const pad = 26
      const cx = (box.left + box.right) * 0.5
      const cy = (box.top + box.bottom) * 0.5
      const rx = (box.right - box.left) * 0.5 + pad
      const ry = (box.bottom - box.top) * 0.5 + pad
      if (rx < 4 || ry < 4) continue

      m.save()
      m.translate(cx, cy)
      m.scale(1, ry / rx)
      const g = m.createRadialGradient(0, 0, rx * 0.44, 0, 0, rx)
      g.addColorStop(0, "rgba(0,0,0,0.84)")
      g.addColorStop(0.72, "rgba(0,0,0,0.52)")
      g.addColorStop(1, "rgba(0,0,0,0)")
      m.fillStyle = g
      m.beginPath()
      m.arc(0, 0, rx, 0, Math.PI * 2)
      m.fill()
      m.restore()
    }
    m.setTransform(1, 0, 0, 1, 0, 0)
  }

  function measure() {
    if (!opts.getDimBoxes) return
    dimBoxes = opts.getDimBoxes()
    rebuildDimMask()
    if (reducedMotion.matches) draw(currentPal)
  }

  function resize(): boolean {
    const rect = canvas.getBoundingClientRect()
    const nw = Math.round(rect.width)
    const nh = Math.round(rect.height)
    const ndpr = readDpr()
    if (nw <= 0 || nh <= 0) return false
    if (nw === W && nh === H && ndpr === dpr) return false
    W = nw
    H = nh
    dpr = ndpr
    canvas.width = Math.round(W * dpr)
    canvas.height = Math.round(H * dpr)
    backdropCache = {}
    mistCache = {}
    buildScene()
    measure()
    draw(currentPal)
    return true
  }

  function spawnFallingLeaf(
    x: number,
    y: number,
    shade: number,
    scale: number,
    vxBoost = 0,
    vyBoost = 0,
  ) {
    if (fallingLeaves.length >= 28) return
    const len = (22 + Math.random() * 14) * scale
    fallingLeaves.push({
      x,
      y,
      vx: vxBoost + (Math.random() - 0.35) * 18,
      vy: 14 + Math.random() * 14 + vyBoost,
      len,
      wid: len * (0.16 + Math.random() * 0.04),
      bend: 0.35 + (Math.random() - 0.5) * 0.4,
      rot: (Math.random() - 0.5) * 1.4,
      rotVel: (Math.random() - 0.5) * 1.8,
      flip: Math.random() * Math.PI * 2,
      flipVel: 1.5 + Math.random() * 2.2,
      shade,
      alpha: 0.48 + shade * 0.42,
      age: 0,
      life: 5.5 + Math.random() * 3.5,
      swayPhase: Math.random() * Math.PI * 2,
      swayAmp: 14 + Math.random() * 18,
    })
  }

  function spawnSmokeWisp(x: number, y: number, vx: number, vy: number) {
    if (smokeWisps.length >= 16) return
    smokeWisps.push({
      x,
      y,
      vx: clamp(vx * 0.05, -26, 26),
      vy: clamp(vy * 0.04, -18, 12) - 4,
      r: 14 + Math.random() * 12,
      maxR: 54 + Math.random() * 36,
      age: 0,
      life: 1.8 + Math.random() * 1.2,
      alpha: 0.09 + Math.random() * 0.05,
    })
  }

  function triggerBreeze(at?: { x: number; y: number }, strength = 1) {
    if (reducedMotion.matches) return
    const rect = canvas.getBoundingClientRect()
    const lx = at ? at.x - rect.left : W * 0.5
    const ly = at ? at.y - rect.top : H * 0.35

    for (const s of stalks) {
      const dx = s.tipX - lx
      const dir = dx >= 0 ? 1 : -1
      const dist = Math.hypot(dx, s.tipY - ly)
      const falloff = clamp(1 - dist / Math.max(W * 1.2, 600), 0.25, 1)
      s.swayVel += dir * 0.28 * strength * falloff * s.flex
      for (const tw of s.twigs) {
        tw.swayVel += dir * 0.46 * strength * falloff
        for (const cl of tw.clusters) {
          cl.flutterVel += dir * (0.85 + Math.random() * 0.6) * strength * falloff
        }
        if (tw.fork) {
          tw.fork.cluster.flutterVel += dir * (0.85 + Math.random() * 0.6) * strength * falloff
        }
      }
    }

    const candidates = stalks.filter((s) => s.layer >= 1)
    for (let i = 0; i < Math.min(3, candidates.length); i++) {
      const st = candidates[Math.floor(Math.random() * candidates.length)]
      const tw = st.twigs[Math.floor(Math.random() * st.twigs.length)]
      const cl = tw?.clusters[tw.clusters.length - 1]
      if (cl) {
        spawnFallingLeaf(cl.wx, cl.wy, st.richness, 0.92, (cl.wx >= lx ? 1 : -1) * 18 * strength, -6)
      }
    }
  }

  function stepCluster(cl: LeafCluster, s: BambooStalk, twSway: number, gust: number, dt: number, ptrSpeed: number) {
    if (ptr.active && ptrSpeed > 40) {
      const dist = Math.hypot(ptr.x - cl.wx, ptr.y - cl.wy)
      if (dist < 120) {
        const factor = (1 - dist / 120) ** 1.6
        cl.flutterVel += clamp(ptr.vx / 460, -1.25, 1.25) * factor * dt * 28
        if (
          s.layer >= 1 &&
          ptrSpeed > 105 &&
          simTime >= cl.cooldownUntil &&
          Math.random() < factor * 0.58
        ) {
          cl.cooldownUntil = simTime + 1.4 + Math.random() * 1.2
          const leafCount = ptrSpeed > 420 ? 2 : 1
          for (let k = 0; k < leafCount; k++) {
            const chosen = cl.leaves[Math.floor(Math.random() * cl.leaves.length)]
            spawnFallingLeaf(
              cl.wx + (Math.random() - 0.5) * 10,
              cl.wy + (Math.random() - 0.5) * 10,
              chosen ? chosen.shade : s.richness,
              W < 640 ? 0.78 : 0.95,
              clamp(ptr.vx * 0.08, -48, 48),
              clamp(ptr.vy * 0.04, -18, 12),
            )
          }
        }
      }
    }

    const flTarget = twSway * 0.8 + Math.sin(simTime * 2.4 + cl.phase) * 0.055 * (0.4 + gust * 0.6)
    const flForce = (flTarget - cl.flutter) * 32 - cl.flutterVel * 5.8
    cl.flutterVel += flForce * dt
    cl.flutter = clamp(cl.flutter + cl.flutterVel * dt, -0.58, 0.58)
  }

  function step(dt: number) {
    simTime += dt

    if (simTime - ptr.lastTime > 0.14) {
      ptr.vx *= Math.exp(-dt * 8)
      ptr.vy *= Math.exp(-dt * 8)
    }
    const ptrSpeed = Math.hypot(ptr.vx, ptr.vy)

    // Spawn faint sleeve-stirred ink smoke wisps when pointer glides across hero
    if (ptr.active && ptrSpeed > 130 && simTime - ptr.lastSmokeTime > 0.12) {
      ptr.lastSmokeTime = simTime
      spawnSmokeWisp(ptr.x, ptr.y, ptr.vx, ptr.vy)
    }

    const gust = 0.5 + 0.5 * Math.sin(simTime * 0.42)
    const baseWind = (Math.sin(simTime * 0.85) * 0.65 + Math.sin(simTime * 1.7 + 1.1) * 0.25) * (0.55 + 0.65 * gust)

    for (const s of stalks) {
      const localWind = baseWind * 0.042 * s.flex * Math.sin(simTime * 0.9 + s.phase + s.x * 0.0025)
      if (ptr.active && ptrSpeed > 35) {
        const dMid = Math.hypot(ptr.x - s.midX, ptr.y - s.midY)
        const dTip = Math.hypot(ptr.x - s.tipX, ptr.y - s.tipY)
        const dist = Math.min(dMid, dTip)
        const radius = 195
        if (dist < radius) {
          const factor = (1 - dist / radius) ** 2
          const impulse = clamp(ptr.vx / 880, -0.58, 0.58) * factor * s.flex * 2.4
          s.swayVel += impulse * dt * 18
        }
      }

      const force = (localWind - s.sway) * 14 - s.swayVel * 4.2
      s.swayVel += force * dt
      s.sway = clamp(s.sway + s.swayVel * dt, -0.22, 0.22)

      for (const tw of s.twigs) {
        const twTarget = s.sway * 1.45 + Math.sin(simTime * 1.65 + tw.phase) * 0.045 * (0.5 + gust * 0.5)
        const twForce = (twTarget - tw.sway) * 24 - tw.swayVel * 5.2
        tw.swayVel += twForce * dt
        tw.sway = clamp(tw.sway + tw.swayVel * dt, -0.4, 0.4)

        for (const cl of tw.clusters) stepCluster(cl, s, tw.sway, gust, dt, ptrSpeed)
        if (tw.fork) stepCluster(tw.fork.cluster, s, tw.sway, gust, dt, ptrSpeed)
      }
    }

    // Ambient falling bamboo leaf
    if (simTime >= nextAmbientLeaf && stalks.length > 0 && fallingLeaves.length < 9) {
      nextAmbientLeaf = simTime + 4.0 + Math.random() * 5.0
      const pool = stalks.filter((s) => s.layer >= 1 && s.twigs.length > 0)
      const st = pool[Math.floor(Math.random() * pool.length)]
      if (st) {
        const tw = st.twigs[Math.floor(Math.random() * st.twigs.length)]
        const cl = tw?.clusters[Math.floor(Math.random() * tw.clusters.length)]
        if (cl && cl.wx > 0 && cl.wx < W && cl.wy > 0 && cl.wy < H * 0.78) {
          spawnFallingLeaf(cl.wx, cl.wy, st.richness, W < 640 ? 0.78 : 0.92, baseWind * 14, 0)
        }
      }
    }

    // Step falling leaves
    for (let i = fallingLeaves.length - 1; i >= 0; i--) {
      const lf = fallingLeaves[i]
      lf.age += dt
      if (lf.age >= lf.life || lf.y > H + 40) {
        fallingLeaves.splice(i, 1)
        continue
      }
      const flutterX = Math.sin(lf.age * 2.1 + lf.swayPhase) * lf.swayAmp
      lf.vx += (baseWind * 16 - lf.vx) * dt * 1.1
      lf.vy += (22 - lf.vy) * dt * 1.4
      lf.x += (lf.vx + flutterX) * dt
      lf.y += lf.vy * dt
      lf.rot += (lf.rotVel + Math.cos(lf.age * 2.1 + lf.swayPhase) * 0.55) * dt
      lf.flip += lf.flipVel * dt
    }

    // Step ink smoke wisps
    for (let i = smokeWisps.length - 1; i >= 0; i--) {
      const sw = smokeWisps[i]
      sw.age += dt
      if (sw.age >= sw.life) {
        smokeWisps.splice(i, 1)
        continue
      }
      sw.x += (sw.vx + baseWind * 10) * dt
      sw.y += sw.vy * dt
      sw.vx *= Math.exp(-dt * 1.6)
      sw.vy *= Math.exp(-dt * 1.2)
    }

    // Step distant ink birds
    if (simTime >= nextBirdFlock) {
      nextBirdFlock = simTime + 14 + Math.random() * 14
      spawnBirdFlock(false)
    }
    for (let i = birds.length - 1; i >= 0; i--) {
      const bd = birds[i]
      bd.x += bd.vx * dt
      bd.y += bd.vy * dt + Math.sin(simTime * 1.3 + bd.wingPhase) * 1.8 * dt
      bd.wingPhase += bd.wingSpeed * dt
      if (bd.x < -60 || bd.x > W + 60 || bd.y < -30 || bd.y > H * 0.72) {
        birds.splice(i, 1)
      }
    }
  }

  function drawCluster(
    cl: LeafCluster,
    x: number,
    y: number,
    tang: number,
    baseAlpha: number,
    pal: Palette,
  ) {
    cl.wx = x
    cl.wy = y
    const baseLeafAngle = tang + cl.angle + cl.flutter
    for (const lf of cl.leaves) {
      const leafColor = inkTone(pal, lf.shade)
      ctx.save()
      ctx.translate(x + lf.ox, y + lf.oy)
      ctx.rotate(baseLeafAngle + lf.angle)
      ctx.fillStyle = rgba(leafColor, clamp(baseAlpha * lf.alpha, 0, 0.96))
      drawInkLeaf(ctx, lf.len, lf.wid, lf.bend, 1)
      ctx.restore()
    }
  }

  function drawStalk(s: BambooStalk, pal: Palette) {
    const tone = inkTone(pal, s.richness)
    const nodeTone = inkTone(pal, clamp(s.richness + 0.14, 0, 1))
    const baseAlpha = s.alpha * pal.inkAlpha

    let x = s.x
    let y = s.y
    let angle = s.baseAngle
    const nodePos: { x: number; y: number; angle: number; w: number }[] = []

    const nSeg = s.segments.length
    for (let i = 0; i < nSeg; i++) {
      const seg = s.segments[i]
      const frac = (i + 1) / nSeg
      const segAngle = angle + seg.bend + s.sway * (0.35 + frac * 0.95)
      const nx = x + Math.cos(segAngle) * seg.len
      const ny = y + Math.sin(segAngle) * seg.len

      const px = -Math.sin(segAngle)
      const py = Math.cos(segAngle)
      const mx = (x + nx) * 0.5
      const my = (y + ny) * 0.5

      const hb = seg.wBottom * 0.5
      const ht = seg.wTop * 0.5
      const hm = (hb + ht) * 0.44

      const gap = Math.min(1.3, seg.len * 0.03)
      const sx = x + Math.cos(segAngle) * gap
      const sy = y + Math.sin(segAngle) * gap
      const ex = nx - Math.cos(segAngle) * gap
      const ey = ny - Math.sin(segAngle) * gap

      const grad = ctx.createLinearGradient(
        mx - px * hb,
        my - py * hb,
        mx + px * hb,
        my + py * hb,
      )
      grad.addColorStop(0, rgba(tone, baseAlpha * 0.96))
      grad.addColorStop(0.55, rgba(tone, baseAlpha * 0.8))
      grad.addColorStop(0.86, rgba(pal.rim, baseAlpha * 0.26))
      grad.addColorStop(1, rgba(tone, baseAlpha * 0.66))

      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.moveTo(sx - px * hb, sy - py * hb)
      ctx.quadraticCurveTo(mx - px * hm, my - py * hm, ex - px * ht, ey - py * ht)
      ctx.lineTo(ex + px * ht, ey + py * ht)
      ctx.quadraticCurveTo(mx + px * hm, my + py * hm, sx + px * hb, sy + py * hb)
      ctx.closePath()
      ctx.fill()

      // Calligraphic bamboo node (蟹爪双顿竹节)
      if (i < nSeg - 1) {
        const nw = ht * 1.3 + 0.9
        const bow = Math.min(2.3, ht * 0.48)
        ctx.strokeStyle = rgba(nodeTone, Math.min(1, baseAlpha * 1.08))
        ctx.lineWidth = Math.max(1.15, ht * 0.48)
        ctx.lineCap = "round"
        ctx.beginPath()
        ctx.moveTo(nx - px * nw, ny - py * nw)
        ctx.quadraticCurveTo(
          nx + Math.cos(segAngle) * bow,
          ny + Math.sin(segAngle) * bow,
          nx + px * nw,
          ny + py * nw,
        )
        ctx.stroke()
      }

      nodePos.push({ x: nx, y: ny, angle: segAngle, w: seg.wTop })
      if (i === Math.floor(nSeg * 0.5)) {
        s.midX = nx
        s.midY = ny
      }
      x = nx
      y = ny
      angle = segAngle
    }
    s.tipX = x
    s.tipY = y

    for (const tw of s.twigs) {
      const anchor = nodePos[tw.nodeIndex]
      if (!anchor) continue

      const a0 = anchor.angle + tw.angle + tw.sway * 0.65
      const aEnd = a0 + tw.curve + tw.sway * 0.75
      const cx = anchor.x + Math.cos(a0) * tw.length * 0.54
      const cy = anchor.y + Math.sin(a0) * tw.length * 0.54
      const ex = anchor.x + Math.cos(aEnd) * tw.length
      const ey = anchor.y + Math.sin(aEnd) * tw.length

      ctx.strokeStyle = rgba(tone, baseAlpha * 0.86)
      ctx.lineWidth = tw.width
      ctx.lineCap = "round"
      ctx.beginPath()
      ctx.moveTo(anchor.x, anchor.y)
      ctx.quadraticCurveTo(cx, cy, ex, ey)
      ctx.stroke()

      // Optional secondary fork twig
      if (tw.fork) {
        const u = tw.fork.t
        const inv = 1 - u
        const fx = inv * inv * anchor.x + 2 * inv * u * cx + u * u * ex
        const fy = inv * inv * anchor.y + 2 * inv * u * cy + u * u * ey
        const tang = Math.atan2(2 * inv * (cy - anchor.y) + 2 * u * (ey - cy), 2 * inv * (cx - anchor.x) + 2 * u * (ex - cx))
        const fa0 = tang + tw.fork.angle + tw.sway * 0.5
        const fa1 = fa0 + tw.fork.curve
        const fcx = fx + Math.cos(fa0) * tw.fork.length * 0.52
        const fcy = fy + Math.sin(fa0) * tw.fork.length * 0.52
        const fex = fx + Math.cos(fa1) * tw.fork.length
        const fey = fy + Math.sin(fa1) * tw.fork.length

        ctx.strokeStyle = rgba(tone, baseAlpha * 0.76)
        ctx.lineWidth = Math.max(0.85, tw.width * 0.72)
        ctx.beginPath()
        ctx.moveTo(fx, fy)
        ctx.quadraticCurveTo(fcx, fcy, fex, fey)
        ctx.stroke()

        const ftang = Math.atan2(fey - fcy, fex - fcx)
        drawCluster(tw.fork.cluster, fex, fey, ftang, baseAlpha * 0.9, pal)
      }

      for (const cl of tw.clusters) {
        const u = cl.t
        const inv = 1 - u
        const lx = inv * inv * anchor.x + 2 * inv * u * cx + u * u * ex
        const ly = inv * inv * anchor.y + 2 * inv * u * cy + u * u * ey
        const tx = 2 * inv * (cx - anchor.x) + 2 * u * (ex - cx)
        const ty = 2 * inv * (cy - anchor.y) + 2 * u * (ey - cy)
        drawCluster(cl, lx, ly, Math.atan2(ty, tx), baseAlpha, pal)
      }
    }
  }

  /** Draw a seamless horizontally scrolling FBM ink-mist layer. */
  function drawScrollingMist(ribbon: HTMLCanvasElement, yTop: number, bandH: number, speed: number, alpha: number) {
    const offset = ((simTime * speed) % W + W) % W
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.drawImage(ribbon, offset - W, yTop, W, bandH)
    ctx.drawImage(ribbon, offset, yTop, W, bandH)
    ctx.restore()
  }

  function draw(pal: Palette) {
    if (!W || !H) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)

    // 1. Cached static landscape backdrop (wet ink wash, mountains, rocks, moon/seal)
    let activeKey: "light" | "dark" = isDark ? "dark" : "light"
    if (themeTrans) {
      const k = easeInOutSine(clamp((performance.now() - themeTrans.start) / themeTrans.duration, 0, 1))
      const fromKey = themeTrans.from === PALETTES.dark ? "dark" : "light"
      const toKey = themeTrans.to === PALETTES.dark ? "dark" : "light"
      activeKey = k < 0.5 ? fromKey : toKey
      const fromBg = (backdropCache[fromKey] ??= buildBackdrop(fromKey))
      const toBg = (backdropCache[toKey] ??= buildBackdrop(toKey))
      ctx.globalAlpha = 1 - k
      ctx.drawImage(fromBg, 0, 0)
      ctx.globalAlpha = k
      ctx.drawImage(toBg, 0, 0)
      ctx.globalAlpha = 1
    } else {
      const bg = (backdropCache[activeKey] ??= buildBackdrop(activeKey))
      ctx.drawImage(bg, 0, 0)
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const mist = ensureMist(activeKey)

    // 2. Far parallax FBM ink mist drifting across mountain valleys
    drawScrollingMist(mist.far, H * 0.44, H * 0.46, 7.5, 0.85 * pal.washAlpha)

    // 3. Distant ink birds gliding over the mountain mist (远山飞雁)
    for (const bd of birds) {
      const flap = Math.sin(bd.wingPhase) * bd.size * 0.42
      ctx.save()
      ctx.translate(bd.x, bd.y)
      ctx.strokeStyle = rgba(pal.mid, bd.alpha * pal.inkAlpha)
      ctx.lineWidth = 1.15
      ctx.lineCap = "round"
      ctx.beginPath()
      ctx.moveTo(-bd.size, -flap)
      ctx.quadraticCurveTo(-bd.size * 0.42, -bd.size * 0.32 - flap * 0.4, 0, 0)
      ctx.quadraticCurveTo(bd.size * 0.42, -bd.size * 0.32 - flap * 0.4, bd.size, -flap)
      ctx.stroke()
      ctx.restore()
    }

    // 4. Far bamboo grove (silhouetted inside the valley mist)
    for (const s of stalks) {
      if (s.layer === 0) drawStalk(s, pal)
    }

    // 5. Nearer drifting ink-mist veil weaving between far and foreground bamboo
    drawScrollingMist(mist.near, H * 0.58, H * 0.38, 12.5, 0.72 * pal.washAlpha)

    // 6. Midground & foreground hero bamboo
    for (const s of stalks) {
      if (s.layer >= 1) drawStalk(s, pal)
    }

    // 7. Faint ink-smoke wisps stirred by pointer motion
    for (const sw of smokeWisps) {
      const t = sw.age / sw.life
      const r = lerp(sw.r, sw.maxR, easeInOutSine(t))
      const a = sw.alpha * Math.sin(t * Math.PI) * pal.washAlpha
      if (a <= 0.005) continue
      const g = ctx.createRadialGradient(sw.x, sw.y, r * 0.1, sw.x, sw.y, r)
      g.addColorStop(0, rgba(pal.mist, a))
      g.addColorStop(0.55, rgba(pal.mist, a * 0.4))
      g.addColorStop(1, rgba(pal.mist, 0))
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(sw.x, sw.y, r, 0, Math.PI * 2)
      ctx.fill()
    }

    // 8. Detached tumbling bamboo leaves
    for (const lf of fallingLeaves) {
      const fadeIn = clamp(lf.age / 0.25, 0, 1)
      const fadeOut = clamp((lf.life - lf.age) / 1.4, 0, 1)
      const bottomFade = clamp((H - lf.y) / 90, 0, 1)
      const a = lf.alpha * pal.inkAlpha * fadeIn * fadeOut * bottomFade
      if (a <= 0.01) continue
      ctx.save()
      ctx.translate(lf.x, lf.y)
      ctx.rotate(lf.rot)
      ctx.fillStyle = rgba(inkTone(pal, lf.shade), a)
      drawInkLeaf(ctx, lf.len, lf.wid, lf.bend, Math.cos(lf.flip))
      ctx.restore()
    }

    // 9. Feathered destination-out mask keeping `[data-ink-dim]` text areas super legible
    if (dimMaskCanvas) {
      ctx.save()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalCompositeOperation = "destination-out"
      ctx.drawImage(dimMaskCanvas, 0, 0, canvas.width, canvas.height)
      ctx.restore()
    }
  }

  function loop(now: number) {
    if (destroyed) return
    rafId = requestAnimationFrame(loop)

    if (!visible || document.hidden) {
      lastFrameMs = now
      return
    }
    if (frameInterval > 0 && now - lastDrawMs < frameInterval - 1) return
    lastDrawMs = now

    const dt = lastFrameMs ? clamp((now - lastFrameMs) / 1000, 0.001, 0.06) : 1 / 30
    lastFrameMs = now

    let activePal = currentPal
    if (themeTrans) {
      const k = clamp((now - themeTrans.start) / themeTrans.duration, 0, 1)
      activePal = blendPalette(themeTrans.from, themeTrans.to, easeInOutSine(k))
      if (k >= 1) {
        currentPal = themeTrans.to
        activePal = currentPal
        themeTrans = null
      }
    }

    step(dt)
    draw(activePal)
  }

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === "touch") return
    const rect = canvas.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top
    if (x < -40 || y < -40 || x > rect.width + 40 || y > rect.height + 40) {
      ptr.active = false
      return
    }
    if (ptr.active) {
      const dt = Math.max(0.012, simTime - ptr.lastTime)
      const vx = (x - ptr.x) / dt
      const vy = (y - ptr.y) / dt
      ptr.vx = lerp(ptr.vx, clamp(vx, -1600, 1600), 0.45)
      ptr.vy = lerp(ptr.vy, clamp(vy, -1200, 1200), 0.45)
    }
    ptr.x = x
    ptr.y = y
    ptr.active = true
    ptr.lastTime = simTime
  }

  const onPointerLeave = () => {
    ptr.active = false
  }

  const onVisibility = () => {
    if (!document.hidden) lastFrameMs = performance.now()
  }

  const ro = new ResizeObserver(resize)
  ro.observe(canvas)

  const io = new IntersectionObserver(
    (entries) => {
      visible = entries[0]?.isIntersecting ?? true
      if (visible) lastFrameMs = performance.now()
    },
    { threshold: 0 },
  )
  io.observe(canvas)

  window.addEventListener("pointermove", onPointerMove, { passive: true })
  document.addEventListener("pointerleave", onPointerLeave, { passive: true })
  document.addEventListener("visibilitychange", onVisibility)

  resize()
  if (!reducedMotion.matches) {
    rafId = requestAnimationFrame(loop)
  }

  return {
    canvas,
    setTheme(dark: boolean, duration = 0) {
      if (dark === isDark && !themeTrans) return
      const next = PALETTES[dark ? "dark" : "light"]
      isDark = dark
      if (duration > 0 && !reducedMotion.matches) {
        themeTrans = { from: currentPal, to: next, start: performance.now(), duration }
      } else {
        themeTrans = null
        currentPal = next
        draw(currentPal)
      }
    },
    breeze: triggerBreeze,
    measure,
    sync() {
      if (destroyed) return
      if (!resize()) {
        measure()
        if (W > 0 && H > 0) draw(currentPal)
      }
    },
    destroy() {
      destroyed = true
      cancelAnimationFrame(rafId)
      ro.disconnect()
      io.disconnect()
      window.removeEventListener("pointermove", onPointerMove)
      document.removeEventListener("pointerleave", onPointerLeave)
      document.removeEventListener("visibilitychange", onVisibility)
    },
  }
}
