import { lazy, Suspense, useEffect, useMemo, useState, useSyncExternalStore } from "react"

import { ErrorBoundary } from "@/components/ErrorBoundary"
import { Flag } from "@/components/Flag"
import type { Node } from "@/lib/api"
import { countryName } from "@/lib/countries"
import { cn } from "@/lib/utils"

/**
 * The globe, and the land it draws, in a file of their own: 21 kB the first
 * paint does not wait on. Failed chunk loads reset the cached request so a
 * later retry can recover instead of pinning a rejected Promise.
 */
type GlobeComponent = typeof import("@/components/Globe").Globe
let globeReady: GlobeComponent | null = null
let globeRequest: Promise<{ default: GlobeComponent }> | null = null
const loadGlobe = () =>
  (globeRequest ??= import("@/components/Globe")
    .then((m) => {
      globeReady = m.Globe
      return { default: m.Globe }
    })
    .catch((e: unknown) => {
      globeRequest = null
      throw e
    }))
const LazyGlobe = lazy(loadGlobe)
const GLOBE_BOX = "mx-auto aspect-square w-full max-w-[9.5rem] sm:max-w-[17rem] lg:max-w-[19rem]"

/** How many countries are listed before the rest fold behind a count. */
const SHOWN = 8

const NARROW = matchMedia("(max-width: 639px)")

/** Below Tailwind's `sm`, where the chips sit in one scrolling row. */
function useNarrow() {
  return useSyncExternalStore(
    (notify) => {
      NARROW.addEventListener("change", notify)
      return () => NARROW.removeEventListener("change", notify)
    },
    () => NARROW.matches,
  )
}

/**
 * Where the nodes are: the globe, and under it one chip a country, the most
 * nodes first. Either narrows the list to a country, and the same press again
 * lets go of it.
 */
export function Regions({ nodes, selected, onPick }: {
  nodes: Node[]
  selected: string | null
  onPick: (code: string | null) => void
}) {
  const [all, setAll] = useState(false)
  const phone = useNarrow()

  useEffect(() => {
    void loadGlobe().catch(() => {})
  }, [])

  const regions = useMemo(() => {
    const by = new Map<string, { code: string; count: number; online: number }>()
    for (const n of nodes) {
      if (!n.country) continue
      const code = n.country.toUpperCase()
      const region = by.get(code) ?? { code, count: 0, online: 0 }
      region.count++
      if (n.online) region.online++
      by.set(code, region)
    }
    // The order met breaks a tie, so chips do not swap places as nodes come and go.
    return [...by.values()].sort((a, b) => b.count - a.count)
  }, [nodes])

  const fold = !all && regions.length > SHOWN + 1
  const listed = fold ? regions.filter((r, i) => i < SHOWN || r.code === selected) : regions
  const chip =
    "inline-flex h-9 items-center gap-1.5 rounded-full border sm:h-7 bg-card px-2.5 text-xs shadow-xs transition-colors outline-none hover:border-ring focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-focus"

  const ActiveGlobe = globeReady ?? LazyGlobe
  return (
    <div data-sky-ignore="" className="flex min-w-0 flex-col items-center gap-3 sm:gap-4 lg:w-[28.5rem]">
      <ErrorBoundary
        fallback={(retry) => (
          <div className={`${GLOBE_BOX} flex flex-col items-center justify-center gap-2 rounded-full border border-dashed text-xs text-muted-foreground`}>
            <span>地球仪加载失败</span>
            <button
              type="button"
              onClick={retry}
              className="rounded-md border bg-card px-2.5 py-1 text-foreground transition-colors hover:border-ring"
            >
              重试
            </button>
          </div>
        )}
      >
        <Suspense fallback={<div className={GLOBE_BOX} aria-hidden />}>
          <ActiveGlobe countries={regions} selected={selected} onPick={onPick} />
        </Suspense>
      </ErrorBoundary>
      {regions.length > 0 && (
        <div
          role="group"
          aria-label="地区"
          className="flex max-w-[28.5rem] flex-wrap justify-center gap-1.5 md:max-lg:max-w-[34rem] max-sm:-mx-4 max-sm:w-[calc(100%+2rem)] max-sm:max-w-none max-sm:flex-nowrap max-sm:justify-start max-sm:overflow-x-auto max-sm:px-4 max-sm:py-0.5 max-sm:[scrollbar-width:none]"
        >
          {(phone ? regions : listed).map((r) => {
            const on = r.code === selected
            const name = countryName(r.code)
            return (
              <button
                key={r.code}
                aria-pressed={on}
                data-tip={`${name} · ${r.count} 台${r.online < r.count ? `，${r.online} 在线` : ""}`}
                onClick={() => onPick(on ? null : r.code)}
                className={cn(chip, "shrink-0", on && "border-foreground/60 bg-secondary")}
              >
                <Flag code={r.code} named className="h-2.5 w-3.5 rounded-[2px]" />
                {name}
                <span className="tnum text-muted-foreground">{r.count}</span>
              </button>
            )
          })}
          {!phone && regions.length > SHOWN + 1 && (
            <button
              onClick={() => setAll(!all)}
              aria-expanded={all}
              className={cn(chip, "text-muted-foreground")}
            >
              {all ? "收起" : `+${regions.length - listed.length}`}
              <span className="sr-only">{all ? "地区" : " 个地区"}</span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Compact horizontal country filter chips without the globe, used by the
 * Winter Trio bamboo and pine hero layouts.
 */
export function RegionChips({ nodes, selected, onPick, className }: {
  nodes: Node[]
  selected: string | null
  onPick: (code: string | null) => void
  className?: string
}) {
  const regions = useMemo(() => {
    const by = new Map<string, { code: string; count: number; online: number }>()
    for (const n of nodes) {
      if (!n.country) continue
      const code = n.country.toUpperCase()
      const region = by.get(code) ?? { code, count: 0, online: 0 }
      region.count++
      if (n.online) region.online++
      by.set(code, region)
    }
    return [...by.values()].sort((a, b) => b.count - a.count)
  }, [nodes])

  if (regions.length === 0) return null

  const chip =
    "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[5px] border sm:h-7 bg-card/85 px-2.5 text-xs shadow-xs backdrop-blur-[2px] transition-colors outline-none hover:border-ring focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-focus"

  return (
    <div
      role="group"
      aria-label="地区筛选"
      className={cn(
        "flex flex-nowrap items-center gap-1.5 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden max-sm:-mx-4 max-sm:w-[calc(100%+2rem)] max-sm:px-4",
        className,
      )}
    >
      {regions.map((r) => {
        const on = r.code === selected
        const name = countryName(r.code)
        return (
          <button
            key={r.code}
            aria-pressed={on}
            data-tip={`${name} · ${r.count} 台${r.online < r.count ? `，${r.online} 在线` : ""}`}
            onClick={() => onPick(on ? null : r.code)}
            className={cn(chip, on && "border-marker/60 bg-marker/[0.08] text-foreground")}
          >
            <Flag code={r.code} named className="h-2.5 w-3.5 rounded-[2px]" />
            {name}
            <span className="tnum text-muted-foreground">{r.count}</span>
          </button>
        )
      })}
    </div>
  )
}
