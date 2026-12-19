import { lazy, memo, Suspense, useEffect, useRef, useState } from "react"
import { InIcon, OutIcon } from "@/components/icons"

import { daysLeft, deployed } from "@/components/NodeCard"
import { RegionChips, Regions } from "@/components/Regions"
import { throughput, type Node } from "@/lib/api"
import { monthly, remaining, sum, type Rates } from "@/lib/cost"
import { money, pct, rate, trafficBytes } from "@/lib/format"
import { cn } from "@/lib/utils"

export type HeroVariant = "globe" | "scroll" | "map" | "pine"

type InkMapComponent = typeof import("@/components/InkMap").InkMap
let mapReady: InkMapComponent | null = null
let mapRequest: Promise<{ default: InkMapComponent }> | null = null
const loadInkMap = () =>
  (mapRequest ??= import("@/components/InkMap")
    .then((m) => {
      mapReady = m.InkMap
      return { default: m.InkMap }
    })
    .catch((e: unknown) => {
      mapRequest = null
      throw e
    }))
const LazyInkMap = lazy(loadInkMap)

export function preloadInkMap() {
  void loadInkMap().catch(() => {})
}

type PineStatusComponent = typeof import("@/components/PineStatus").PineStatus
let pineReady: PineStatusComponent | null = null
let pineRequest: Promise<{ default: PineStatusComponent }> | null = null
const loadPineStatus = () =>
  (pineRequest ??= import("@/components/PineStatus")
    .then((m) => {
      pineReady = m.PineStatus
      return { default: m.PineStatus }
    })
    .catch((e: unknown) => {
      pineRequest = null
      throw e
    }))
const LazyPineStatus = lazy(loadPineStatus)

export function preloadPineStatus() {
  void loadPineStatus().catch(() => {})
}

/** A figure and its unit, set apart: "24.2 KB/s" as 24.2 and KB/s. */
/**
 * A figure that rolls to each new value over about half a second, easing out,
 * rather than jumping every two seconds. Only this span redraws while it rolls;
 * with reduced motion it jumps.
 */
