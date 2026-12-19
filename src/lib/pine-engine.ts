/**
 * Pure Canvas 2D Chinese ink-wash monumental pine & cloud-sea engine
 * (中峰擎松 · 千里松涛 — the third friend of 岁寒三友).
 *
 * Structurally distinct from Bamboo (right-side vertical grove) and Plum
 * (four-corner overhanging boughs):
 *  - ZERO four-corner protruding branches — the corners stay open & breathable.
 *  - One monumental central-axis ancient pine (中峰孤松) rooted on a craggy
 *    granite spire in the bottom-center gutter between the left ledger and the
 *    right PineStatus panel, rising gracefully up the vertical seam and
 *    unfurling a broad Song-dynasty umbrella canopy (华盖松冠) across the wide
 *    open upper-center sky.
 *  - Panoramic multi-layer Huangshan mountain ridges stretching across the
 *    entire lower horizon, clad with misty ink-wash valley pine groves (千里松涛)
 *    and undulating FBM sea-of-clouds (云海).
 *  - Dark mode: luminous cold moon gleaming directly behind the central pine
 *    crown, backlighting the tiered needle clusters.
 *  - Living touches: graceful ink-wash red-crowned cranes (松鹤延年) soaring
 *    across the open sky & launching softly from the pine crown (no falling
 *    needles — pine stays evergreen).
 */

import type { BambooInstance, BambooOptions, DimBox } from "@/lib/bamboo-engine"

type RGB = [number, number, number]

type Palette = {
  /** Deepest burnt-ink for bark crevices & foreground needle tips (焦墨). */
  deep: RGB
  /** Rich pine-ink for main boughs & dense needles (浓松墨). */
  rich: RGB
  /** Subtle pine-mineral tint blended into needles (石青淡松绿). */
  pine: RGB
  /** Mid-ink for secondary branches & cliff facets (重墨). */
  mid: RGB
  /** Pale-ink for distant pines & cliff washes (淡墨). */
  pale: RGB
  /** Cloud sea & mountain valley mist (云海). */
  mist: RGB
  /** Bright cloud crest highlight (云头). */
  cloudLight: RGB
  /** Crane cinnabar crown accent (鹤顶丹砂). */
  crown: RGB
  inkAlpha: number
  washAlpha: number
  moon: RGB | null
}

const PALETTES: Record<"light" | "dark", Palette> = {
  light: {
    deep: [22, 24, 21],
    rich: [32, 38, 32],
    pine: [44, 62, 48],
    mid: [76, 80, 72],
    pale: [134, 134, 124],
    mist: [164, 160, 150],
    cloudLight: [246, 242, 232],
    crown: [181, 56, 42],
    inkAlpha: 0.9,
    washAlpha: 0.95,
    moon: null,
  },
  dark: {
    deep: [216, 222, 212],
    rich: [190, 198, 186],
    pine: [152, 176, 156],
    mid: [144, 148, 138],
    pale: [106, 110, 102],
    mist: [132, 136, 126],
    cloudLight: [168, 172, 162],
    crown: [218, 102, 86],
    inkAlpha: 0.78,
    washAlpha: 0.72,
    moon: [236, 233, 224],
  },
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
const smoothstep = (t: number) => t * t * (3 - 2 * t)

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(lerp(a[0], b[0], t)),
    Math.round(lerp(a[1], b[1], t)),
    Math.round(lerp(a[2], b[2], t)),
  ]
}

