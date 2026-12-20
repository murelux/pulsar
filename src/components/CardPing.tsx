import { createContext, memo, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"

import { history, Unwanted } from "@/lib/api"
import {
  blockTier,
  compareLatencyAsc,
  MID_MS,
  pickProbes,
  probeProtocol,
  recent,
  SLOW_MS,
} from "@/lib/latency"
import { cardProbeLabel, useI18n, type Lang, type Strings } from "@/lib/i18n"
import { cn } from "@/lib/utils"

/**
 * Each node's latency to a few probes -- 电信, 联通, 移动 by default -- on its
 * card and on its page: the latest round trip, a strip of the last hour (or
 * whatever the operator picked) in which a darker block is a slower stretch,
 * and the window's loss. Asked for in issue #2: "which hours were slowest".
 *
 * One history query per node and window, `series=ping`, queued with every
 * other (`history` in api.ts), asked only once the card is on screen, kept a
 * minute, and shared by the card and the page.
 */

type PingPoint = { task_id: number; ts: number; latency: number | null; loss?: number }
type PingData = { ping?: PingPoint[]; probes?: Record<string, string>; loss?: Record<string, number> }

export type PingSettings = { show: boolean; probes: string; hours: number }
export const PingConfig = createContext<PingSettings>({ show: false, probes: "", hours: 1 })

/** How many blocks the strip is drawn in. */
const SLOTS = 30
/** How long an answer is kept before the card asks again. */
const FRESH = 60_000

type Entry = { data: PingData | null; at: number; failed: boolean }
const cache = new Map<string, Entry>()
const listeners = new Map<string, Set<() => void>>()
const anyListeners = new Set<() => void>()
const inflight = new Set<string>()
let cacheVersion = 0
const EMPTY_RANKS: ReadonlyMap<number, number | null> = new Map()

// How many cards near the screen, and sorts by latency, want each key now. A
// query queued for a key no one wants by its turn is dropped (`history`), and
// asked for again if its card comes back.
const wanting = new Map<string, number>()
function want(key: string) {
  wanting.set(key, (wanting.get(key) ?? 0) + 1)
  return () => {
    const n = (wanting.get(key) ?? 1) - 1
    if (n > 0) wanting.set(key, n)
    else wanting.delete(key)
  }
}

// The latency order follows the answers once a second at most: sorting by
// latency asks for every node, and each answer re-sorted the whole list.
let rankedAt = 0
let rankTimer: ReturnType<typeof setTimeout> | null = null
function ranksChanged() {
  if (rankTimer) return
  rankTimer = setTimeout(() => {
    rankTimer = null
    rankedAt = Date.now()
    cacheVersion++
    anyListeners.forEach((fn) => fn())
  }, Math.max(0, rankedAt + 1000 - Date.now()))
}

function load(id: number, hours: number) {
  const key = `${id}:${hours}`
  const have = cache.get(key)
  if (inflight.has(key) || (have && Date.now() - have.at < FRESH)) return
  inflight.add(key)
  const done = (entry: Entry) => {
    inflight.delete(key)
    cache.set(key, entry)
    listeners.get(key)?.forEach((fn) => fn())
    ranksChanged()
  }
  history<PingData>(`/nodes/${id}/metrics?series=ping&hours=${hours}&points=${SLOTS * 2}`, { wanted: () => wanting.has(key) })
    .then((data) => done({ data, at: Date.now(), failed: false }))
    .catch((e: unknown) => {
      if (e instanceof Unwanted) inflight.delete(key)
      // A failure is kept a quarter as long, and what came before stays shown.
      else done({ data: have?.data ?? null, at: Date.now() - (FRESH * 3) / 4, failed: true })
    })
}

/**
 * The latency history of node `id`, asked for while `active` and refreshed each
 * minute. Pauses while the tab is hidden and catches up immediately on return.
 */
export function useNodePing(id: number, hours: number, active: boolean): Entry | undefined {
  const key = `${id}:${hours}`
  const entry = useSyncExternalStore(
    (notify) => {
      let set = listeners.get(key)
      if (!set) listeners.set(key, (set = new Set()))
      set.add(notify)
      return () => set.delete(notify)
    },
    () => cache.get(key),
  )
  useEffect(() => {
    if (!active) return
    const unwant = want(key)
    const refresh = () => {
      if (!document.hidden) load(id, hours)
    }
    refresh()
    const timer = setInterval(refresh, FRESH / 2)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      unwant()
      clearInterval(timer)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [id, hours, active, key])
  return entry
}

/**
 * Mean latest round trip (ms) per node for latency sorting, or Infinity when
 * every chosen probe timed out. Idle (zero subscriptions / fetches) unless `active`.
 */
export function usePingRanks(ids: number[], active: boolean, settings: PingSettings): ReadonlyMap<number, number | null> {
  const { show, probes, hours } = settings
  const enabled = active && show
  const version = useSyncExternalStore(
    (notify) => {
      if (!enabled) return () => {}
      anyListeners.add(notify)
      return () => anyListeners.delete(notify)
    },
    () => (enabled ? cacheVersion : 0),
  )
  const idsKey = enabled ? ids.join(",") : ""
  useEffect(() => {
    if (!enabled || !idsKey) return
    const unwant = idsKey.split(",").map((raw) => want(`${raw}:${hours}`))
    const loadAll = () => {
      if (document.hidden) return
      for (const raw of idsKey.split(",")) load(Number(raw), hours)
    }
    loadAll()
    const timer = setInterval(loadAll, FRESH / 2)
    document.addEventListener("visibilitychange", loadAll)
    return () => {
      unwant.forEach((fn) => fn())
      clearInterval(timer)
      document.removeEventListener("visibilitychange", loadAll)
    }
  }, [enabled, idsKey, hours])

  return useMemo(() => {
    if (!enabled || !idsKey) return EMPTY_RANKS
    // `version` forces recalculation whenever any cached probe entry settles.
    void version
    const map = new Map<number, number | null>()
    for (const raw of idsKey.split(",")) {
      const id = Number(raw)
      const entry = cache.get(`${id}:${hours}`)
      const lines = probeLines(entry?.data, probes, hours)
      if (!lines.length) continue
      const answered = lines.map((l) => l.latest).filter((v): v is number => typeof v === "number")
      const timeouts = lines.filter((l) => l.latest === null).length
      if (answered.length) {
        // Penalise timed-out probes so a dropped slowest carrier never ranks a
        // partially broken node ahead of a healthy one.
        const mean = answered.reduce((sum, v) => sum + v, 0) / answered.length
        map.set(id, timeouts * 10_000 + mean)
      } else if (timeouts > 0) {
        map.set(id, Infinity)
      }
    }
    return map
  }, [enabled, idsKey, version, probes, hours])
}

export type CarrierSummary = {
  name: string
  /** Fleet median latest latency in ms across reporting nodes, or null if all timed out. */
  medianMs: number | null
  samples: number
}

/**
 * Aggregates fleet-wide median latency per carrier probe from the shared ping
 * cache, lightly warming up at most the first 12 online nodes when active.
 */
export function useFleetPingSummary(ids: number[], active: boolean): CarrierSummary[] {
  const { show, probes, hours } = useContext(PingConfig)
  const enabled = active && show
  const version = useSyncExternalStore(
    (notify) => {
      if (!enabled) return () => {}
      anyListeners.add(notify)
      return () => anyListeners.delete(notify)
    },
    () => (enabled ? cacheVersion : 0),
  )
  const idsKey = enabled ? ids.join(",") : ""
  const warmKey = enabled ? ids.slice(0, 12).join(",") : ""
  useEffect(() => {
    if (!enabled || !warmKey) return
    const unwant = warmKey.split(",").map((raw) => want(`${raw}:${hours}`))
    const warm = () => {
      if (document.hidden) return
      for (const raw of warmKey.split(",")) load(Number(raw), hours)
    }
    warm()
    const timer = setInterval(warm, FRESH / 2)
    document.addEventListener("visibilitychange", warm)
    return () => {
      unwant.forEach((fn) => fn())
      clearInterval(timer)
      document.removeEventListener("visibilitychange", warm)
    }
  }, [enabled, warmKey, hours])

  return useMemo(() => {
    if (!enabled || !idsKey) return []
    void version
    const order: string[] = []
    const buckets = new Map<string, { values: number[]; timeouts: number }>()
    for (const raw of idsKey.split(",")) {
      const id = Number(raw)
      const entry = cache.get(`${id}:${hours}`)
      const lines = probeLines(entry?.data, probes, hours)
      for (const l of lines) {
        let bucket = buckets.get(l.name)
        if (!bucket) {
          bucket = { values: [], timeouts: 0 }
          buckets.set(l.name, bucket)
          order.push(l.name)
        }
        if (typeof l.latest === "number") bucket.values.push(l.latest)
        else if (l.latest === null) bucket.timeouts++
      }
    }
    return order.slice(0, 3).map((name) => {
      const b = buckets.get(name)!
      return {
        name,
        medianMs: median(b.values),
        samples: b.values.length + b.timeouts,
      }
    })
  }, [enabled, idsKey, version, probes, hours])
}

export type ProbeLine = {
  id: number
  name: string
  /** Homepage short label, e.g. "北京 TCP". */
  label: string
  /** Latest round trip in ms, null for a timeout, undefined when no samples exist in the window. */
  latest: number | null | undefined
  loss: number
  /** One block per slot: its median, null for a timeout, undefined for no data. */
  slots: (number | null | undefined)[]
  /** Window start timestamp in unix seconds, for per-slot tooltips. */
  start: number
  typical: number | null
}

const LEGACY_DEFAULT_PROBES = "电信 TCP,联通 TCP,移动 TCP"

const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[s.length >> 1] : (s[(s.length >> 1) - 1] + s[s.length >> 1]) / 2
}

/** The chosen probes' lines over `hours`, ending now, in SLOTS blocks, sorted lowest ms first. */
export function probeLines(data: PingData | null | undefined, wanted: string, hours: number, lang: Lang = "zh-CN"): ProbeLine[] {
  if (!data?.probes || !data.ping) return []
  const end = Date.now() / 1000
  const span = hours * 3600
  const start = end - span
  const normalizedWanted = wanted.trim()
  const useAll = !normalizedWanted || normalizedWanted === LEGACY_DEFAULT_PROBES
  const selected = (useAll
    ? Object.entries(data.probes).map(([id, name]) => [Number(id), name] as [number, string])
    : pickProbes(data.probes, normalizedWanted)
  ).filter(([, name]) => probeProtocol(name) !== "udp")
  const lines = selected.map(([id, name]) => {
    const rows = data.ping!.filter((p) => p.task_id === id).sort((a, b) => a.ts - b.ts)
    const buckets: (number | null)[][] = Array.from({ length: SLOTS }, () => [])
    for (const r of rows) {
      const i = Math.floor(((r.ts - start) / span) * SLOTS)
      if (i >= 0 && i < SLOTS) buckets[i].push(r.latency)
    }
    const slots = buckets.map((b) => {
      if (!b.length) return undefined
      const answered = b.filter((v): v is number => v !== null)
      return answered.length ? median(answered) : null
    })
    const answered = rows.map((r) => r.latency).filter((v): v is number => v !== null)
    // None when the last is old: a node gone offline 50 minutes into an hour
    // read its last answer as current, and sorted with the fastest.
    const last = recent(rows[rows.length - 1], end, span / SLOTS)
    return {
      id,
      name,
      label: cardProbeLabel(name, lang),
      latest: last ? last.latency : undefined,
      loss: data.loss?.[id] ?? 0,
      slots,
      start,
      typical: median(answered),
    }
  })
  lines.sort((a, b) => compareLatencyAsc(a.latest, b.latest) || a.id - b.id)
  return useAll ? lines.slice(0, 3) : lines
}

// A block's colour and depth (lib/latency.ts), as classes: literal, for
// Tailwind to find, and the faint end still clear of the empty track's grey.
const TONES = {
  ok: ["bg-online/60", "bg-online/85", "bg-online"],
  warn: ["bg-warn/60", "bg-warn/85", "bg-warn"],
  hot: ["bg-hot/65", "bg-hot/85", "bg-hot"],
  timeout: ["bg-hot", "bg-hot", "bg-hot"],
  none: ["bg-foreground/10", "bg-foreground/10", "bg-foreground/10"],
} as const

function shade(v: number | null | undefined, typical: number | null): string {
  const { tone, depth } = blockTier(v, typical)
  return TONES[tone][depth]
}

function latencyTone(v: number | null | undefined): string {
  if (v === undefined) return "text-muted-foreground"
  if (v === null || v >= SLOW_MS) return "text-hot"
  if (v >= MID_MS) return "text-warn"
  return "[color:color-mix(in_srgb,var(--online)_80%,var(--foreground))]"
}

function lossTone(loss: number): string {
  if (loss >= 10) return "text-hot"
  if (loss >= 3) return "text-warn"
  return "text-muted-foreground"
}

/** The strip in words, for a screen reader: what the colours show at a glance. */
const ms = (v: number | null | undefined, timeout: string) => (v === undefined ? "—" : v === null ? timeout : v < 1 ? "<1 ms" : `${Math.round(v)} ms`)
const spoken = (lines: ProbeLine[], t: Strings) =>
  lines.map((l) => `${l.label} ${ms(l.latest, t.timeout)}${l.typical !== null ? `, ${t.typicalLabel} ${ms(l.typical, t.timeout)}` : ""}${l.loss >= 1 ? `, ${t.lossLabel} ${l.loss.toFixed(1)} %` : ""}`).join("; ")

function hhmm(sec: number): string {
  const d = new Date(sec * 1000)
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
}

/** A probe's row: name, strip, latest, loss. */
function ProbeRow({ line, hours }: { line: ProbeLine; hours: number }) {
  const { t } = useI18n()
  const step = (hours * 3600) / SLOTS
  const summary = `${t.recentHours(hours)} · ${t.typicalLabel} ${line.typical === null ? "—" : ms(line.typical, t.timeout)}${line.loss > 0 ? ` · ${t.lossLabel} ${line.loss.toFixed(1)} %` : ""}\n<${MID_MS} ms · ${MID_MS}–${SLOW_MS} ms · ≥${SLOW_MS} ms / ${t.timeout}`
  return (
    <div className="grid grid-cols-[5.25rem_minmax(0,1fr)_4.75rem] items-center gap-2 text-xs">
      <span className="truncate text-muted-foreground transition-colors group-hover/ping:text-foreground" data-tip={`${line.name} · ${summary}`}>{line.label}</span>
      {/* No hint of its own, and no gaps to fall into: each slot wraps the 1 px
          hairline after it as padding around the painted bar, so all 30 bars
          keep identical width and corners while a pointer sweeping across goes
          slot to slot with zero long-summary flashes in between. */}
      <span
        className="-mr-px flex h-2.5 min-w-0"
        role="img"
        aria-label={`${line.name} ${t.recentHours(hours)} ${t.latencyLabel}`}
      >
        {line.slots.map((v, i) => (
          <span
            key={i}
            className="h-full min-w-0 flex-1 pr-px"
            data-tip={`${hhmm(line.start + i * step)} · ${v === undefined ? t.noData : ms(v, t.timeout)}`}
          >
            <span className={cn("block h-full w-full rounded-[1px]", shade(v, line.typical))} />
          </span>
        ))}
      </span>
      <span className={cn("tnum text-right whitespace-nowrap", latencyTone(line.latest))} data-tip={summary}>
        {ms(line.latest, t.timeout)}
        {line.loss >= 1 && <span className={cn("ml-1 text-[10px]", lossTone(line.loss))}>{Math.round(line.loss)}%</span>}
      </span>
    </div>
  )
}

export type OpenNode = (id: number, tab?: "resources" | "latency") => void

/**
 * The card's latency block: asks once the card nears the screen, draws
 * nothing for a node without probes, and keeps its height while it loads so
 * the card does not grow under the reader. Clicking opens the latency tab.
 */
export const CardPing = memo(function CardPing({ id, onOpen }: { id: number; onOpen?: OpenNode }) {
  const { lang, t } = useI18n()
  const { show, probes, hours } = useContext(PingConfig)
  const box = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    if (!show || !box.current) return
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: "200px" })
    io.observe(box.current)
    return () => io.disconnect()
  }, [show])
  const entry = useNodePing(id, hours, show && near)
  if (!show) return null
  const lines = probeLines(entry?.data, probes, hours, lang)
  // Answered with no probes at all: nothing to show, and no space kept.
  if (entry && !entry.failed && lines.length === 0) return <div ref={box} />
  const clickable = !!onOpen && lines.length > 0
  return (
    <div ref={box} className="mt-3 border-t pt-2">
      <div
        role={clickable ? "button" : undefined}
        tabIndex={clickable ? 0 : undefined}
        aria-label={clickable ? `${t.latencyLabel}: ${spoken(lines, t)}. ${t.viewLatencyTip}` : undefined}
        onClick={clickable ? (e) => { e.stopPropagation(); onOpen(id, "latency") } : undefined}
        onKeyDown={clickable ? (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            e.stopPropagation()
            onOpen(id, "latency")
          }
        } : undefined}
        className={cn(
          "space-y-1.5 rounded-md pt-1",
          clickable && "group/ping -mx-1.5 -mb-1 cursor-pointer px-1.5 pb-1 transition-colors outline-none hover:bg-secondary/50 focus-visible:ring-[3px] focus-visible:ring-focus",
        )}
      >
        {lines.length
          ? lines.map((l) => <ProbeRow key={l.id} line={l} hours={hours} />)
          : [0, 1, 2].map((i) => (
              <div key={i} className="grid grid-cols-[5.25rem_minmax(0,1fr)_4.75rem] items-center gap-2" aria-hidden>
                <span className="h-2.5 rounded bg-muted" />
                <span className="h-2.5 rounded bg-muted/60" />
                <span className="h-2.5 rounded bg-muted" />
              </div>
            ))}
      </div>
    </div>
  )
})

