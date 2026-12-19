import { memo, useEffect, useMemo, useRef, useState } from "react"

import { Flag, hasFlag } from "@/components/Flag"
import type { Node } from "@/lib/api"
import { countryName } from "@/lib/countries"
import { LAND_BITS, LAND_H, LAND_W } from "@/lib/land"
import { registerMapSync } from "@/lib/palette"
import { placeOf } from "@/lib/places"

/**
 * Unpack the 360x180 1-bit Natural Earth land mask once on first use.
 * Row 0 = 90°N, col 0 = 180°W.
 */
let landBytes: Uint8Array | null = null
function unpackLand(): Uint8Array {
  if (landBytes) return landBytes
  const bin = atob(LAND_BITS)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  landBytes = out
  return out
}

function isLandCell(bytes: Uint8Array, lonDeg: number, latDeg: number): boolean {
  const col = ((Math.floor(lonDeg + 180) % LAND_W) + LAND_W) % LAND_W
  const row = Math.min(LAND_H - 1, Math.max(0, Math.floor(90 - latDeg)))
  const raw = (r: number) => {
    const bit = r * LAND_W + col
    return ((bytes[bit >> 3] >> (7 - (bit & 7))) & 1) === 1
  }
  // Row 106 (16°S) in Natural Earth 1:110m has a well-known antimeridian ocean
  // fill artifact from Fiji; confirm against adjacent rows so real continents stay intact.
  if (row === 106) return raw(105) || raw(107)
  return raw(row)
}

/**
 * Spacious East-Asia-centered curved world projection (150°E central meridian,
 * cutting cleanly down mid-Atlantic at 30°W). Trimming uninhabited polar ice
 * and southern ocean gives Europe, East Asia, Oceania, and the Americas
 * generous scale and breathing room.
 */
const CENTER_LON = 150
const LAT_MAX = 68
const LAT_MIN = -48
const LAT_MID = (LAT_MAX + LAT_MIN) * 0.5
const LAT_HALF = (LAT_MAX - LAT_MIN) * 0.5

function wrapDeltaLon(lon: number): number {
  let d = ((lon - CENTER_LON + 180) % 360 + 360) % 360 - 180
  if (d === -180) d = 180
  return d
}

function ovalHalfWidth(lat: number): number {
  // Gentle high-latitude curve so Europe & North America stay wide and uncrowded
  const phi = Math.max(-1, Math.min(1, lat / 90))
  return Math.sqrt(Math.max(0.25, 1 - 0.28 * phi * phi))
}

function project(lat: number, lon: number, w: number, h: number): [number, number] {
  const padX = 8
  const padY = 8
  const rx = (w - padX * 2) * 0.5
  const ry = (h - padY * 2) * 0.5
  const cx = w * 0.5
  const cy = h * 0.5
  const dlon = wrapDeltaLon(lon)
  const nx = (dlon / 180) * ovalHalfWidth(lat)
  const ny = (LAT_MID - lat) / LAT_HALF
  return [cx + nx * rx, cy + ny * ry]
}

type MapMarker = {
  code: string
  count: number
  online: number
  lat: number
  lon: number
}

type PlacedMarker = MapMarker & {
  x: number
  y: number
  phase: number
}

type ClickRipple = {
  x: number
  y: number
  start: number
  color: string
}

type MapColors = {
  bg: string
  fg: string
  muted: string
  ink: string
  marker: string
  offline: string
  dark: boolean
}

function readColors(el: Element): MapColors {
  const s = getComputedStyle(el)
  const get = (name: string, fb: string) => s.getPropertyValue(name).trim() || fb
  return {
    bg: get("--background", "#f6f2e8"),
    fg: get("--foreground", "#1e1d1a"),
    muted: get("--muted-foreground", "#635e54"),
    ink: get("--ink", "#34312c"),
    marker: get("--marker", "#b5382a"),
    offline: get("--offline", "#8c8578"),
    dark: document.documentElement.classList.contains("dark"),
  }
}

function markerPhase(code: string): number {
  let h = 0
  for (const c of code) h = (h * 31 + c.charCodeAt(0)) % 997
  return h / 997
}

