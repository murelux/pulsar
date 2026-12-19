import { useMemo } from "react"

import { Flag } from "@/components/Flag"
import type { Node } from "@/lib/api"
import { countryName } from "@/lib/countries"
import { useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"

/**
 * Compact horizontal country filter chips used beneath the overview summary.
 */
export function RegionChips({ nodes, selected, onPick, className }: {
  nodes: Node[]
  selected: string | null
  onPick: (code: string | null) => void
  className?: string
}) {
  const { lang, t } = useI18n()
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
      aria-label={t.regionFilter}
      className={cn(
        "flex flex-nowrap items-center gap-1.5 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden max-sm:-mx-4 max-sm:w-[calc(100%+2rem)] max-sm:px-4",
        className,
      )}
    >
      {regions.map((r) => {
        const on = r.code === selected
        const name = countryName(r.code, lang)
        return (
          <button
            key={r.code}
            aria-pressed={on}
            data-tip={t.regionTip(name, r.count, r.online)}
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