const STILL = matchMedia("(prefers-reduced-motion: reduce)")
function useRoll(target: number, ms = 550): number {
  const [shown, setShown] = useState(target)
  const now = useRef(target)
  const still = STILL.matches || document.hidden
  useEffect(() => {
    if (still) {
      now.current = target
      return
    }
    const from = now.current
    const start = performance.now()
    let frame = 0
    const step = (t: number) => {
      if (document.hidden) {
        now.current = target
        setShown(target)
        return
      }
      const k = Math.min(1, (t - start) / ms)
      const value = from + (target - from) * (1 - (1 - k) ** 3)
      now.current = value
      setShown(value)
      if (k < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [target, ms, still])
  return still ? target : shown
}

function RollingFigure({ value, format, className }: { value: number; format: (n: number) => string; className?: string }) {
  return <Figure text={format(useRoll(value))} className={className} />
}

// `data-roll`: the scenes behind the head of the page re-measure what lies over
// them once the figure settles, not on each of its frames (lib/pond.ts).
function Figure({ text, className }: { text: string; className?: string }) {
  const at = text.lastIndexOf(" ")
  return (
    <span data-roll="" className={cn("tnum whitespace-nowrap", className)}>
      {at < 0 ? text : text.slice(0, at)}
      {at >= 0 && <span className="ml-1 text-[0.5em] font-normal text-muted-foreground">{text.slice(at + 1)}</span>}
    </span>
  )
}

/** One figure of the row beneath: a label, the figure, and a quieter line under it. */
function Stat({ label, children, foot, wide = false, row = false }: { label: string; children: React.ReactNode; foot?: React.ReactNode; wide?: boolean; row?: boolean }) {
  return (
    // Two to a row on a phone; above it all in one row, a hairline between each.
    // `wide` takes a share and a half, for a figure that is two figures; `row`
    // a phone's whole row and an even share above it.
    <div className={cn("min-w-0 sm:min-w-[8.5rem] sm:border-l sm:pl-5 sm:first:border-l-0 sm:first:pl-0", wide ? "col-span-2 sm:min-w-fit sm:flex-[1.5] sm:pr-2" : row ? "col-span-2 sm:flex-1" : "sm:flex-1")}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-lg/tight font-medium sm:mt-1.5">{children}</dd>
      {foot && <dd className="tnum mt-1 truncate text-xs text-muted-foreground">{foot}</dd>}
    </div>
  )
}

/** An amount in the operator's counting currency, the other one beneath it. */
function inOrder({ cny, usd, primary }: { cny: number; usd: number; primary: "CNY" | "USD" }) {
  const [first, second] = primary === "CNY" ? [money(cny, "CNY"), money(usd, "USD")] : [money(usd, "USD"), money(cny, "CNY")]
  return { first, second }
}

/**
 * The overview, set straight on the water at the head of the page: how many
 * nodes are up, how fast the fleet is moving data right now, and a row of what
 * matters beneath -- today's traffic, what the fleet costs a month, what is left
 * of what has been paid, and what expires next.
 *
 * Every figure is of `nodes`, which is whatever the list below is narrowed to.
 * The block is `data-pond-avoid`: the fish swim round it and fade beneath it;
 * and `data-sky-dim`: the ghosts drift through it, fading under the text.
 */
function ScrollInscription({ text }: { text: string }) {
  const clean = text.trim()
  if (!clean) return <div className="hidden lg:block" aria-hidden />
  const lines = clean
    .split(/[·、，,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3)

  return (
    <div className="pointer-events-none hidden select-none items-start justify-start pt-3 pl-6 lg:flex xl:pl-12" aria-hidden>
      <div data-ink-dim="" className="flex flex-row-reverse items-start gap-3">
        {lines.map((line, idx) => (
          <div key={`${idx}-${line}`} className={cn("flex flex-col items-center gap-2.5", idx > 0 && "mt-5")}>
            <p className="ink-vertical font-serif-ink text-[15px] leading-none tracking-[0.34em] text-foreground/60 xl:text-[16px]">
              {line}
            </p>
            {idx === lines.length - 1 && <span className="ink-seal opacity-85">竹</span>}
          </div>
        ))}
      </div>
    </div>
  )
}

function Overview({ nodes, scope, region, onRegion, showChips, cost, rates, primary, onOpen }: {
  nodes: Node[]
  scope: Node[]
  region: string | null
  onRegion: (code: string | null) => void
  showChips: boolean
  cost: boolean
  rates: Rates
  primary: "CNY" | "USD"
  onOpen?: (id: number) => void
}) {
  const online = nodes.filter((n) => n.online)
  const offline = nodes.filter((n) => !n.online && deployed(n))
  const add = (pick: (n: Node) => number) => nodes.reduce((total, n) => total + pick(n), 0)
  // Mixed providers have no shared base. Keep the existing 1024 display for their sum.
  const trafficBase = nodes.every((n) => n.traffic_base === 1000) ? 1000 : 1024
  // Summed once, for the live figures and for the line beneath them.
  const history = throughput(nodes.map((n) => n.id))
  const now = history.at(-1) ?? { rx: 0, tx: 0 }
  const busiest = online.reduce<Node | null>(
    (top, n) => (n.metrics && (!top || n.metrics.cpu > top.metrics!.cpu) ? n : top),
    null,
  )

  const spend = sum(nodes.flatMap((n) => {
    const amount = monthly(n)
    return amount === null ? [] : [{ amount, currency: n.currency }]
  }), rates)
  const left = sum(nodes.flatMap((n) => {
    const amount = remaining(n, daysLeft(n))
    return amount === null ? [] : [{ amount, currency: n.currency }]
  }), rates)
  const next = nodes
    .flatMap((n) => {
      const days = daysLeft(n)
      return days === null ? [] : [{ node: n, days }]
    })
    .sort((a, b) => a.days - b.days)[0]

  const spent = inOrder({ cny: spend.cny, usd: spend.usd, primary })
  const kept = inOrder({ cny: left.cny, usd: left.usd, primary })
  const usd = rates.cny.USD

  return (
    <div data-sky-dim="" data-pond-dim="" data-ink-dim="" className="min-w-0">
      <p className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
        <span className="inline-flex h-7 items-center gap-2 rounded-full border bg-card/80 px-3 shadow-xs">
          <span className={cn("size-2 rounded-full", offline.length ? "bg-hot" : "bg-online")} />
          <span>
            <span className="tnum text-foreground">{online.length}</span>
            <span className="tnum"> / {nodes.length}</span> 台在线
            {offline.length > 0 && <span className="text-hot"> · {offline.length} 台离线</span>}
          </span>
        </span>
        {busiest?.metrics && (
          <span className="flex min-w-0 max-w-full items-baseline gap-1">
            <span className="shrink-0">CPU 最高</span>
            {onOpen ? (
              <button
                type="button"
                onClick={() => onOpen(busiest.id)}
                className="min-w-0 max-w-[16rem] cursor-pointer truncate text-foreground underline-offset-4 hover:underline"
                data-tip={`查看 ${busiest.name} 详情`}
              >
                {busiest.name}
              </button>
            ) : (
              <span className="min-w-0 max-w-[16rem] truncate text-foreground">{busiest.name}</span>
            )}
            <span className={cn("tnum shrink-0", busiest.metrics.cpu >= 90 && "text-hot")}>{pct(busiest.metrics.cpu.toFixed(1))}</span>
          </span>
        )}
      </p>

      <div className="mt-5 flex flex-wrap gap-x-12 gap-y-4 sm:mt-7">
        {[
          { label: "下行", value: now.rx, Icon: InIcon, tone: "text-rx" },
          { label: "上行", value: now.tx, Icon: OutIcon, tone: "text-tx" },
        ].map(({ label, value, Icon, tone }) => (
          <div key={label}>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Icon className={cn("size-3.5", tone)} />
              实时{label}
            </div>
            <RollingFigure value={value} format={rate} className="mt-1.5 block text-3xl/none font-medium tracking-tight sm:text-5xl/none" />
          </div>
        ))}
      </div>

      {/* Tighter on a phone, where the overview, the globe and the chips all
          come before the first card. */}
      <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 border-t pt-5 sm:mt-6 sm:flex sm:flex-wrap sm:gap-y-6 sm:pt-6 lg:max-xl:grid lg:max-xl:grid-cols-2 lg:max-xl:gap-x-8 [&>*]:lg:max-xl:col-span-1 [&>*]:lg:max-xl:border-l-0 [&>*]:lg:max-xl:pl-0">
        <Stat wide label="今日流量" foot={`累计 ↓${trafficBytes(add((n) => n.total_rx), trafficBase)} ↑${trafficBytes(add((n) => n.total_tx), trafficBase)}`}>
          <span className="tnum whitespace-nowrap">↓ {trafficBytes(add((n) => n.day_rx), trafficBase)}</span>
          <span className="tnum ml-3 whitespace-nowrap text-muted-foreground">↑ {trafficBytes(add((n) => n.day_tx), trafficBase)}</span>
        </Stat>
        {cost && (
          <Stat label="月均支出" foot={spend.count ? spent.second : "还没有填写价格"}>
            <span className="tnum">{spend.count ? spent.first : "—"}</span>
          </Stat>
        )}
        {cost && (
          <Stat label="剩余价值" foot={left.count ? kept.second : "没有可折算的"}>
            <span className="tnum">{left.count ? kept.first : "—"}</span>
          </Stat>
        )}
        <Stat
          row
          label="最近到期"
          foot={
            next ? (
              <span className={next.days < 0 ? "text-hot" : next.days <= 7 ? "text-warn" : undefined}>
                {next.days < 0 ? `已过期 ${-next.days} 天` : next.days === 0 ? "今天到期" : `${next.days} 天后`}
              </span>
            ) : "都没有到期日"
          }
        >
          {next && onOpen ? (
            <button
              type="button"
              onClick={() => onOpen(next.node.id)}
              className="block max-w-full cursor-pointer truncate text-left underline-offset-4 hover:underline"
              data-tip={`查看 ${next.node.name} 详情`}
            >
              {next.node.name}
            </button>
          ) : (
            <span className="block truncate" data-tip={next?.node.name} data-tip-overflow="">{next ? next.node.name : "—"}</span>
          )}
        </Stat>
      </dl>

      {cost && (spend.count > 0 || left.count > 0) && (
        <p className="tnum mt-5 text-[11px] text-muted-foreground">
          汇率 1 USD = ¥{(usd ?? 0).toFixed(4)} · {rates.live ? `${rates.date.slice(5)} 更新` : "参考值，未取到当日汇率"}
          {[...new Set([...spend.missing, ...left.missing])].length > 0 &&
            ` · ${[...new Set([...spend.missing, ...left.missing])].join("、")} 无汇率，未计入`}
        </p>
      )}
      {showChips && <RegionChips nodes={scope} selected={region} onPick={onRegion} className="mt-5" />}
    </div>
  )
}

export const Hero = memo(function Hero({
  nodes,
  scope,
  region,
  onRegion,
  onOpen,
  summary,
  globe,
  variant = "globe",
  inscription = "",
  cost,
  rates,
  primary,
}: {
  nodes: Node[]
  scope: Node[]
  region: string | null
  onRegion: (code: string | null) => void
  onOpen?: (id: number) => void
  summary: boolean
  globe: boolean
  variant?: HeroVariant
  inscription?: string
  cost: boolean
  rates: Rates
  primary: "CNY" | "USD"
}) {
  const hasCountries = scope.some((n) => n.country)
  if (variant !== "globe") {
    const showChips = variant !== "map" && globe && hasCountries
    const MapComp = mapReady ?? LazyInkMap
    const PineComp = pineReady ?? LazyPineStatus
    const rightFallback = (
      <div className="flex flex-col items-center lg:items-end" aria-hidden>
        <div className="aspect-[1.92/1] w-full max-w-[39rem]" />
        <div className="mt-1.5 h-5" />
      </div>
    )
    const right =
      variant === "map" ? (
        <Suspense fallback={rightFallback}>
          <MapComp nodes={scope} selected={region} onPick={onRegion} />
        </Suspense>
      ) : variant === "pine" ? (
        <Suspense fallback={rightFallback}>
          <PineComp nodes={nodes} onOpen={onOpen} />
        </Suspense>
      ) : (
        <ScrollInscription text={inscription} />
      )

    if (!summary && !showChips && variant === "scroll") {
      return (
        <section aria-label="概览" className="relative mx-auto flex w-full max-w-[1320px] justify-end px-4 pt-4 pb-10 sm:px-6 sm:pb-14">
          {right}
        </section>
      )
    }

    return (
      <section
        aria-label="概览"
        className="relative mx-auto grid w-full max-w-[1320px] items-start gap-x-8 gap-y-6 px-4 pt-4 pb-8 sm:px-6 sm:pb-12 lg:grid-cols-[minmax(0,1.15fr)_minmax(25rem,0.85fr)] lg:pt-6 lg:pb-12 lg:max-xl:min-h-[31rem] xl:min-h-[26.25rem] xl:gap-x-10"
      >
        {summary ? (
          <Overview
            nodes={nodes}
            scope={scope}
            region={region}
            onRegion={onRegion}
            showChips={showChips}
            cost={cost}
            rates={rates}
            primary={primary}
            onOpen={onOpen}
          />
        ) : showChips ? (
          <div data-ink-dim="" className="pt-2">
            <RegionChips nodes={scope} selected={region} onPick={onRegion} />
          </div>
        ) : (
          <div aria-hidden />
        )}
        {right}
      </section>
    )
  }

  const showGlobe = globe && hasCountries
  if (!summary && !showGlobe) return <div className="h-24" />
  return (
    <section
      aria-label="概览"
      className={cn(
        "relative mx-auto grid w-full max-w-[1320px] items-center gap-x-10 gap-y-6 px-4 pt-4 pb-8 sm:gap-y-10 sm:px-6 sm:pb-12 lg:pt-6 lg:pb-14 xl:gap-x-16 [.tall-scene_&]:sm:pb-20 [.tall-scene_&]:lg:pb-36 [.tall-scene_&]:xl:pb-28",
        summary && showGlobe && "lg:grid-cols-[minmax(0,1fr)_auto]",
      )}
    >
      {summary && (
        <Overview
          nodes={nodes}
          scope={scope}
          region={region}
          onRegion={onRegion}
          showChips={false}
          cost={cost}
          rates={rates}
          primary={primary}
          onOpen={onOpen}
        />
      )}
      {showGlobe && <Regions nodes={scope} selected={region} onPick={onRegion} />}
    </section>
  )
})