/** Place each country dot at its exact projected geographic coordinates. */
function placeMarkers(markers: MapMarker[], w: number, h: number): PlacedMarker[] {
  return markers.map((m) => {
    const [x, y] = project(m.lat, m.lon, w, h)
    return { ...m, x, y, phase: markerPhase(m.code) }
  })
}

/**
 * Paint the static antique ink-wash world map (oval graticule + soft ink-wash
 * continents + woodblock coastline stipple) onto an offscreen canvas once per
 * size and theme.
 */
function renderStaticMap(w: number, h: number, dpr: number, colors: MapColors): HTMLCanvasElement {
  const c = document.createElement("canvas")
  c.width = Math.max(1, Math.round(w * dpr))
  c.height = Math.max(1, Math.round(h * dpr))
  const ctx = c.getContext("2d")
  if (!ctx) return c
  ctx.scale(dpr, dpr)

  const bytes = unpackLand()
  const inkRgb = colors.dark ? "226,220,208" : "36,34,29"

  const traceOval = (inset = 0) => {
    const steps = 48
    ctx.beginPath()
    for (let i = 0; i <= steps; i++) {
      const lat = LAT_MAX - (i / steps) * (LAT_MAX - LAT_MIN)
      const [x, y] = project(lat, CENTER_LON + 179.99, w - inset * 2, h - inset * 2)
      if (i === 0) ctx.moveTo(x + inset, y + inset)
      else ctx.lineTo(x + inset, y + inset)
    }
    for (let i = 0; i <= steps; i++) {
      const lat = LAT_MIN + (i / steps) * (LAT_MAX - LAT_MIN)
      const [x, y] = project(lat, CENTER_LON - 179.99, w - inset * 2, h - inset * 2)
      ctx.lineTo(x + inset, y + inset)
    }
    ctx.closePath()
  }

  traceOval(0)
  ctx.save()
  const veil = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.14, w * 0.5, h * 0.5, w * 0.52)
  if (colors.dark) {
    veil.addColorStop(0, "rgba(20,21,19,0.5)")
    veil.addColorStop(0.75, "rgba(20,21,19,0.26)")
    veil.addColorStop(1, "rgba(20,21,19,0)")
  } else {
    veil.addColorStop(0, "rgba(246,242,232,0.6)")
    veil.addColorStop(0.75, "rgba(246,242,232,0.32)")
    veil.addColorStop(1, "rgba(246,242,232,0)")
  }
  ctx.fillStyle = veil
  ctx.fill()
  ctx.clip()

  // Antique meridian & parallel graticule lines fading softly toward the edges
  ctx.strokeStyle = `rgba(${inkRgb},${colors.dark ? 0.075 : 0.075})`
  ctx.lineWidth = 0.75
  for (const lat of [-30, 0, 30, 60]) {
    ctx.beginPath()
    for (let d = -180; d <= 180; d += 6) {
      const [x, y] = project(lat, CENTER_LON + d, w, h)
      if (d === -180) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  for (let d = -150; d <= 150; d += 30) {
    ctx.beginPath()
    for (let lat = LAT_MIN; lat <= LAT_MAX; lat += 4) {
      const [x, y] = project(lat, CENTER_LON + d, w, h)
      if (lat === LAT_MIN) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }

  // Spacious hex-staggered ink stipple + soft watercolor landmass wash
  const stepLat = w < 380 ? 3.4 : 2.9
  const stepLon = w < 380 ? 3.4 : 2.9
  const washR = Math.max(3.6, (w / 112) * 1.15)
  const dotR = Math.max(1.2, w / 365)

  // Pass A: soft wet-ink landmass wash (淡墨拓染)
  ctx.fillStyle = `rgba(${inkRgb},${colors.dark ? 0.14 : 0.11})`
  ctx.beginPath()
  for (let lat = LAT_MAX - 1, row = 0; lat >= LAT_MIN; lat -= stepLat, row++) {
    const offset = (row & 1) ? stepLon * 0.5 : 0
    for (let d = -179 + offset; d <= 179; d += stepLon) {
      const lon = CENTER_LON + d
      if (!isLandCell(bytes, lon, lat)) continue
      const [x, y] = project(lat, lon, w, h)
      ctx.moveTo(x + washR, y)
      ctx.arc(x, y, washR, 0, Math.PI * 2)
    }
  }
  ctx.fill()

  // Pass B: airy interior ink stipple
  const coastal: [number, number][] = []
  ctx.fillStyle = `rgba(${inkRgb},${colors.dark ? 0.28 : 0.25})`
  ctx.beginPath()
  for (let lat = LAT_MAX - 1, row = 0; lat >= LAT_MIN; lat -= stepLat, row++) {
    const offset = (row & 1) ? stepLon * 0.5 : 0
    for (let d = -179 + offset; d <= 179; d += stepLon) {
      const lon = CENTER_LON + d
      if (!isLandCell(bytes, lon, lat)) continue
      const [x, y] = project(lat, lon, w, h)
      const isEdge =
        !isLandCell(bytes, lon + stepLon, lat) ||
        !isLandCell(bytes, lon - stepLon, lat) ||
        !isLandCell(bytes, lon, lat + stepLat) ||
        !isLandCell(bytes, lon, lat - stepLat)
      if (isEdge) coastal.push([x, y])
      else {
        ctx.moveTo(x + dotR, y)
        ctx.arc(x, y, dotR, 0, Math.PI * 2)
      }
    }
  }
  ctx.fill()

  // Pass C: crisp woodblock coastline stipple
  const edgeR = dotR * 1.15
  ctx.fillStyle = `rgba(${inkRgb},${colors.dark ? 0.54 : 0.52})`
  ctx.beginPath()
  for (const [x, y] of coastal) {
    ctx.moveTo(x + edgeR, y)
    ctx.arc(x, y, edgeR, 0, Math.PI * 2)
  }
  ctx.fill()

  ctx.restore()

  return c
}

/**
 * Pure, borderless antique Chinese ink-wash flat world map ("坤舆墨图"):
 * clean woodblock continents with breathing cinnabar seal dots, generous
 * magnetic hover/click targeting, and spreading cinnabar ink ripples on click.
 */
export const InkMap = memo(function InkMap({ nodes, selected, onPick }: {
  nodes: Node[]
  selected: string | null
  onPick: (code: string | null) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [hovered, setHovered] = useState<(PlacedMarker & { w: number; h: number }) | null>(null)
  const hoveredRef = useRef<PlacedMarker | null>(null)
  const selectedRef = useRef<string | null>(selected)
  const onPickRef = useRef(onPick)
  const ripplesRef = useRef<ClickRipple[]>([])

  useEffect(() => {
    selectedRef.current = selected
    onPickRef.current = onPick
  }, [selected, onPick])

  const markers = useMemo(() => {
    const by = new Map<string, { code: string; count: number; online: number }>()
    for (const n of nodes) {
      if (!n.country) continue
      const code = n.country.toUpperCase()
      const r = by.get(code) ?? { code, count: 0, online: 0 }
      r.count++
      if (n.online) r.online++
      by.set(code, r)
    }
    return [...by.values()]
      .sort((a, b) => b.count - a.count)
      .flatMap<MapMarker>((r) => {
        const place = placeOf(r.code)
        return place ? [{ ...r, lat: place[0], lon: place[1] }] : []
      })
  }, [nodes])

  const markersRef = useRef(markers)
  useEffect(() => {
    markersRef.current = markers
  }, [markers])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const maybeCtx = canvas.getContext("2d")
    if (!maybeCtx) return
    const ctx: CanvasRenderingContext2D = maybeCtx

    const reduced = matchMedia("(prefers-reduced-motion: reduce)")
    let W = 0
    let H = 0
    let dpr = 1
    let colors = readColors(canvas)
    let staticMap: HTMLCanvasElement | null = null
    let staticKey = ""
    let placed: PlacedMarker[] = []
    let rafId = 0
    let visible = true
    let lastDraw = 0

    function syncSize() {
      const rect = canvas!.getBoundingClientRect()
      const nw = Math.round(rect.width)
      const nh = Math.round(rect.height)
      const ndpr = Math.min(2, window.devicePixelRatio || 1)
      if (nw <= 0 || nh <= 0) return
      if (nw !== W || nh !== H || ndpr !== dpr) {
        W = nw
        H = nh
        dpr = ndpr
        canvas!.width = Math.round(W * dpr)
        canvas!.height = Math.round(H * dpr)
        staticMap = null
      }
      placed = placeMarkers(markersRef.current, W, H)
    }

    function draw(now: number) {
      if (!W || !H) return
      const root = document.documentElement
      const blending = root.classList.contains("palette-fade")
      if (blending || colors.dark !== root.classList.contains("dark")) {
        colors = readColors(canvas!)
      }

      const key = `${W}x${H}@${dpr}:${colors.dark ? 1 : 0}`
      if (!staticMap || staticKey !== key) {
        staticMap = renderStaticMap(W, H, dpr, colors)
        staticKey = key
      }

      placed = placeMarkers(markersRef.current, W, H)

      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas!.width, canvas!.height)
      ctx.drawImage(staticMap, 0, 0)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      const sec = now * 0.001
      const sel = selectedRef.current
      const hov = hoveredRef.current?.code ?? null

      for (const m of placed) {
        const isSel = m.code === sel
        const isHov = m.code === hov
        const dimmed = sel !== null && !isSel && !isHov
        const hasOnline = m.online > 0
        const color = hasOnline ? colors.marker : colors.offline
        const baseR = isSel ? 5.2 : isHov ? 4.9 : Math.min(4.6, 3.3 + Math.log2(m.count + 1) * 0.55)

        // Serene ink-ripple breathing halo
        if (hasOnline && !reduced.matches && !dimmed) {
          const cycle = (sec * 0.42 + m.phase) % 1
          const ringR = baseR + cycle * (isSel || isHov ? 13 : 9.5)
          const ringA = (1 - cycle) * (isSel || isHov ? 0.56 : 0.34)
          ctx.beginPath()
          ctx.arc(m.x, m.y, ringR, 0, Math.PI * 2)
          ctx.strokeStyle = color
          ctx.globalAlpha = ringA
          ctx.lineWidth = isSel || isHov ? 1.4 : 1.0
          ctx.stroke()
          ctx.globalAlpha = 1
        }

        // Crisp double-ring highlight when selected or hovered
        if (isSel || isHov) {
          ctx.beginPath()
          ctx.arc(m.x, m.y, baseR + 3.4, 0, Math.PI * 2)
          ctx.strokeStyle = color
          ctx.globalAlpha = isSel ? 0.9 : 0.58
          ctx.lineWidth = 1.3
          ctx.stroke()
          ctx.globalAlpha = 1
        }

        // Paper halo behind the seal dot
        ctx.beginPath()
        ctx.arc(m.x, m.y, baseR + 1.5, 0, Math.PI * 2)
        ctx.fillStyle = colors.bg
        ctx.globalAlpha = dimmed ? 0.35 : 0.78
        ctx.fill()

        // Core cinnabar seal dot
        ctx.beginPath()
        ctx.arc(m.x, m.y, baseR, 0, Math.PI * 2)
        ctx.fillStyle = color
        ctx.globalAlpha = dimmed ? 0.35 : 1
        ctx.fill()
        ctx.globalAlpha = 1
      }

      // Expanding cinnabar ink ripples on click
      const rips = ripplesRef.current
      for (let i = rips.length - 1; i >= 0; i--) {
        const rp = rips[i]
        const t = (now - rp.start) / 680
        if (t >= 1) {
          rips.splice(i, 1)
          continue
        }
        const ease = 1 - (1 - t) ** 3
        ctx.beginPath()
        ctx.arc(rp.x, rp.y, 4 + ease * 26, 0, Math.PI * 2)
        ctx.strokeStyle = rp.color
        ctx.globalAlpha = (1 - t) * 0.75
        ctx.lineWidth = 1.6 * (1 - t * 0.5)
        ctx.stroke()
        ctx.globalAlpha = 1
      }
    }

    function loop(now: number) {
      rafId = requestAnimationFrame(loop)
      if (!visible || document.hidden) return
      if (now - lastDraw < 32) return
      lastDraw = now
      draw(now)
    }

    function hitTest(clientX: number, clientY: number): PlacedMarker | null {
      const rect = canvas!.getBoundingClientRect()
      const x = clientX - rect.left
      const y = clientY - rect.top
      let best: PlacedMarker | null = null
      let bestDist = 14
      for (const m of placed) {
        const d = Math.hypot(m.x - x, m.y - y)
        if (d < bestDist) {
          bestDist = d
          best = m
        }
      }
      return best
    }

    const onMove = (e: PointerEvent) => {
      const hit = hitTest(e.clientX, e.clientY)
      if (hoveredRef.current?.code !== hit?.code) {
        hoveredRef.current = hit
        setHovered(hit ? { ...hit, w: canvas!.clientWidth || 560, h: canvas!.clientHeight || 308 } : null)
        canvas!.style.cursor = hit ? "pointer" : "default"
        if (reduced.matches) draw(performance.now())
      }
    }

    const onLeave = () => {
      if (hoveredRef.current !== null) {
        hoveredRef.current = null
        setHovered(null)
        canvas!.style.cursor = "default"
        if (reduced.matches) draw(performance.now())
      }
    }

    const onClick = (e: MouseEvent) => {
      const hit = hitTest(e.clientX, e.clientY)
      if (!hit) return
      ripplesRef.current.push({
        x: hit.x,
        y: hit.y,
        start: performance.now(),
        color: hit.online > 0 ? colors.marker : colors.offline,
      })
      const next = selectedRef.current === hit.code ? null : hit.code
      onPickRef.current(next)
      if (reduced.matches) draw(performance.now())
    }

    const ro = new ResizeObserver(() => {
      syncSize()
      draw(performance.now())
    })
    ro.observe(canvas)

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true
      },
      { threshold: 0 },
    )
    io.observe(canvas)

    canvas.addEventListener("pointermove", onMove)
    canvas.addEventListener("pointerleave", onLeave)
    canvas.addEventListener("click", onClick)

    syncSize()
    draw(performance.now())
    registerMapSync(() => draw(performance.now()))
    if (!reduced.matches) {
      rafId = requestAnimationFrame(loop)
    }

    return () => {
      registerMapSync(null)
      cancelAnimationFrame(rafId)
      ro.disconnect()
      io.disconnect()
      canvas.removeEventListener("pointermove", onMove)
      canvas.removeEventListener("pointerleave", onLeave)
      canvas.removeEventListener("click", onClick)
    }
  }, [])

  return (
    <div data-sky-ignore="" data-pond-ignore="" className="flex min-w-0 flex-col items-center lg:items-end">
      <div data-ink-dim="" className="relative aspect-[1.92/1] w-full max-w-[39rem]">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`红梅舆图：${markers.map((m) => `${countryName(m.code)} ${m.count} 台`).join("，") || "暂无地区节点"}`}
          className="size-full select-none"
        />
        {hovered && (
          <div
            style={{
              left: `${Math.max(14, Math.min(86, (hovered.x / hovered.w) * 100))}%`,
              top: `${Math.max(14, (hovered.y / hovered.h) * 100)}%`,
            }}
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-[calc(100%+13px)] rounded-[5px] border border-border/90 bg-popover/96 px-2.5 py-1 text-xs whitespace-nowrap shadow-sm backdrop-blur-[2px]"
          >
            <span className="inline-flex items-center gap-1.5">
              {hasFlag(hovered.code) && <Flag code={hovered.code} className="h-2.5 w-3.5 rounded-[2px]" />}
              <span className="font-medium text-foreground">{countryName(hovered.code)}</span>
              <span className="tnum text-muted-foreground">
                {hovered.count} 台
                {hovered.online < hovered.count ? ` · ${hovered.online} 在线` : ""}
              </span>
            </span>
          </div>
        )}
      </div>

      {/* Quiet antique map colophon beneath the map */}
      <div data-ink-dim="" className="mt-1.5 flex h-5 w-full max-w-[39rem] items-center justify-end gap-3 px-2 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="ink-seal text-[10px]" aria-hidden>梅</span>
          <span className="font-serif-ink tracking-wider">红梅舆图</span>
          {markers.length > 0 && <span className="tnum opacity-75">· {markers.length} 地</span>}
        </span>
      </div>
    </div>
  )
})