/**
 * A table row's latency cell: the chosen probes' latest round trips on one
 * line, their names beneath. Asks once the row nears the screen.
 */
export const PingCell = memo(function PingCell({ id, onOpen }: { id: number; onOpen?: OpenNode }) {
  const { lang, t } = useI18n()
  const { show, probes, hours } = useContext(PingConfig)
  const box = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    if (!show || !box.current) return
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: "200px" })
    io.observe(box.current)
    return () => io.disconnect()
  }, [show])
  const entry = useNodePing(id, hours, show && near)
  const lines = probeLines(entry?.data, probes, hours, lang)
  const clickable = !!onOpen && lines.length > 0
  const cellTip = lines.length
    ? `${lines.map((l) => `${l.name} ${ms(l.latest, t.timeout)}${l.loss >= 1 ? ` · ${t.lossLabel} ${l.loss.toFixed(1)} %` : ""}`).join("\n")}${clickable ? `\n${t.clickViewLatency}` : ""}`
    : undefined
  return (
    <div
      ref={box}
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-label={clickable ? `${t.latencyLabel}: ${spoken(lines, t)}. ${t.viewLatencyTip}` : undefined}
      data-tip={cellTip}
      onClick={clickable ? (e) => { e.stopPropagation(); onOpen(id, "latency") } : undefined}
      onKeyDown={clickable ? (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          e.stopPropagation()
          onOpen(id, "latency")
        }
      } : undefined}
      className={cn(
        "tnum min-w-0 text-xs",
        clickable && "group/ping -mx-1.5 cursor-pointer rounded-md px-1.5 py-1 transition-colors outline-none hover:bg-secondary focus-visible:ring-[3px] focus-visible:ring-focus",
      )}
    >
      {!show ? null : lines.length ? (
        <>
          <div className="truncate">
            {lines.map((l, i) => (
              <span key={l.id} className={latencyTone(l.latest)}>
                {i > 0 && <span className="text-muted-foreground"> · </span>}
                {l.latest === undefined ? "—" : l.latest === null ? t.timeout : l.latest < 1 ? "<1" : Math.round(l.latest)}
              </span>
            ))}
            {lines.some((l) => typeof l.latest === "number") && <span className="text-muted-foreground"> ms</span>}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-muted-foreground transition-colors group-hover/ping:text-foreground">{lines.map((l) => l.label).join(" · ")}</div>
        </>
      ) : (
        <span className="text-muted-foreground">{entry ? "—" : "…"}</span>
      )}
    </div>
  )
})

/** Colored inline summary of probe lines, optionally clickable to jump to the latency tab. */
export function PingSummaryLines({ lines, onClick }: { lines: ProbeLine[]; onClick?: () => void }) {
  const { t } = useI18n()
  if (!lines.length) return null
  const content = lines.map((l, i) => (
    <span key={l.id}>
      {i > 0 && <span className="text-muted-foreground"> · </span>}
      <span className="whitespace-nowrap">
        <span className="text-muted-foreground">{l.name} </span>
        <span className={latencyTone(l.latest)}>{ms(l.latest, t.timeout)}</span>
      </span>
    </span>
  ))
  if (!onClick) return <span>{content}</span>
  return (
    <button
      type="button"
      onClick={onClick}
      data-tip={t.viewLatencyTip}
      className="cursor-pointer rounded-sm text-right outline-none hover:underline hover:decoration-border hover:underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-focus"
    >
      {content}
    </button>
  )
}
