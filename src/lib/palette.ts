import { setBambooTheme, syncScene as syncBamboo } from "@/lib/bamboo"
import { setPondTheme, syncPond } from "@/lib/pond"
import { setRealmTheme, syncRealm } from "@/lib/realm"
import { hush } from "@/lib/still"

/**
 * The page's palette and theme-family coordinator. Handles smooth light/dark
 * cross-fades and keeps every mounted visual widget (ghost realm, koi pond,
 * Winter Trio ink paintings, dotted globe, and flat ink map) in sync.
 */

export type PaletteFamily = "wraith" | "pond" | "ink"

const root = document.documentElement
const reduced = matchMedia("(prefers-reduced-motion: reduce)")

/** How long the blend takes; index.css's `.palette-fade` matches it. */
export const FADE = 560

let fading: ReturnType<typeof setTimeout> | undefined
let swapSeq = 0
let globeSync: (() => void) | null = null
let mapSync: (() => void) | null = null

/** Registers the mounted Globe's immediate repaint hook without eagerly bundling Globe.tsx. */
export function registerGlobeSync(fn: (() => void) | null) {
  globeSync = fn
}

/** Registers the mounted InkMap's immediate repaint hook without eagerly bundling InkMap.tsx. */
export function registerMapSync(fn: (() => void) | null) {
  mapSync = fn
}

export function syncGlobeTheme() {
  globeSync?.()
}

export function syncMapTheme() {
  mapSync?.()
}

export function syncAllVisuals() {
  syncRealm()
  syncPond()
  syncBamboo()
  syncGlobeTheme()
  syncMapTheme()
}

/** Applies the active theme-family class (`wraith`, `pond`, or `ink`) on the root element. */
export function applyFamily(family: PaletteFamily) {
  root.classList.toggle("wraith", family === "wraith")
  root.classList.toggle("pond", family === "pond")
  root.classList.toggle("ink", family === "ink")
}

/** Whether view-transition snapshots are available for scene/palette cross-fades. */
export function canCrossFade(): boolean {
  return typeof document.startViewTransition === "function" && !reduced.matches && !document.hidden
}

/** Switches `toggle` in at once, everything held still. */
function atOnce(toggle: () => void) {
  clearTimeout(fading)
  root.classList.remove("palette-fade")
  const hold = document.createElement("style")
  hold.textContent = "*,*::before,*::after{transition:none!important}"
  document.head.append(hold)
  toggle()
  void document.body.offsetWidth
  hold.remove()
}

/**
 * The snapshot way: `toggle` applied at once inside a view transition, so the
 * new page dissolves cleanly over the old snapshot (`mix-blend-mode: normal`).
 * Sequence-guarded so rapid toggles never strip `.palette-swap` from a newer swap.
 */
function crossFade(toggle: () => void | Promise<void>): boolean {
  if (!canCrossFade()) return false
  const seq = ++swapSeq
  root.classList.add("palette-swap")
  const swap = document.startViewTransition(async () => {
    const res = toggle()
    if (res && typeof (res as Promise<void>).then === "function") await res
  })
  void swap.finished
    .finally(() => {
      if (swapSeq === seq) root.classList.remove("palette-swap")
    })
    .catch(() => {})
  return true
}

/** Switches the light/dark palette: blended over FADE when `animate`, otherwise at once. */
export function applyPalette(dark: boolean, animate = false, afterToggle?: () => void) {
  if (root.classList.contains("dark") === dark) {
    afterToggle?.()
    return
  }
  const blend = animate && !reduced.matches
  const toggle = () => {
    root.classList.toggle("dark", dark)
    afterToggle?.()
    syncGlobeTheme()
    syncMapTheme()
  }
  if (
    blend &&
    crossFade(() =>
      atOnce(() => {
        setRealmTheme(dark, 0)
        setPondTheme(dark, 0)
        setBambooTheme(dark, 0)
        toggle()
      }),
    )
  ) {
    return
  }
  setRealmTheme(dark, blend ? FADE : 0)
  setPondTheme(dark, blend ? FADE : 0)
  setBambooTheme(dark, blend ? FADE : 0)
  if (!blend) {
    atOnce(toggle)
    return
  }
  root.classList.add("palette-fade")
  root.classList.toggle("dark", dark)
  afterToggle?.()
  syncGlobeTheme()
  syncMapTheme()
  clearTimeout(fading)
  fading = setTimeout(() => root.classList.remove("palette-fade"), FADE + 80)
}

/**
 * Switches scene/theme inside one unified view transition, awaiting engine
 * preload if needed so the incoming canvas and palette are painted before
 * the browser captures the new snapshot.
 */
export function transitionScene(prepare: () => Promise<unknown> | void, commit: () => void): boolean {
  if (!canCrossFade()) return false
  hush(FADE + 80)
  return crossFade(async () => {
    try {
      await prepare()
    } catch {
      // Scene mount handles transient load errors cleanly on its own.
    }
    atOnce(() => {
      commit()
      syncAllVisuals()
    })
  })
}

/**
 * Changes the palette with a blend. Live figures wait until the blend ends
 * so no long frame lands inside it.
 */
export function transitionPalette(dark: boolean, update: () => void) {
  hush(FADE + 80)
  applyPalette(dark, true, update)
}
