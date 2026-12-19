/**
 * The ghost realm behind the page: ascii-ghost's scene, started on a canvas that
 * fills the head of the page, behind the header and the overview. It paints its
 * own sky, graveyard and fog. Its wraiths fade as they pass under text marked
 * `data-sky-dim`, re-measured whenever the head of the page changes.
 */

import type { Sky } from "@/vendor/ascii-ghost/scene.js"

let sky: Sky | null = null

const root = document.documentElement

/**
 * How often the character scene is drawn: 30 frames a second rather than the
 * display's 60 or 120. Ghosts drift slowly enough that 30 reads as smooth,
 * keeping the main thread free for the globe and live figures on phones.
 */
export const SCENE_FPS = 30

const COARSE = matchMedia("(pointer: coarse), (max-width: 639px)")

/**
 * The pixel density the character scene is drawn at: 1x on a phone (coarse
 * pointer or narrow window), 2x on desktop. Read on each resize.
 */
export const sceneDpr = () => (COARSE.matches ? 1 : 2)

/**
 * Calls `measure` once a frame at most whenever the head of the page, `host`,
 * may have moved what lies over the scene: resize, DOM mutations, horizontal
 * scrolling inside `host`, or font loading. Rolling figures (`data-roll`) and
 * pure text updates settle before re-measuring to avoid layout thrashing.
 */
const SETTLE_MS = 150
function followLayout(host: Element, measure: () => void): () => void {
  let frame = 0
  let settle: ReturnType<typeof setTimeout> | undefined
  const soon = () => {
    if (!frame) {
      frame = requestAnimationFrame(() => {
        frame = 0
        measure()
      })
    }
  }
  const sized = new ResizeObserver(soon)
  sized.observe(host)
  const changed = new MutationObserver((records) => {
    for (const { type, target } of records) {
      if (type === "characterData") continue
      const el = target instanceof Element ? target : target.parentElement
      if (!el?.closest("[data-roll]")) return soon()
    }
    clearTimeout(settle)
    settle = setTimeout(soon, SETTLE_MS)
  })
  changed.observe(host, { childList: true, subtree: true, characterData: true })
  host.addEventListener("scroll", soon, { capture: true, passive: true })
  document.fonts?.addEventListener("loadingdone", soon)
  return () => {
    sized.disconnect()
    changed.disconnect()
    host.removeEventListener("scroll", soon, { capture: true })
    document.fonts?.removeEventListener("loadingdone", soon)
    clearTimeout(settle)
    if (frame) cancelAnimationFrame(frame)
  }
}

/**
 * The realm's palette follows the page's: over `duration` milliseconds it blends
 * from one to the other frame by frame, in the same ease as the page's colours.
 */
export function setRealmTheme(dark: boolean, duration = 0) {
  void sky?.setTheme(!dark, { duration })
}

// One request for the engine, shared by the idle prefetch, the toggle and the
// realm itself. Keeping the resolved module lets a scene toggle mount
// synchronously in a layout effect before a view transition captures its frame.
type RealmModule = typeof import("@/vendor/ascii-ghost/scene.js")
let loaded: RealmModule | null = null
let engine: Promise<RealmModule> | null = null
export const loadRealmEngine = () =>
  (engine ??= import("@/vendor/ascii-ghost/scene.js")
    .then((m) => (loaded = m))
    .catch((e: unknown) => {
      engine = null
      throw e
    }))

let warmed = false

/**
 * Draws every glyph the realm uses, once, in the font and at the size it will
 * draw them, on a scratch canvas, so the browser has looked the font up and
 * rasterised the glyphs ahead of the first frame.
 */
function warmGlyphs() {
  if (warmed) return
  warmed = true
  const width = document.querySelector(".scene-band")?.clientWidth || innerWidth
  const cw = Math.min(10, Math.max(6, Math.round(width / 165)))
  const size = Math.round(Math.round(cw * 1.35) * 0.8)
  const scratch = document.createElement("canvas")
  scratch.width = scratch.height = 64
  const ctx = scratch.getContext("2d")
  if (!ctx) return
  const scale = Math.min(sceneDpr(), devicePixelRatio || 1)
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.font = `600 ${size}px "Geist Mono", ui-monospace, Consolas, Menlo, monospace`
  for (const glyph of " .:-=+*#%@~,'\"") ctx.fillText(glyph, 4, 16)
  ctx.getImageData(0, 0, 1, 1)
}

/**
 * Fetches the realm's engine ahead of need and warms its glyphs once ready.
 */
export function preloadRealm() {
  loadRealmEngine()
    .then(() => {
      if (warmed) return
      if (typeof requestIdleCallback === "function") requestIdleCallback(warmGlyphs, { timeout: 2000 })
      else setTimeout(warmGlyphs, 200)
    })
    .catch(() => {})
}

/**
 * Synchronously resizes, re-measures and repaints the live realm canvas so a
 * route or scene view transition captures the exact new size with zero flash.
 */
export function syncRealm() {
  if (!sky) return
  sky.resize()
  sky.measure()
  sky.redraw()
}

/**
 * Starts the realm on `canvas`. Returns what stops it. Once preloaded, mounts
 * synchronously so toggling the scene never flashes a blank frame.
 */
export function startRealm(canvas: HTMLCanvasElement): () => void {
  let stopped = false
  let unfollow = () => {}
  let started: Sky | null = null
  const init = ({ mount }: RealmModule) => {
    if (stopped) return
    started = mount(canvas, {
      theme: root.classList.contains("dark") ? "dark" : "light",
      leftTree: false,
      fps: SCENE_FPS,
      maxDpr: sceneDpr,
    })
    sky = started
    if (canvas.parentElement) unfollow = followLayout(canvas.parentElement, () => started?.measure())
  }
  if (loaded) init(loaded)
  else void loadRealmEngine().then(init).catch(() => {})
  return () => {
    stopped = true
    unfollow()
    if (started) {
      if (sky === started) sky = null
      started.destroy()
      started = null
    }
  }
}
