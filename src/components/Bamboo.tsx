import { useEffect, useRef } from "react"

import { startScene, type BambooDensity, type SceneKind } from "@/lib/bamboo"

/**
 * The active hero ink-wash painting (`bamboo` for Scroll mode, `landscape` for
 * Kunyu InkMap mode). Purely decorative, hidden from assistive technology.
 */
export function Bamboo({ kind, density }: { kind: SceneKind; density: BambooDensity }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => startScene(canvas.current!, { kind, density }), [kind, density])
  return <canvas ref={canvas} className="bamboo" aria-hidden />
}
