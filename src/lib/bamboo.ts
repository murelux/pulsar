import type { BambooInstance, Density, DimBox } from "@/lib/bamboo-engine"

/**
 * The hero ink-wash background scene (岁寒三友):
 *   - "bamboo": swaying ink-wash bamboo grove, scholar rocks & valley peaks (竹 · 墨竹手卷)
 *   - "landscape": gnarled red plum blossoms, misty mountains & moonlit river (梅 · 红梅舆图)
 *   - "pine": ancient cliffside welcoming pine, cloud sea & cranes (松 · 苍松态势)
 */

export type SceneKind = "bamboo" | "landscape" | "pine"

let instance: BambooInstance | null = null

const root = document.documentElement

const SCENE_FPS = 30

const COARSE = matchMedia("(pointer: coarse), (max-width: 639px)")

const sceneDpr = () => (COARSE.matches ? 1 : 2)

function followLayout(host: Element, measure: () => void): () => void {
  let frame = 0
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
  const changed = new MutationObserver(soon)
  changed.observe(host, { childList: true, subtree: true, characterData: true })
  host.addEventListener("scroll", soon, { capture: true, passive: true })
  document.fonts?.addEventListener("loadingdone", soon)
  return () => {
    sized.disconnect()
    changed.disconnect()
    host.removeEventListener("scroll", soon, { capture: true })
    document.fonts?.removeEventListener("loadingdone", soon)
    if (frame) cancelAnimationFrame(frame)
  }
}

let bambooEngine: Promise<typeof import("@/lib/bamboo-engine")> | null = null
const loadBamboo = () =>
  (bambooEngine ??= import("@/lib/bamboo-engine").catch((e: unknown) => {
    bambooEngine = null
    throw e
  }))

let landscapeEngine: Promise<typeof import("@/lib/landscape-engine")> | null = null
const loadLandscape = () =>
  (landscapeEngine ??= import("@/lib/landscape-engine").catch((e: unknown) => {
    landscapeEngine = null
    throw e
  }))

let pineEngine: Promise<typeof import("@/lib/pine-engine")> | null = null
const loadPine = () =>
  (pineEngine ??= import("@/lib/pine-engine").catch((e: unknown) => {
    pineEngine = null
    throw e
  }))

export function preloadBamboo(kind?: SceneKind) {
  if (!kind || kind === "bamboo") loadBamboo().catch(() => {})
  if (!kind || kind === "landscape") loadLandscape().catch(() => {})
  if (!kind || kind === "pine") loadPine().catch(() => {})
}

export function loadBambooKind(kind: SceneKind): Promise<unknown> {
  if (kind === "landscape") return loadLandscape()
  if (kind === "pine") return loadPine()
  return loadBamboo()
}

export function setBambooTheme(dark: boolean, duration = 0) {
  instance?.setTheme(dark, duration)
}

export function stirBreeze(at?: { x: number; y: number }) {
  instance?.breeze(at, 1)
}

export function syncScene() {
  instance?.sync()
}

function readDimBoxes(canvas: HTMLCanvasElement): DimBox[] {
  const origin = canvas.getBoundingClientRect()
  const boxes: DimBox[] = []
  for (const el of document.querySelectorAll("[data-ink-dim]")) {
    const r = el.getBoundingClientRect()
    if (r.width > 1 && r.height > 1) {
      boxes.push({
        left: r.left - origin.left,
        top: r.top - origin.top,
        right: r.right - origin.left,
        bottom: r.bottom - origin.top,
      })
    }
  }
  return boxes
}

export type { Density as BambooDensity }

export function startScene(
  canvas: HTMLCanvasElement,
  { kind, density }: { kind: SceneKind; density: Density },
): () => void {
  let stopped = false
  let stop = () => {}

  const loader = kind === "landscape"
    ? loadLandscape().then(({ mountLandscape }) => mountLandscape)
    : kind === "pine"
      ? loadPine().then(({ mountPine }) => mountPine)
      : loadBamboo().then(({ mountBamboo }) => mountBamboo)

  void loader
    .then((mount) => {
      if (stopped) return
      const started = mount(canvas, {
        theme: root.classList.contains("dark") ? "dark" : "light",
        density,
        fps: SCENE_FPS,
        maxDpr: sceneDpr,
        getDimBoxes: () => readDimBoxes(canvas),
      })
      instance = started
      const unfollow = canvas.parentElement ? followLayout(canvas.parentElement, () => started.measure()) : () => {}
      stop = () => {
        if (instance === started) instance = null
        unfollow()
        started.destroy()
      }
    })
    .catch(() => {})

  return () => {
    stopped = true
    stop()
  }
}