const rgba = (c: RGB, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a, 0, 1).toFixed(3)})`

function mulberry32(seed: number) {
  let s = seed | 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hash1(n: number, seed: number): number {
  const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453123
  return x - Math.floor(x)
}

function hash2(ix: number, iy: number, seed: number): number {
  const x = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123
  return x - Math.floor(x)
}

function valueNoise1(x: number, seed: number): number {
  const i = Math.floor(x)
  const f = smoothstep(x - i)
  return lerp(hash1(i, seed), hash1(i + 1, seed), f)
}

function ridgeNoise1(x: number, seed: number, octaves = 4): number {
  let sum = 0
  let amp = 1
  let freq = 1
  let norm = 0
  for (let o = 0; o < octaves; o++) {
    const n = 1 - Math.abs(valueNoise1(x * freq, seed + o * 31) * 2 - 1)
    sum += n * n * amp
    norm += amp
    amp *= 0.48
    freq *= 2.15
  }
  return sum / norm
}

function valueNoise2(x: number, y: number, seed: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = smoothstep(x - ix)
  const fy = smoothstep(y - iy)
  const a = hash2(ix, iy, seed)
  const b = hash2(ix + 1, iy, seed)
  const c = hash2(ix, iy + 1, seed)
  const d = hash2(ix + 1, iy + 1, seed)
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy)
}

function fbm2(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0
  let amp = 0.5
  let freq = 1
  let norm = 0
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise2(x * freq, y * freq, seed + o * 59) * amp
    norm += amp
    amp *= 0.5
    freq *= 2.08
  }
  return sum / norm
}

function blendPalette(a: Palette, b: Palette, t: number): Palette {
  return {
    deep: mixRgb(a.deep, b.deep, t),
    rich: mixRgb(a.rich, b.rich, t),
    pine: mixRgb(a.pine, b.pine, t),
    mid: mixRgb(a.mid, b.mid, t),
    pale: mixRgb(a.pale, b.pale, t),
    mist: mixRgb(a.mist, b.mist, t),
    cloudLight: mixRgb(a.cloudLight, b.cloudLight, t),
    crown: mixRgb(a.crown, b.crown, t),
    inkAlpha: lerp(a.inkAlpha, b.inkAlpha, t),
    washAlpha: lerp(a.washAlpha, b.washAlpha, t),
    moon: t < 0.5 ? a.moon : b.moon,
  }
}

/** Seamless horizontal cloud-sea ribbon (黄山云海). */
function buildCloudSea(width: number, height: number, tone: RGB, alphaScale: number, seed: number): HTMLCanvasElement {
  const mw = Math.max(96, Math.min(220, Math.round(width / 6)))
  const mh = Math.max(40, Math.min(96, Math.round(height / 5)))
  const c = document.createElement("canvas")
  c.width = mw
  c.height = mh
  const g = c.getContext("2d")
  if (!g) return c

  const img = g.createImageData(mw, mh)
  const d = img.data
  for (let y = 0; y < mh; y++) {
    const ny = y / (mh - 1)
    const vFade = Math.sin(ny * Math.PI) ** 1.7
    for (let x = 0; x < mw; x++) {
      const theta = (x / mw) * Math.PI * 2
      const nx = Math.cos(theta) * 1.45 + 3.1
      const nz = Math.sin(theta) * 1.45 + 3.1
      const n1 = fbm2(nx, ny * 2.1 + nz * 0.32, seed, 4)
      const n2 = fbm2(nx * 2.2 + 5.1, ny * 3.4 - nz * 0.28, seed + 73, 3)
      const billow = clamp((n1 * 0.62 + n2 * 0.38 - 0.31) * 2.25, 0, 1)
      const idx = (y * mw + x) * 4
      d[idx] = tone[0]
      d[idx + 1] = tone[1]
      d[idx + 2] = tone[2]
      d[idx + 3] = Math.round(billow * vFade * alphaScale * 255)
    }
  }
  g.putImageData(img, 0, 0)
  return c
}

type Crane = {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  wingPhase: number
  wingSpeed: number
  glidePhase: number
  alpha: number
  age: number
}

type CanopyAnchor = { x: number; y: number }

export function mountPine(canvas: HTMLCanvasElement, opts: BambooOptions): BambooInstance {
  const maybeCtx = canvas.getContext("2d")
  if (!maybeCtx) {
    return { canvas, setTheme() {}, breeze() {}, measure() {}, sync() {}, destroy() {} }
  }
  const ctx: CanvasRenderingContext2D = maybeCtx

  const targetFps = opts.fps ?? 30
  const frameInterval = targetFps > 0 ? 1000 / targetFps : 0
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)")

  let isDark = opts.theme === "dark"
  let currentPal: Palette = PALETTES[isDark ? "dark" : "light"]
  let themeTrans: { from: Palette; to: Palette; start: number; duration: number } | null = null

  let W = 0
  let H = 0
  let dpr = 1
  let cranes: Crane[] = []
  let canopyAnchors: CanopyAnchor[] = []
  let dimBoxes: DimBox[] = []
  let dimMaskCanvas: HTMLCanvasElement | null = null
  let backdropCache: Partial<Record<"light" | "dark", HTMLCanvasElement>> = {}
  let cloudCache: Partial<Record<"light" | "dark", { far: HTMLCanvasElement; near: HTMLCanvasElement }>> = {}

  let simTime = 0
  let windSway = 0
  let windVel = 0
  let nextCrane = 6.5
  let lastPtrCrane = 0
  let destroyed = false
  let visible = true
  let rafId = 0
  let lastFrameMs = 0
  let lastDrawMs = 0

  const baseSeed = 17110329

  function readDpr() {
    const cap = typeof opts.maxDpr === "function" ? opts.maxDpr() : (opts.maxDpr ?? 2)
    return Math.min(cap, window.devicePixelRatio || 1)
  }

  function ensureClouds(key: "light" | "dark") {
    if (cloudCache[key]) return cloudCache[key]!
    const pal = PALETTES[key]
    const entry = {
      far: buildCloudSea(W, H * 0.42, pal.mist, key === "dark" ? 0.24 : 0.22, baseSeed + 131),
      near: buildCloudSea(W, H * 0.34, pal.pale, key === "dark" ? 0.16 : 0.15, baseSeed + 467),
    }
    cloudCache[key] = entry
    return entry
  }

  /**
   * Calligraphic Chinese pine brush primitives:
   *  - Axe-cut cliff rocks (斧劈皴山石) with moss dots (苔点)
   *  - Gnarled dragon-scale pine trunks & angular limbs (龙鳞松干)
   *  - Layered fan/wheel pine-needle clusters (车轮松针 / 扇形松针)
   */
  function createPinePainter(
    b: CanvasRenderingContext2D,
    r: () => number,
    pal: Palette,
    anchorsOut: CanopyAnchor[],
  ) {
    /** Draw an angular axe-cut ink cliff ledge (悬崖山石). */
    const drawCliff = (
      pts: [number, number][],
      alpha: number,
      tone: RGB = pal.mid,
      mossCount = 6,
    ) => {
      if (pts.length < 3) return
      b.save()
      let minY = H
      let maxY = 0
      for (const [, y] of pts) {
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }

      b.beginPath()
      b.moveTo(pts[0][0], pts[0][1])
      for (let i = 1; i < pts.length; i++) b.lineTo(pts[i][0], pts[i][1])
      b.closePath()

      const g = b.createLinearGradient(0, minY, 0, maxY)
      g.addColorStop(0, rgba(tone, alpha * 0.56 * pal.washAlpha))
      g.addColorStop(0.55, rgba(tone, alpha * 0.28 * pal.washAlpha))
      g.addColorStop(1, rgba(tone, alpha * 0.06 * pal.washAlpha))
      b.fillStyle = g
      b.fill()

      // Axe-cut diagonal Cunfa brush strokes clipped inside rock silhouette
      b.save()
      b.clip()
      const strokes = Math.max(8, Math.round(pts.length * 2.5))
      for (let i = 0; i < strokes; i++) {
        const pi = Math.floor(r() * (pts.length - 1))
        const [px, py] = pts[pi]
        const [qx, qy] = pts[(pi + 1) % pts.length]
        const t = r()
        const sx = lerp(px, qx, t)
        const sy = lerp(py, qy, t)
        const len = 16 + r() * 34
        const ang = Math.PI * (0.32 + r() * 0.28)
        b.strokeStyle = rgba(pal.deep, alpha * (0.16 + r() * 0.16) * pal.inkAlpha)
        b.lineWidth = 1.4 + r() * 2.6
        b.lineCap = "round"
        b.beginPath()
        b.moveTo(sx, sy)
        b.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len)
        b.stroke()
      }
      b.restore()

      // Bold broken contour along upper cliff ridges
      b.beginPath()
      b.moveTo(pts[0][0], pts[0][1])
      for (let i = 1; i < pts.length - 1; i++) b.lineTo(pts[i][0], pts[i][1])
      b.strokeStyle = rgba(pal.rich, alpha * 0.62 * pal.inkAlpha)
      b.lineWidth = 1.6
      b.lineCap = "round"
      b.lineJoin = "round"
      b.stroke()

      // Scholar moss dots along rock ridge (苔点)
      for (let i = 0; i < mossCount; i++) {
        const pi = Math.floor(r() * Math.max(1, pts.length - 2))
        const [px, py] = pts[pi]
        const [qx, qy] = pts[pi + 1]
        const t = 0.15 + r() * 0.7
        const mx = lerp(px, qx, t) + (r() - 0.5) * 8
        const my = lerp(py, qy, t) + (r() - 0.5) * 5
        b.fillStyle = rgba(pal.deep, alpha * (0.36 + r() * 0.24) * pal.inkAlpha)
        b.beginPath()
        b.ellipse(mx, my, 1.5 + r() * 2.1, 1.1 + r() * 1.4, r() * Math.PI, 0, Math.PI * 2)
        b.fill()
      }
      b.restore()
    }

    /** Draw a gnarled pine trunk/branch with signature dragon-scale bark (龙鳞松干). */
    const drawTrunk = (
      pts: [number, number][],
      wStart: number,
      wEnd: number,
      alpha: number,
      tone: RGB = pal.rich,
      scaly = true,
    ) => {
      b.save()
      b.lineCap = "round"
      b.lineJoin = "round"
      for (let i = 0; i < pts.length - 1; i++) {
        const t0 = i / (pts.length - 1)
        const t1 = (i + 1) / (pts.length - 1)
        const x0 = pts[i][0]
        const y0 = pts[i][1]
        const x1 = pts[i + 1][0]
        const y1 = pts[i + 1][1]
        const dx = x1 - x0
        const dy = y1 - y0
        const len = Math.hypot(dx, dy) || 1
        const nx = -dy / len
        const ny = dx / len
        const w = lerp(wStart, wEnd, (t0 + t1) * 0.5)
        const midX = (x0 + x1) * 0.5 + nx * (r() - 0.5) * w * 0.65
        const midY = (y0 + y1) * 0.5 + ny * (r() - 0.5) * w * 0.65

        // Soft ink-wash body stroke
        b.beginPath()
        b.moveTo(x0, y0)
        b.quadraticCurveTo(midX, midY, x1, y1)
        b.strokeStyle = rgba(tone, alpha * 0.72 * pal.inkAlpha)
        b.lineWidth = w * 1.18
        b.stroke()

        // Crisp dark outline along the upper/shadow edge of the limb
        b.beginPath()
        b.moveTo(x0 + nx * w * 0.34, y0 + ny * w * 0.34)
        b.quadraticCurveTo(midX + nx * w * 0.34, midY + ny * w * 0.34, x1 + nx * w * 0.3, y1 + ny * w * 0.3)
        b.strokeStyle = rgba(pal.deep, alpha * 0.85 * pal.inkAlpha)
        b.lineWidth = Math.max(0.85, w * 0.3)
        b.stroke()

        // Dragon-scale bark arcs (松鳞) on thick sections
        if (scaly && w > 3.2) {
          const scales = Math.max(2, Math.floor(len / (w * 1.35)))
          for (let k = 0; k < scales; k++) {
            const st = (k + 0.35 + r() * 0.3) / scales
            const sx = lerp(x0, x1, st) + nx * (r() - 0.5) * w * 0.5
            const sy = lerp(y0, y1, st) + ny * (r() - 0.5) * w * 0.5
            const sr = w * (0.28 + r() * 0.22)
            const ang = Math.atan2(dy, dx) + (r() - 0.5) * 0.7
            b.beginPath()
            b.arc(sx, sy, sr, ang - 0.9, ang + 0.9)
            b.strokeStyle = rgba(pal.deep, alpha * (0.48 + r() * 0.28) * pal.inkAlpha)
            b.lineWidth = Math.max(0.7, w * 0.12)
            b.stroke()
          }
        }
      }
      b.restore()
    }

    /**
     * Draw one calligraphic fan-shaped pine-needle wheel (单簇扇形松针) —
     * traditional Chinese pine painting brushwork: crisp radiating strokes
     * fanning upward in a half-wheel with a faint mineral-pine wash halo.
     */
    const drawNeedleFan = (
      cx: number,
      cy: number,
      radius: number,
      tilt: number,
      alpha: number,
      pale = false,
    ) => {
      b.save()
      b.translate(cx, cy)
      b.rotate(tilt)

      // Subtle misty pine-ink wash behind the fan so dense clusters feel rich
      const washTone = pale ? pal.pale : pal.pine
      const g = b.createRadialGradient(0, -radius * 0.35, radius * 0.08, 0, -radius * 0.25, radius * 1.15)
      g.addColorStop(0, rgba(washTone, alpha * (pale ? 0.2 : 0.34) * pal.washAlpha))
      g.addColorStop(0.65, rgba(washTone, alpha * (pale ? 0.09 : 0.16) * pal.washAlpha))
      g.addColorStop(1, rgba(washTone, 0))
      b.fillStyle = g
      b.beginPath()
      b.ellipse(0, -radius * 0.28, radius * 1.18, radius * 0.72, 0, 0, Math.PI * 2)
      b.fill()

      // Radiating needle strokes fanning across ~185° (classic 扇形松针)
      const count = Math.max(11, Math.round(radius * 0.78))
      const span = Math.PI * 1.06
      const startAng = -Math.PI * 0.5 - span * 0.5
      b.lineCap = "round"
      for (let i = 0; i < count; i++) {
        const frac = i / (count - 1)
        const ang = startAng + frac * span + (r() - 0.5) * 0.08
        // Slightly flatter horizontally so pine pads look broad and serene
        const edgeBoost = 0.86 + 0.26 * Math.abs(Math.cos(ang))
        const len = radius * edgeBoost * (0.78 + r() * 0.32)
        const ex = Math.cos(ang) * len
        const ey = Math.sin(ang) * len * 0.78
        const mx = ex * 0.52
        const my = ey * 0.52 - len * 0.07

        const isDarkStroke = !pale && i % 2 === 0
        const strokeTone = pale ? pal.mid : isDarkStroke ? pal.deep : pal.pine
        b.strokeStyle = rgba(strokeTone, alpha * (pale ? 0.48 : isDarkStroke ? 0.82 : 0.72) * pal.inkAlpha)
        b.lineWidth = (pale ? 0.85 : 1.05) + r() * 0.45
        b.beginPath()
        b.moveTo(0, 0)
        b.quadraticCurveTo(mx, my, ex, ey)
        b.stroke()
      }

      // Tiny dark bud/knot at the fan hub
      b.fillStyle = rgba(pale ? pal.mid : pal.deep, alpha * 0.65 * pal.inkAlpha)
      b.beginPath()
      b.arc(0, 0, Math.max(1.1, radius * 0.08), 0, Math.PI * 2)
      b.fill()
      b.restore()
    }

    /**
     * Draw a layered pine-needle pad (松针团 — 3 to 5 overlapping fans arranged
     * horizontally like classic Huangshan pine tiers).
     */
    const drawNeedlePad = (
      x: number,
      y: number,
      scale: number,
      alpha: number,
      fans = 4,
      pale = false,
      tilt = 0,
    ) => {
      if (!pale) anchorsOut.push({ x, y })
      // Back pale layer for depth
      for (let i = 0; i < fans; i++) {
        const u = fans === 1 ? 0 : (i / (fans - 1)) * 2 - 1
        const fx = x + u * scale * 1.02 + (r() - 0.5) * 5
        const fy = y + Math.abs(u) * scale * 0.22 - (r() * 4)
        const rad = scale * (0.86 - Math.abs(u) * 0.16 + (r() - 0.5) * 0.14)
        drawNeedleFan(fx, fy, rad, tilt + u * 0.16 + (r() - 0.5) * 0.12, alpha * 0.68, true)
      }
      // Front crisp ink-pine layer
      if (!pale) {
        const frontFans = Math.max(2, fans - 1)
        for (let i = 0; i < frontFans; i++) {
          const u = frontFans === 1 ? 0 : (i / (frontFans - 1)) * 2 - 1
          const fx = x + u * scale * 0.78 + (r() - 0.5) * 4
          const fy = y + 3 + Math.abs(u) * scale * 0.18
          const rad = scale * (0.84 - Math.abs(u) * 0.14 + (r() - 0.5) * 0.1)
          drawNeedleFan(fx, fy, rad, tilt + u * 0.14 + (r() - 0.5) * 0.1, alpha, false)
        }
      }
    }

    /** Tiny distant silhouette pine perched on a misty mountain ridge. */
    const drawRidgePine = (x: number, y: number, h: number, alpha: number) => {
      b.save()
      b.strokeStyle = rgba(pal.pale, alpha * 0.62 * pal.washAlpha)
      b.lineWidth = Math.max(0.8, h * 0.08)
      b.lineCap = "round"
      b.beginPath()
      b.moveTo(x, y + 2)
      b.quadraticCurveTo(x + (r() - 0.5) * h * 0.22, y - h * 0.5, x + (r() - 0.5) * h * 0.15, y - h)
      b.stroke()
      const tiers = 3
      for (let t = 0; t < tiers; t++) {
        const ty = y - h * (0.45 + t * 0.26)
        const tw = h * (0.58 - t * 0.14)
        b.fillStyle = rgba(pal.pale, alpha * (0.45 + t * 0.12) * pal.washAlpha)
        b.beginPath()
        b.ellipse(x + (r() - 0.5) * 3, ty, tw, h * 0.14, (r() - 0.5) * 0.15, 0, Math.PI * 2)
        b.fill()
      }
      b.restore()
    }

    return { drawCliff, drawTrunk, drawNeedlePad, drawRidgePine }
  }

  /**
   * Paint the monumental central-axis ancient pine rising from a craggy center
   * spire between the left ledger and right PineStatus panel (中峰擎松 · 华盖撑天).
   * Corners remain completely open to contrast with Plum's four-corner framing.
   */
  function drawCentralPine(
    b: CanvasRenderingContext2D,
    r: () => number,
    pal: Palette,
    anchorsOut: CanopyAnchor[],
  ) {
    const narrow = W < 1024
    const s = narrow ? 0.78 : clamp(W / 1440, 0.86, 1.12)
    const { drawCliff, drawTrunk, drawNeedlePad } = createPinePainter(b, r, pal, anchorsOut)

    // Place the central spire right in the natural vertical canyon between
    // the left telemetry column and right PineStatus column (x ≈ 50% on wide screens,
    // shifting to the open upper-right sky on narrow stacked layouts).
    const cx = narrow ? W * 0.78 : W * 0.502
    const baseY = H * 1.0

    // ─── 1. Craggy Central Granite Peak / Root Spire (中峰奇石) ───
    drawCliff([
      [cx - 88 * s, baseY + 12],
      [cx - 56 * s, baseY - 38 * s],
      [cx - 26 * s, baseY - 78 * s],
      [cx + 8 * s, baseY - 96 * s],
      [cx + 38 * s, baseY - 68 * s],
      [cx + 76 * s, baseY - 26 * s],
      [cx + 112 * s, baseY + 12],
    ], 0.64, pal.mid, 9)

    // Secondary misty peak shoulder tucked softly behind the spire
    drawCliff([
      [cx - 148 * s, baseY + 12],
      [cx - 102 * s, baseY - 46 * s],
      [cx - 52 * s, baseY - 58 * s],
      [cx - 18 * s, baseY + 12],
    ], 0.34, pal.pale, 4)

    // ─── 2. Monumental S-Curved Dragon-Scale Main Trunk (苍龙虬干) ───
    // Rises cleanly through the center gutter, then arches gracefully leftward
    // into the broad open upper-center sky above the telemetry figures.
    const trunkTopX = cx - 44 * s
    const trunkTopY = H * 0.145
    drawTrunk([
      [cx - 4 * s, baseY - 74 * s],
      [cx + 8 * s, H * 0.76],
      [cx - 2 * s, H * 0.58],
      [cx + 6 * s, H * 0.42],
      [cx - 12 * s, H * 0.27],
      [trunkTopX, trunkTopY],
    ], 11.5 * s, 2.2 * s, 0.86, pal.rich, true)

    // Exposed gnarled root gripping the granite cliff face (盘根错节)
    drawTrunk([
      [cx - 4 * s, baseY - 74 * s],
      [cx - 28 * s, baseY - 56 * s],
      [cx - 52 * s, baseY - 44 * s],
    ], 5.4 * s, 1.4 * s, 0.72, pal.rich, true)
    drawTrunk([
      [cx - 1 * s, baseY - 74 * s],
      [cx + 22 * s, baseY - 58 * s],
      [cx + 46 * s, baseY - 48 * s],
    ], 4.8 * s, 1.3 * s, 0.68, pal.rich, true)

    // ─── 3. Iconic Sweeping Umbrella Boughs (华盖迎客臂) ───
    // Grand left-sweeping welcoming arm reaching gracefully into the open sky
    // between `峰值` and `集群 CPU` (above the live speed figures!)
    drawTrunk([
      [cx - 8 * s, H * 0.29],
      [cx - 58 * s, H * 0.27],
      [cx - 118 * s, H * 0.295],
      [cx - 178 * s, H * 0.27],
      [cx - 224 * s, H * 0.29],
    ], 5.6 * s, 1.2 * s, 0.8, pal.rich, true)

    // Mid-height compact leftward bough in the open corridor
    drawTrunk([
      [cx + 2 * s, H * 0.45],
      [cx - 38 * s, H * 0.44],
      [cx - 82 * s, H * 0.465],
    ], 3.8 * s, 1.0 * s, 0.68, pal.rich, false)

    // Rightward counter-balance upper arm staying cleanly above the CPU gauge
    drawTrunk([
      [cx - 16 * s, H * 0.24],
      [cx + 26 * s, H * 0.195],
      [cx + 66 * s, H * 0.19],
      [cx + 94 * s, H * 0.175],
    ], 4.2 * s, 1.0 * s, 0.74, pal.rich, true)

    // High crown crest forks reaching smoothly near top sky
    drawTrunk([
      [trunkTopX + 12 * s, trunkTopY + 14 * s],
      [trunkTopX - 42 * s, trunkTopY - 8 * s],
      [trunkTopX - 96 * s, trunkTopY + 4 * s],
    ], 3.6 * s, 0.95 * s, 0.72, pal.rich, false)

    drawTrunk([
      [trunkTopX + 4 * s, trunkTopY + 6 * s],
      [trunkTopX + 48 * s, trunkTopY - 12 * s],
      [trunkTopX + 94 * s, trunkTopY - 4 * s],
    ], 3.0 * s, 0.9 * s, 0.66, pal.rich, false)

    // ─── 4. Layered Song-Dynasty Pine-Needle Canopy (层叠松盖) ───
    // Upper crown — wide, serene flat-topped umbrella pads
    drawNeedlePad(trunkTopX - 8 * s, trunkTopY - 6 * s, 24 * s, 0.88, 5, false, -0.02)
    drawNeedlePad(trunkTopX - 72 * s, trunkTopY, 21 * s, 0.84, 4, false, -0.05)
    drawNeedlePad(trunkTopX - 114 * s, trunkTopY + 8 * s, 15 * s, 0.72, 3, true, -0.06)
    drawNeedlePad(trunkTopX + 58 * s, trunkTopY - 8 * s, 20 * s, 0.82, 4, false, 0.04)
    drawNeedlePad(trunkTopX + 102 * s, trunkTopY - 2 * s, 15 * s, 0.7, 3, true, 0.05)

    // Grand left welcoming bough pads (floating in wide open upper-center sky)
    drawNeedlePad(cx - 88 * s, H * 0.275, 22 * s, 0.86, 4, false, -0.03)
    drawNeedlePad(cx - 156 * s, H * 0.27, 20 * s, 0.82, 4, false, -0.04)
    drawNeedlePad(cx - 216 * s, H * 0.285, 16 * s, 0.74, 3, false, -0.06)
    drawNeedlePad(cx - 246 * s, H * 0.292, 12 * s, 0.58, 2, true, -0.04)

    // Rightward upper counter-bough pads
    drawNeedlePad(cx + 42 * s, H * 0.19, 18 * s, 0.8, 4, false, 0.04)
    drawNeedlePad(cx + 88 * s, H * 0.175, 14 * s, 0.7, 3, true, 0.05)

    // Mid-trunk accent pads in the open left corridor
    drawNeedlePad(cx - 64 * s, H * 0.452, 17 * s, 0.72, 3, false, -0.04)
    drawNeedlePad(cx - 94 * s, H * 0.468, 13 * s, 0.56, 3, true, -0.05)
  }

  /** Build the static misty mountains, ridge pines, cold moon & ancient pine cliffs. */
  function buildBackdrop(key: "light" | "dark"): HTMLCanvasElement {
    const pal = PALETTES[key]
    const c = document.createElement("canvas")
    c.width = Math.max(1, canvas.width)
    c.height = Math.max(1, canvas.height)
    const b = c.getContext("2d")
    if (!b) return c
    b.scale(dpr, dpr)

    const r = mulberry32(baseSeed + 37)
    const narrow = W < 640

    // 1. Atmospheric ink-paper sky & valley wash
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
          const n = fbm2(nx * 2.9 + 1.8, ny * 2.3 + 2.1, baseSeed + 53, 4)
          const skyVeil = Math.exp(-((ny / 0.38) ** 2)) * 0.4
          const cloudBand = Math.exp(-(((ny - 0.8) / 0.24) ** 2)) * 0.72
          const amt = clamp((n - 0.25) * 1.75, 0, 1) * clamp(skyVeil + cloudBand, 0, 1.1)
          const idx = (py * washW + px) * 4
          d[idx] = pal.mist[0]
          d[idx + 1] = pal.mist[1]
          d[idx + 2] = pal.mist[2]
          d[idx + 3] = Math.round(amt * (key === "dark" ? 42 : 44) * pal.washAlpha)
        }
      }
      wctx.putImageData(img, 0, 0)
      b.drawImage(wc, 0, 0, W, H)
    }

    // 2. Dark mode: crisp mountain half-moon & sparse cold stars behind the central pine (空山弦月 · 寒星疏落)
    if (pal.moon) {
      // Sparse faint cold mountain stars scattered across the upper night sky
      const starCount = narrow ? 8 : 16
      for (let i = 0; i < starCount; i++) {
        const sx = W * (0.04 + r() * 0.92)
        const sy = H * (0.03 + r() * 0.34)
        const sr = 0.65 + r() * 0.9
        const sa = 0.12 + r() * 0.22
        b.fillStyle = rgba(pal.moon, sa)
        b.beginPath()
        b.arc(sx, sy, sr, 0, Math.PI * 2)
        b.fill()
      }

      const mx = W * (narrow ? 0.68 : 0.405)
      const my = H * 0.165
      const mr = clamp(Math.min(W, H) * 0.072, 22, 34)
      const halo = b.createRadialGradient(mx, my, mr * 0.35, mx, my, mr * 6.4)
      halo.addColorStop(0, rgba(pal.moon, 0.16))
      halo.addColorStop(0.36, rgba(pal.moon, 0.055))
      halo.addColorStop(1, rgba(pal.moon, 0))
      b.fillStyle = halo
      b.fillRect(0, 0, W, H)

      // Painterly quarter/half moon (上弦半月) rendered on an offscreen patch
      const pad = Math.ceil(mr * 1.6)
      const mc = document.createElement("canvas")
      mc.width = pad * 2
      mc.height = pad * 2
      const mg = mc.getContext("2d")
      if (mg) {
        mg.translate(pad, pad)
        mg.rotate(-0.24)

        const disc = mg.createRadialGradient(-mr * 0.2, 0, mr * 0.1, 0, 0, mr)
        disc.addColorStop(0, rgba(pal.moon, 0.48))
        disc.addColorStop(0.84, rgba(pal.moon, 0.36))
        disc.addColorStop(1, rgba(pal.moon, 0))
        mg.fillStyle = disc
        mg.beginPath()
        mg.arc(0, 0, mr, 0, Math.PI * 2)
        mg.fill()

        // Soft terminator carving the eastern half cleanly to 100% transparency
        mg.globalCompositeOperation = "destination-out"
        const term = mg.createLinearGradient(-mr * 0.08, 0, mr * 0.12, 0)
        term.addColorStop(0, "rgba(0,0,0,0)")
        term.addColorStop(0.65, "rgba(0,0,0,0.95)")
        term.addColorStop(1, "rgba(0,0,0,1)")
        mg.fillStyle = term
        mg.fillRect(-mr * 0.1, -pad, pad * 2, pad * 2)

        b.drawImage(mc, mx - pad, my - pad)
      }
    }

    // 3. Layered Huangshan granite peaks rising above the cloud sea
    const { drawRidgePine } = createPinePainter(b, r, pal, [])
    const drawPeakRange = (cfg: {
      baseY: number
      amp: number
      freq: number
      seedOffset: number
      alpha: number
      body: RGB
      crest: RGB
      fadeDepth: number
      cunfa: number
      ridgePines: number
    }) => {
      b.save()
      const step = Math.max(5, Math.round(W / 180))
      const pts: [number, number][] = []
      let minY = H

      for (let x = 0; x <= W + step; x += step) {
        const nx = x / Math.max(W, 1)
        const rightClear = narrow ? 1 : (1 - 0.3 * Math.exp(-(((nx - 0.72) / 0.28) ** 2)))
        const rv = ridgeNoise1(nx * cfg.freq + cfg.seedOffset * 0.13, baseSeed + cfg.seedOffset, 4)
        const swell = 0.56 + 0.44 * Math.sin(nx * Math.PI * 2.1 + cfg.seedOffset * 0.5)
        const y = cfg.baseY - rv * swell * rightClear * cfg.amp
        if (y < minY) minY = y
        pts.push([x, y])
      }

      b.beginPath()
      b.moveTo(0, cfg.baseY + cfg.fadeDepth)
      for (const [x, y] of pts) b.lineTo(x, y)
      b.lineTo(W, cfg.baseY + cfg.fadeDepth)
      b.closePath()

      const grad = b.createLinearGradient(0, minY, 0, Math.min(H, cfg.baseY + cfg.fadeDepth))
      grad.addColorStop(0, rgba(cfg.body, cfg.alpha * pal.washAlpha))
      grad.addColorStop(0.4, rgba(cfg.body, cfg.alpha * 0.54 * pal.washAlpha))
      grad.addColorStop(0.76, rgba(cfg.body, cfg.alpha * 0.14 * pal.washAlpha))
      grad.addColorStop(1, rgba(cfg.body, 0))
      b.fillStyle = grad
      b.fill()

      if (cfg.cunfa > 0) {
        b.save()
        b.clip()
        for (let i = 0; i < cfg.cunfa; i++) {
          const pi = Math.floor(r() * (pts.length - 2)) + 1
          const [px, py] = pts[pi]
          const dir = pts[pi + 1][1] >= pts[pi - 1][1] ? 1 : -1
          const len = cfg.amp * (0.28 + r() * 0.42)
          const ang = Math.PI * 0.5 + dir * (0.2 + r() * 0.35)
          b.strokeStyle = rgba(cfg.crest, cfg.alpha * (0.22 + r() * 0.2) * pal.washAlpha)
          b.lineWidth = 1.0 + r() * 1.6
          b.lineCap = "round"
          b.beginPath()
          b.moveTo(px, py + r() * 4)
          b.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len)
          b.stroke()
        }
        b.restore()
      }

      b.beginPath()
      for (let i = 0; i < pts.length; i++) {
        const [x, y] = pts[i]
        if (i === 0) b.moveTo(x, y)
        else b.lineTo(x, y)
      }
      b.strokeStyle = rgba(cfg.crest, cfg.alpha * 0.6 * pal.washAlpha)
      b.lineWidth = 1.25
      b.stroke()

      // Tiny distant ridge pines perched along high crests
      for (let i = 0; i < cfg.ridgePines; i++) {
        const pi = Math.floor((0.08 + r() * 0.84) * (pts.length - 1))
        const [px, py] = pts[pi]
        drawRidgePine(px, py + 1, 9 + r() * 8, cfg.alpha * 1.35)
      }

      b.restore()
    }

    // Three sweeping panoramic mountain ridges clad in misty pine forests (千里松涛)
    drawPeakRange({
      baseY: H * 0.69,
      amp: H * 0.3,
      freq: 2.6,
      seedOffset: 83,
      alpha: 0.12,
      body: pal.mist,
      crest: pal.pale,
      fadeDepth: H * 0.28,
      cunfa: 16,
      ridgePines: 10,
    })

    drawPeakRange({
      baseY: H * 0.81,
      amp: H * 0.25,
      freq: 2.2,
      seedOffset: 211,
      alpha: 0.17,
      body: pal.pale,
      crest: pal.mid,
      fadeDepth: H * 0.22,
      cunfa: 26,
      ridgePines: 14,
    })

    drawPeakRange({
      baseY: H * 0.91,
      amp: H * 0.16,
      freq: 3.1,
      seedOffset: 347,
      alpha: 0.2,
      body: pal.mid,
      crest: pal.rich,
      fadeDepth: H * 0.14,
      cunfa: 20,
      ridgePines: 12,
    })

    // 4. Monumental central-axis ancient pine rising between the two columns
    const anchors: CanopyAnchor[] = []
    drawCentralPine(b, r, pal, anchors)
    if (key === (isDark ? "dark" : "light") || canopyAnchors.length === 0) {
      canopyAnchors = anchors
    }

    return c
  }

  function ensureBackdrop(key: "light" | "dark"): HTMLCanvasElement {
    return (backdropCache[key] ??= buildBackdrop(key))
  }

  function spawnCranes(
    mode: "initial" | "edge" | "canopy",
    at?: { x: number; y: number; dir?: 1 | -1 },
  ) {
    if (W < 360 || cranes.length >= 6) return
    if (mode === "canopy" && at) {
      const dir = at.dir ?? (at.x < W * 0.5 ? -1 : 1)
      cranes.push({
        x: at.x,
        y: at.y,
        vx: dir * (15 + Math.random() * 5),
        vy: -3.2 - Math.random() * 2.4,
        size: 13.5 + Math.random() * 3.5,
        wingPhase: Math.random() * Math.PI * 2,
        wingSpeed: 2.8 + Math.random() * 0.5,
        glidePhase: Math.random() * Math.PI * 2,
        alpha: 0.72,
        age: 0,
      })
      return
    }

    if (mode === "initial") {
      // Hero pair gliding serenely in the open upper-left sky toward the central pine
      const leftBaseX = W * 0.25
      const leftBaseY = H * 0.13
      const pairSpecs = [
        { dx: 0, dy: 0, size: 15.5, speed: 12.5, alpha: 0.78 },
        { dx: -44, dy: 22, size: 12.2, speed: 11.4, alpha: 0.62 },
      ]
      for (const spec of pairSpecs) {
        cranes.push({
          x: leftBaseX + spec.dx,
          y: leftBaseY + spec.dy,
          vx: spec.speed,
          vy: -0.6 + Math.random() * 1.1,
          size: spec.size,
          wingPhase: Math.random() * Math.PI * 2,
          wingSpeed: 2.4 + Math.random() * 0.45,
          glidePhase: Math.random() * Math.PI * 2,
          alpha: spec.alpha,
          age: 1.5,
        })
      }
      // Distant lone crane soaring high in the right sky for depth
      if (W >= 720) {
        cranes.push({
          x: W * 0.68,
          y: H * 0.085,
          vx: -9.2,
          vy: 0.4,
          size: 9.2,
          wingPhase: Math.random() * Math.PI * 2,
          wingSpeed: 2.3,
          glidePhase: Math.random() * Math.PI * 2,
          alpha: 0.44,
          age: 1.5,
        })
      }
      return
    }

    // Periodic edge arrival: either a soaring pair or a distant lone crane
    const fromLeft = Math.random() < 0.56
    const dir = fromLeft ? 1 : -1
    const distant = Math.random() < 0.42
    const count = !distant && cranes.length <= 4 && Math.random() < 0.62 ? 2 : 1
    const baseX = fromLeft ? -48 : W + 48
    const baseY = H * (distant ? 0.07 + Math.random() * 0.14 : 0.12 + Math.random() * 0.22)
    for (let i = 0; i < count; i++) {
      const baseSize = distant ? 8.5 + Math.random() * 2.5 : 13 + Math.random() * 4
      cranes.push({
        x: baseX - dir * i * (36 + Math.random() * 16),
        y: baseY + i * (16 + Math.random() * 10),
        vx: dir * (distant ? 8.5 + Math.random() * 3 : 11.5 + Math.random() * 4.5),
        vy: (Math.random() - 0.5) * 1.6,
        size: baseSize * (i === 0 ? 1 : 0.84),
        wingPhase: Math.random() * Math.PI * 2,
        wingSpeed: 2.3 + Math.random() * 0.55,
        glidePhase: Math.random() * Math.PI * 2,
        alpha: (distant ? 0.42 : 0.72) * (i === 0 ? 1 : 0.84),
        age: 1.5,
      })
    }
  }

  function buildScene() {
    cranes = []
    spawnCranes("initial")
  }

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
      const g = m.createRadialGradient(0, 0, rx * 0.36, 0, 0, rx)
      g.addColorStop(0, "rgba(0,0,0,0.68)")
      g.addColorStop(0.7, "rgba(0,0,0,0.38)")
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
  }

  function resize(): boolean {
    const rect = canvas.getBoundingClientRect()
    const nw = Math.max(1, Math.round(rect.width))
    const nh = Math.max(1, Math.round(rect.height))
    const ndpr = readDpr()
    if (nw === W && nh === H && ndpr === dpr) return false
    W = nw
    H = nh
    dpr = ndpr
    canvas.width = Math.round(W * dpr)
    canvas.height = Math.round(H * dpr)
    backdropCache = {}
    cloudCache = {}
    canopyAnchors = []
    ensureBackdrop(isDark ? "dark" : "light")
    buildScene()
    measure()
    renderFrame(performance.now())
    return true
  }

  function stepSim(dt: number) {
    simTime += dt

    // Damped spring breeze for gentle cloud-sea drift
    const spring = -4.2 * windSway - 2.6 * windVel
    windVel += spring * dt
    windSway += windVel * dt

    // Red-crowned cranes gliding serenely across the mountain sky
    nextCrane -= dt
    if (nextCrane <= 0) {
      spawnCranes("edge")
      nextCrane = 9 + Math.random() * 8
    }
    for (let i = cranes.length - 1; i >= 0; i--) {
      const c = cranes[i]
      c.age += dt
      c.glidePhase += dt * 0.55
      // Alternate smooth soaring glides with unhurried wingbeats
      const beatRate = 0.62 + 0.38 * Math.sin(c.glidePhase)
      c.wingPhase += c.wingSpeed * beatRate * dt
      // Gently level out cranes that launched upward from the pine canopy
      if (c.vy < -0.6) c.vy = lerp(c.vy, -0.35, dt * 0.65)
      c.x += (c.vx + windSway * 6) * dt
      c.y += (c.vy + Math.sin(c.wingPhase - 0.8) * 2.4) * dt
      if (c.x < -90 || c.x > W + 90 || c.y < -50 || c.y > H + 50) {
        cranes.splice(i, 1)
      }
    }
  }

  function drawClouds(pal: Palette, key: "light" | "dark", alphaMul: number) {
    const clouds = ensureClouds(key)
    const farH = H * 0.44
    const farY = H * 0.56
    const farOff = ((simTime * 5.2 + windSway * 16) % W + W) % W
    ctx.save()
    ctx.globalAlpha = pal.washAlpha * alphaMul
    ctx.drawImage(clouds.far, farOff - W, farY, W, farH)
    ctx.drawImage(clouds.far, farOff, farY, W, farH)

    const nearH = H * 0.34
    const nearY = H * 0.67
    const nearOff = ((simTime * 9.8 + windSway * 24) % W + W) % W
    ctx.globalAlpha = pal.washAlpha * 0.85 * alphaMul
    ctx.drawImage(clouds.near, nearOff - W, nearY, W, nearH)
    ctx.drawImage(clouds.near, nearOff, nearY, W, nearH)
    ctx.restore()
  }

  /**
   * Draw an expressive Song-dynasty ink-wash red-crowned crane (写意丹顶鹤):
   * pale ivory-mist body & wing coverts, crisp dark-ink primary wingtips,
   * dark tail tertials, slender outstretched neck & trailing twin legs,
   * and an authentic dot of cinnabar red on the crown.
   */
  function drawCrane(c: Crane, pal: Palette) {
    const dir = c.vx >= 0 ? 1 : -1
    const s = c.size
    const fadeIn = clamp(c.age / 0.8, 0, 1)
    const a = c.alpha * fadeIn * pal.inkAlpha
    if (a <= 0.01) return

    // Asymmetric graceful wingbeat: arched glide mixed with unhurried flap
    const beat = Math.sin(c.wingPhase) * (0.62 + 0.38 * Math.sin(c.glidePhase))
    const frontTipY = -s * 0.36 + beat * s * 0.62
    const backTipY = -s * 0.44 - beat * s * 0.42

    ctx.save()
    ctx.translate(c.x, c.y)
    ctx.scale(dir, 1)
    ctx.lineCap = "round"
    ctx.lineJoin = "round"

    // 1. Farther (back) wing — pale plumage wash with dark ink primary tips
    ctx.beginPath()
    ctx.moveTo(s * 0.14, -s * 0.06)
    ctx.quadraticCurveTo(-s * 0.08, backTipY - s * 0.24, -s * 0.62, backTipY)
    ctx.quadraticCurveTo(-s * 0.26, backTipY * 0.35 + s * 0.04, -s * 0.2, s * 0.02)
    ctx.closePath()
    ctx.fillStyle = rgba(pal.cloudLight, a * (isDark ? 0.46 : 0.72))
    ctx.fill()
    ctx.strokeStyle = rgba(pal.pale, a * 0.7)
    ctx.lineWidth = Math.max(0.85, s * 0.065)
    ctx.stroke()

    // Back wing dark primary wingtip feathers
    ctx.strokeStyle = rgba(pal.mid, a * 0.85)
    ctx.lineWidth = Math.max(0.95, s * 0.075)
    ctx.beginPath()
    ctx.moveTo(-s * 0.34, backTipY * 0.72)
    ctx.quadraticCurveTo(-s * 0.5, backTipY - s * 0.04, -s * 0.66, backTipY + s * 0.03)
    ctx.stroke()

    // 2. Trailing slender twin crane legs (长足后伸)
    ctx.strokeStyle = rgba(pal.mid, a * 0.75)
    ctx.lineWidth = Math.max(0.75, s * 0.055)
    ctx.beginPath()
    ctx.moveTo(-s * 0.34, s * 0.06)
    ctx.lineTo(-s * 1.18, s * 0.14)
    ctx.moveTo(-s * 0.32, s * 0.09)
    ctx.lineTo(-s * 1.12, s * 0.21)
    ctx.stroke()

    // 3. Soft ivory-mist crane torso & dark ink tail tertials (墨尾羽)
    ctx.beginPath()
    ctx.ellipse(-s * 0.06, s * 0.02, s * 0.36, s * 0.14, -0.06, 0, Math.PI * 2)
    ctx.fillStyle = rgba(pal.cloudLight, a * (isDark ? 0.72 : 0.9))
    ctx.fill()
    ctx.strokeStyle = rgba(pal.mid, a * 0.58)
    ctx.lineWidth = Math.max(0.8, s * 0.06)
    ctx.stroke()

    // Signature dark ink tail plume tuft
    ctx.fillStyle = rgba(pal.deep, a * 0.86)
    ctx.beginPath()
    ctx.moveTo(-s * 0.26, -s * 0.03)
    ctx.quadraticCurveTo(-s * 0.44, -s * 0.06, -s * 0.52, s * 0.05)
    ctx.quadraticCurveTo(-s * 0.38, s * 0.12, -s * 0.24, s * 0.08)
    ctx.closePath()
    ctx.fill()

    // 4. Long slender outstretched neck, dark throat accent & pointed beak
    ctx.strokeStyle = rgba(pal.cloudLight, a * (isDark ? 0.82 : 0.92))
    ctx.lineWidth = Math.max(1.5, s * 0.13)
    ctx.beginPath()
    ctx.moveTo(s * 0.24, -s * 0.01)
    ctx.quadraticCurveTo(s * 0.62, -s * 0.06, s * 0.92, -s * 0.11)
    ctx.stroke()

    // Dark ink neck line & beak (鹤颈墨线与长喙)
    ctx.strokeStyle = rgba(pal.deep, a * 0.82)
    ctx.lineWidth = Math.max(0.95, s * 0.075)
    ctx.beginPath()
    ctx.moveTo(s * 0.34, s * 0.02)
    ctx.quadraticCurveTo(s * 0.64, -s * 0.04, s * 0.94, -s * 0.11)
    ctx.lineTo(s * 1.18, -s * 0.12)
    ctx.stroke()

    // Authentic cinnabar crown dot (丹顶)
    ctx.fillStyle = rgba(pal.crown, Math.min(1, a * 1.25))
    ctx.beginPath()
    ctx.arc(s * 0.92, -s * 0.15, Math.max(1.1, s * 0.095), 0, Math.PI * 2)
    ctx.fill()

    // 5. Near (front) sweeping wing — luminous upper covert + crisp ink primary tips
    ctx.beginPath()
    ctx.moveTo(s * 0.18, -s * 0.02)
    ctx.quadraticCurveTo(s * 0.34, frontTipY * 0.88 - s * 0.18, -s * 0.08, frontTipY)
    ctx.quadraticCurveTo(-s * 0.34, frontTipY + s * 0.08, -s * 0.42, frontTipY + s * 0.16)
    ctx.quadraticCurveTo(-s * 0.18, frontTipY * 0.35 + s * 0.1, -s * 0.22, s * 0.06)
    ctx.closePath()
    ctx.fillStyle = rgba(pal.cloudLight, a * (isDark ? 0.66 : 0.88))
    ctx.fill()
    ctx.strokeStyle = rgba(pal.mid, a * 0.65)
    ctx.lineWidth = Math.max(0.85, s * 0.065)
    ctx.stroke()

    // Sweeping dark ink primary wingtip feathers (墨梢飞羽)
    ctx.strokeStyle = rgba(pal.deep, a * 0.92)
    ctx.lineWidth = Math.max(1.1, s * 0.085)
    ctx.beginPath()
    ctx.moveTo(s * 0.1, frontTipY * 0.72)
    ctx.quadraticCurveTo(-s * 0.14, frontTipY - s * 0.02, -s * 0.44, frontTipY + s * 0.15)
    ctx.moveTo(-s * 0.02, frontTipY * 0.6)
    ctx.quadraticCurveTo(-s * 0.22, frontTipY + s * 0.05, -s * 0.48, frontTipY + s * 0.22)
    ctx.stroke()

    ctx.restore()
  }

  function renderFrame(nowMs: number) {
    if (!W || !H) return

    let transT = 1
    if (themeTrans) {
      transT = clamp((nowMs - themeTrans.start) / Math.max(1, themeTrans.duration), 0, 1)
      currentPal = blendPalette(themeTrans.from, themeTrans.to, smoothstep(transT))
      if (transT >= 1) themeTrans = null
    }
    const pal = currentPal
    const activeKey: "light" | "dark" = isDark ? "dark" : "light"

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)

    // 1. Static backdrop (cross-fade across theme switch)
    if (themeTrans && transT < 1) {
      const prevKey: "light" | "dark" = activeKey === "dark" ? "light" : "dark"
      const prevBack = ensureBackdrop(prevKey)
      const nextBack = ensureBackdrop(activeKey)
      ctx.save()
      ctx.globalAlpha = 1 - smoothstep(transT)
      ctx.drawImage(prevBack, 0, 0, W, H)
      ctx.globalAlpha = smoothstep(transT)
      ctx.drawImage(nextBack, 0, 0, W, H)
      ctx.restore()
    } else {
      ctx.drawImage(ensureBackdrop(activeKey), 0, 0, W, H)
    }

    // 2. Drifting mountain cloud sea
    drawClouds(pal, activeKey, 1)

    // 3. Gliding red-crowned cranes (松鹤延年)
    for (const c of cranes) drawCrane(c, pal)

    // 4. Text legibility protection over [data-ink-dim] boxes
    if (dimMaskCanvas) {
      ctx.save()
      ctx.globalCompositeOperation = "destination-out"
      ctx.drawImage(dimMaskCanvas, 0, 0, W, H)
      ctx.restore()
    }
  }

  function loop(nowMs: number) {
    if (destroyed) return
    rafId = requestAnimationFrame(loop)
    if (!visible || document.hidden) {
      lastFrameMs = nowMs
      return
    }
    if (frameInterval > 0 && nowMs - lastDrawMs < frameInterval - 1) return
    const dt = lastFrameMs ? Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000)) : 0.016
    lastFrameMs = nowMs
    lastDrawMs = nowMs
    if (!reducedMotion.matches) stepSim(dt)
    renderFrame(nowMs)
  }

  function onPointerMove(e: PointerEvent) {
    if (reducedMotion.matches || !W || !H) return
    const rect = canvas.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top
    if (x < 0 || x > W || y < 0 || y > H) return
    const now = performance.now()
    // Brushing past the pine canopy occasionally launches a serene crane (松间起鹤)
    if (now - lastPtrCrane > 4500 && cranes.length < 5) {
      for (const a of canopyAnchors) {
        if (Math.hypot(x - a.x, y - a.y) < 95) {
          lastPtrCrane = now
          spawnCranes("canopy", {
            x: a.x,
            y: a.y - 6,
            dir: x < W * 0.48 ? -1 : 1,
          })
          windVel += x < W * 0.5 ? 0.35 : -0.35
          break
        }
      }
    }
  }

  const ro = new ResizeObserver(() => resize())
  ro.observe(canvas)
  const io = new IntersectionObserver(
    (entries) => {
      visible = entries[0]?.isIntersecting ?? true
    },
    { threshold: 0 },
  )
  io.observe(canvas)
  window.addEventListener("pointermove", onPointerMove, { passive: true })

  resize()
  if (reducedMotion.matches) {
    renderFrame(performance.now())
  } else {
    rafId = requestAnimationFrame(loop)
  }

  return {
    canvas,
    setTheme(dark: boolean, duration = 0) {
      if (dark === isDark && !themeTrans) return
      isDark = dark
      const nextPal = PALETTES[dark ? "dark" : "light"]
      if (duration > 0 && !reducedMotion.matches) {
        themeTrans = { from: { ...currentPal }, to: nextPal, start: performance.now(), duration }
      } else {
        themeTrans = null
        currentPal = nextPal
      }
      if (W > 0 && H > 0) {
        ensureBackdrop(dark ? "dark" : "light")
        renderFrame(performance.now())
      }
    },
    breeze(at?: { x: number; y: number }, strength = 1) {
      const dir = at && W > 0 ? (at.x < W * 0.5 ? 1 : -1) : 1
      windVel += dir * 0.9 * strength
      if (!reducedMotion.matches && W > 0 && H > 0 && canopyAnchors.length > 0 && cranes.length < 6) {
        const a = canopyAnchors[Math.floor(Math.random() * canopyAnchors.length)]
        spawnCranes("canopy", { x: a.x, y: a.y - 8, dir: dir > 0 ? 1 : -1 })
      }
    },
    measure,
    sync() {
      if (destroyed) return
      if (!resize()) {
        measure()
        if (W > 0 && H > 0) renderFrame(performance.now())
      }
    },
    destroy() {
      destroyed = true
      cancelAnimationFrame(rafId)
      ro.disconnect()
      io.disconnect()
      window.removeEventListener("pointermove", onPointerMove)
      backdropCache = {}
      cloudCache = {}
      dimMaskCanvas = null
    },
  }
}
