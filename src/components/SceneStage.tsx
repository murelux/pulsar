import { useLayoutEffect, useRef, useState, type RefObject } from "react"

import { Bamboo } from "@/components/Bamboo"
import { Pond } from "@/components/Pond"
import { Realm } from "@/components/Realm"
import type { BambooDensity } from "@/lib/bamboo"
import { canCrossFade, FADE } from "@/lib/palette"
import type { Fish } from "@/lib/pond"

export type SceneId = "wraith" | "pond" | "bamboo" | "plum" | "pine"
export type SceneChoice = SceneId | "off"

const REDUCED = matchMedia("(prefers-reduced-motion: reduce)")
const EASE = "cubic-bezier(0.37, 0, 0.63, 1)"

/**
 * Renders the active hero scene (`Realm`, `Pond`, or Winter Trio `Bamboo`)
 * directly inside `.scene-band.isolate`. Supports View Transitions cross-fades
 * and falls back to a fixed-height outgoing canvas snapshot otherwise.
 */
export function SceneStage({
  hostRef,
  scene,
  feed,
  fish,
  density,
}: {
  hostRef: RefObject<HTMLDivElement | null>
  scene: SceneChoice
  feed: boolean
  fish: Fish
  density: BambooDensity
}) {
  const [rendered, setRendered] = useState<SceneChoice>(scene)
  const stillHostRef = useRef<HTMLDivElement>(null)
  const fadeEnter = useRef(false)

  useLayoutEffect(() => {
    if (scene === rendered) return
    const host = hostRef.current
    const stillHost = stillHostRef.current
    const nativeCrossFade = canCrossFade()
    if (host && stillHost) {
      stillHost.replaceChildren()
      const live = host.querySelector<HTMLCanvasElement>("canvas.realm, canvas.pond, canvas.bamboo")
      if (!nativeCrossFade && !REDUCED.matches && live && live.width > 0 && live.height > 0 && live.offsetParent) {
        const still = document.createElement("canvas")
        still.width = live.width
        still.height = live.height
        still.getContext("2d")?.drawImage(live, 0, 0)
        still.className = live.classList.contains("realm")
          ? "scene-still-realm"
          : live.classList.contains("pond")
            ? "scene-still-pond"
            : "scene-still-bamboo"
        still.style.height = `${live.clientHeight}px`
        stillHost.append(still)
        const anim = still.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE, easing: EASE, fill: "forwards" })
        let cleaned = false
        const cleanup = () => {
          if (cleaned) return
          cleaned = true
          still.remove()
        }
        anim.finished.then(cleanup, cleanup)
        setTimeout(cleanup, FADE + 100)
      }
    }
    fadeEnter.current = !nativeCrossFade && rendered === "off" && scene !== "off"
    // oxlint-disable-next-line react/set-state-in-effect
    setRendered(scene)
  }, [hostRef, rendered, scene])

  useLayoutEffect(() => {
    if (!fadeEnter.current || rendered === "off" || REDUCED.matches) return
    fadeEnter.current = false
    const canvas = hostRef.current?.querySelector<HTMLCanvasElement>("canvas.realm, canvas.pond, canvas.bamboo")
    canvas?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE, easing: EASE })
  }, [hostRef, rendered])

  return (
    <>
      {rendered === "wraith" ? (
        <Realm />
      ) : rendered === "pond" ? (
        <Pond feed={feed} fish={fish} />
      ) : rendered === "bamboo" ? (
        <Bamboo key="bamboo" kind="bamboo" density={density} />
      ) : rendered === "plum" ? (
        <Bamboo key="plum" kind="landscape" density={density} />
      ) : rendered === "pine" ? (
        <Bamboo key="pine" kind="pine" density={density} />
      ) : null}
      <div ref={stillHostRef} className="pointer-events-none absolute inset-0 -z-1 overflow-hidden" aria-hidden />
    </>
  )
}
