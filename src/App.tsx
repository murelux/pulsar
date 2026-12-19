import { lazy, startTransition, Suspense, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { flushSync } from "react-dom"
import { EmptyState } from "@/components/EmptyState"
import { ErrorBoundary } from "@/components/ErrorBoundary"
import { BackIcon, DoorIcon, RippleIcon, SearchIcon } from "@/components/icons"
import { LangMenu, SceneMenu, ThemeMenu, type SceneChoice, type SceneId, type ThemeChoice } from "@/components/HeaderMenus"
import { currencyForLang, detectLang, I18nProvider, isLang, stringsFor, type Lang } from "@/lib/i18n"

import { Hero, type HeroVariant } from "@/components/Hero"
import { NodeHead } from "@/components/NodeCard"
import { NodeList } from "@/components/NodeList"
import { SceneStage } from "@/components/SceneStage"
import { TipLayer } from "@/components/Tip"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { readMeSnapshot, recordMeSnapshot } from "@/lib/admin"
import { api, useNodes } from "@/lib/api"
import { loadBambooKind, preloadBamboo } from "@/lib/bamboo"
import { cachedConfig, DEFAULTS, loadConfig, type Config } from "@/lib/config"
import { isSortKey, narrow, NO_FILTERS, searchNodes, type Filters } from "@/lib/filter"
import { applyFamily, applyPalette, canCrossFade, syncAllVisuals, transitionPalette, transitionScene, type PaletteFamily } from "@/lib/palette"
import { loadPondEngine, preloadPond } from "@/lib/pond"
import { loadRealmEngine, preloadRealm } from "@/lib/realm"
import { hush } from "@/lib/still"
import { useRates } from "@/lib/rates"
import { PingConfig, usePingRanks } from "@/components/CardPing"
import { cn } from "@/lib/utils"

const DEFAULT_ICON =
  'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><g fill="%238a8a8a"><rect x="2" y="9" width="3" height="5" rx="1"/><rect x="6.5" y="5" width="3" height="9" rx="1"/><rect x="11" y="2" width="3" height="12" rx="1"/></g></svg>'

const ICON_LINK = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
const INITIAL_ICON = ICON_LINK?.getAttribute("href") ?? "/favicon.svg"
// The hub stamps href="/favicon.svg" with the first 8 hex digits of the served
// file's SHA-256 (`?v=13772352` for our wraith public/favicon.svg). Any other
// digest means the operator uploaded a site icon in the panel.
const HAS_SITE_ICON =
  INITIAL_ICON !== "/favicon.svg" &&
  !INITIAL_ICON.startsWith("/favicon.svg?v=13772352") &&
  !INITIAL_ICON.startsWith("/favicon.svg?v=d777706a") &&
  !INITIAL_ICON.startsWith("/favicon.svg?v=8c067ea2")

const SCENE_IDS: readonly SceneId[] = ["wraith", "pond", "bamboo", "plum", "pine"]
const isSceneId = (value: string | null | undefined): value is SceneId => !!value && SCENE_IDS.includes(value as SceneId)
const familyOf = (scene: SceneId): PaletteFamily => (scene === "pond" ? "pond" : scene === "wraith" ? "wraith" : "ink")
const heroVariantOf = (scene: SceneId): HeroVariant => (scene === "pine" ? "pine" : "plain")

const SCENE_ICONS: Record<SceneId, string> = {
  wraith: INITIAL_ICON,
  pond: "/favicon-pond.svg",
  bamboo: "/favicon-bamboo.svg",
  plum: "/favicon-plum.svg",
  pine: "/favicon-pine.svg",
}

function sceneAttribution(scene: SceneId, t: ReturnType<typeof stringsFor>) {
  if (scene === "pond") {
    return (
      <>
        {t.creditKoi}
        <a className="hover:text-foreground" href="https://github.com/Ethan2258/monitor-theme-Glyphscape" target="_blank" rel="noreferrer">Glyphscape</a>
      </>
    )
  }
  if (scene === "bamboo" || scene === "plum" || scene === "pine") {
    return (
      <>
        {t.creditTrio}
        <a className="hover:text-foreground" href="https://github.com/52Lxcloud/monitor-winter-trio" target="_blank" rel="noreferrer">Winter Trio</a>
      </>
    )
  }
  return (
    <>
      {t.creditGhost}
      <a className="hover:text-foreground" href="https://github.com/Ethan2258/ascii-ghost" target="_blank" rel="noreferrer">ascii-ghost</a>
    </>
  )
}

function syncFavicon(href: string) {
  if (!HAS_SITE_ICON && ICON_LINK && ICON_LINK.getAttribute("href") !== href) ICON_LINK.href = href
}

function syncTitle(nodeName: string | undefined, siteName: string | undefined) {
  document.title = [nodeName, siteName || "Pulsar"].filter(Boolean).join(" · ")
}

type Me = { authed: boolean; github: boolean; site_name: string; public_page: boolean; history_days?: number; site?: string }

// Split out because the list page draws no chart: failed loads clear the cached
// request so a retry after a transient error or theme upgrade can recover.
type DetailComponent = typeof import("@/components/NodeDetail").NodeDetail
let detailReady: DetailComponent | null = null
let detailRequest: Promise<{ default: DetailComponent }> | null = null
const loadDetail = () =>
  (detailRequest ??= import("@/components/NodeDetail")
    .then((m) => {
      detailReady = m.NodeDetail
      return { default: m.NodeDetail }
    })
    .catch((e: unknown) => {
      detailRequest = null
      throw e
    }))
const LazyAdmin = lazy(() => import("@/components/AdminPage").then((m) => ({ default: m.AdminPage })))
const IS_ADMIN_ROUTE = location.pathname === "/admin" || location.pathname.startsWith("/admin/")
const LazyDetail = lazy(loadDetail)
const prefetchDetail = () => {
  void loadDetail().catch(() => {})
}

// Storage can be switched off for the site, and then even reading it throws.
function stored(key: string): string | null {
  try {
    const val = localStorage.getItem(key)
    if (val !== null) return val
    if (key.startsWith("pulsar:")) return localStorage.getItem(`inkpond:${key.slice(7)}`)
    return null
  } catch {
    return null
  }
}
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // The choice then lasts until the page is closed.
  }
}

type DetailTab = "resources" | "latency"

function revealCharts(smooth: boolean) {
  const area = document.getElementById("node-charts")
  if (!area) return false
  const top = area.getBoundingClientRect().top
  if (top > innerHeight * 0.45) area.scrollIntoView({ block: "start", behavior: smooth && !MOTION.matches ? "smooth" : "instant" })
  return true
}
function revealChartsSoon() {
  const until = performance.now() + 1500
  const look = () => {
    if (!revealCharts(true) && performance.now() < until) requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}

type EntryState = { k?: string; scroll?: number } | null
const newKey = () => Math.random().toString(36).slice(2, 10)
function entryKey() {
  const state = history.state as EntryState
  if (state?.k) return state.k
  const k = newKey()
  history.replaceState({ ...state, k }, "")
  return k
}

function useNodeRoute() {
  const read = (navigated = false): { id: number | null; tab: DetailTab; navigated: boolean } => {
    const match = location.pathname.match(/^\/node\/(\d+)\/?$/)
    const id = match ? Number(match[1]) : null
    const tab: DetailTab = id !== null && new URLSearchParams(location.search).get("tab") === "latency" ? "latency" : "resources"
    return { id, tab, navigated }
  }
  const [route, setRoute] = useState(() => read(false))
  const current = useRef(route)
  const listScroll = useRef(0)
  const opened = useRef<number | null>(null)
  const scrolls = useRef(new Map<string, number>())
  const entry = useRef("")
  const leaveList = (scroll: number) => {
    scrolls.current.set(entry.current, scroll)
    listScroll.current = scroll
  }
  const arrive = useRef<{ top: number; focus: number | null | "title"; charts?: boolean } | null>(null)
  useEffect(() => {
    entry.current = entryKey()
    const sync = () => {
      const from = current.current.id
      const next = read(true)
      current.current = next
      if (from === null && next.id !== null) leaveList(scrollY)
      entry.current = entryKey()
      if (next.id === from) return setRoute(next)
      const back = next.id === null
      const top = back ? (scrolls.current.get(entry.current) ?? (history.state as EntryState)?.scroll ?? 0) : 0
      arrive.current = { top, focus: back ? from : "title", charts: next.tab === "latency" }
      swapPage(() => setRoute(next))
    }
    addEventListener("popstate", sync)
    return () => removeEventListener("popstate", sync)
  }, [])
  useLayoutEffect(() => {
    const next = arrive.current
    if (next) {
      arrive.current = null
      scrollTo(0, next.top)
      if (next.charts && !revealCharts(false)) revealChartsSoon()
      const target =
        next.focus === "title"
          ? (next.charts && document.getElementById("node-tab-latency")) || document.querySelector<HTMLElement>("h1")
          : next.focus === null
            ? null
            : document.querySelector<HTMLElement>(`[data-node="${next.focus}"] a[href]`)
      if (target) {
        if (next.focus !== "title" && next.focus !== null) {
          const r = target.getBoundingClientRect()
          if (r.bottom < 0 || r.top > innerHeight) target.scrollIntoView({ block: "center", behavior: "instant" })
        }
        if (target.tagName === "H1" && !target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1")
        target.focus({ preventScroll: true })
      }
    }
    syncAllVisuals()
    if (landed) {
      const done = landed
      landed = null
      queueMicrotask(done)
    }
  }, [route.id])
  const go = useCallback((next: number | null, tab: DetailTab = "resources") => {
    const from = current.current.id
    if (next === from) {
      if (next === null || tab === current.current.tab) {
        scrollTo({ top: 0, behavior: MOTION.matches ? "instant" : "smooth" })
        return
      }
      history.replaceState({}, "", tab === "latency" ? `/node/${next}?tab=latency` : `/node/${next}`)
      const target = { id: next, tab, navigated: current.current.navigated }
      current.current = target
      setRoute(target)
      if (tab === "latency") revealChartsSoon()
      return
    }
    const path = next === null ? "/" : tab === "latency" ? `/node/${next}?tab=latency` : `/node/${next}`
    if (next !== null && from === null) {
      leaveList(scrollY)
      opened.current = next
      history.replaceState({ ...(history.state as EntryState), scroll: scrollY }, "")
    }
    if (location.pathname + location.search !== path) {
      entry.current = newKey()
      history.pushState({ k: entry.current }, "", path)
    }
    const back = next === null && from !== null
    arrive.current = {
      top: back ? listScroll.current : 0,
      focus: next === null ? (back ? opened.current : null) : "title",
      charts: next !== null && tab === "latency",
    }
    const target = { id: next, tab: next === null ? ("resources" as const) : tab, navigated: true }
    current.current = target
    swapPage(() => setRoute(target))
  }, [])
  const setTab = useCallback((tab: DetailTab) => {
    const id = current.current.id
    if (id === null || current.current.tab === tab) return
    const path = tab === "latency" ? `/node/${id}?tab=latency` : `/node/${id}`
    if (location.pathname + location.search !== path) history.replaceState({}, "", path)
    const next = { id, tab, navigated: current.current.navigated }
    current.current = next
    setRoute(next)
  }, [])
  useEffect(() => {
    const opening = current.current
    if (opening.id !== null && opening.tab === "latency" && scrollY === 0) revealChartsSoon()
  }, [])
  return [route.id, route.tab, route.navigated, go, setTab] as const
}

const MOTION = matchMedia("(prefers-reduced-motion: reduce)")
let routeSwapSeq = 0
function swapPage(change: () => void) {
  if (typeof document.startViewTransition !== "function" || MOTION.matches || document.hidden) {
    startTransition(change)
    return
  }
  hush(280)
  const seq = ++routeSwapSeq
  const root = document.documentElement
  root.classList.add("route-swap")
  const swap = document.startViewTransition(
    () =>
      new Promise<void>((resolve) => {
        landed = resolve
        startTransition(change)
        setTimeout(resolve, 1000)
      }),
  )
  void swap.finished
    .finally(() => {
      if (routeSwapSeq === seq) root.classList.remove("route-swap")
    })
    .catch(() => {})
}
let landed: (() => void) | null = null

const DARK_MEDIA = matchMedia("(prefers-color-scheme: dark)")

function useTheme(mode: Config["color_mode"] | null) {
  const [saved, setSaved] = useState(() => stored("theme"))
  const [remembered] = useState(() => stored("pulsar:mode"))
  const system = useSyncExternalStore(
    (notify) => {
      DARK_MEDIA.addEventListener("change", notify)
      return () => DARK_MEDIA.removeEventListener("change", notify)
    },
    () => DARK_MEDIA.matches,
  )
  const site = mode ?? remembered
  const dark = saved ? saved === "dark" : site === "dark" || (site !== "light" && system)

  useEffect(() => applyPalette(dark), [dark])
  useEffect(() => {
    if (mode) store("pulsar:mode", mode)
  }, [mode])

  const choice: ThemeChoice = saved === "light" || saved === "dark" ? saved : "auto"
  return [
    dark,
    choice,
    (next: ThemeChoice) => {
      const value = next === "auto" ? null : next
      if (value) store("theme", value)
      else {
        try {
          localStorage.removeItem("theme")
        } catch {
          // Then the choice lasts until the page is closed.
        }
      }
      const nextDark = value ? value === "dark" : site === "dark" || (site !== "light" && system)
      if (nextDark === dark) return setSaved(value)
      transitionPalette(nextDark, () => flushSync(() => setSaved(value)))
    },
  ] as const
}

function ThemeSwitch({ mode }: { mode: Config["color_mode"] | null }) {
  const [, choice, pick] = useTheme(mode)
  return <ThemeMenu choice={choice} onPick={pick} />
}

export default function App() {
  const [me, setMe] = useState<Me | null>(() => readMeSnapshot<Me>())
  const [meError, setMeError] = useState("")
  const [config, setConfig] = useState<Config | null>(cachedConfig)
  const settings = config ?? DEFAULTS
  const ping = useMemo(
    () => ({ show: settings.show_ping, probes: "", hours: Number(settings.ping_hours) || 1 }),
    [settings.show_ping, settings.ping_hours],
  )
  const [savedScene, setSavedScene] = useState<SceneId | null>(() => {
    const s = stored("pulsar:scene")
    return isSceneId(s) ? s : null
  })
  const [sceneOn, setSceneOn] = useState(() => stored("pulsar:pond") !== "off")
  const defaultScene: SceneId = isSceneId(config?.scene) ? config.scene : "wraith"
  const lastScene: SceneId = savedScene ?? defaultScene
  const sceneChoice: SceneChoice = sceneOn ? lastScene : "off"
  const activeScene: SceneChoice = config?.pond !== false && sceneOn ? lastScene : "off"
  const family = familyOf(lastScene)
  const heroVariant: HeroVariant = activeScene === "off" ? "plain" : heroVariantOf(activeScene)

  useEffect(() => {
    applyFamily(family)
  }, [family])
  useEffect(() => {
    if (config?.scene && isSceneId(config.scene)) store("pulsar:scene-site", config.scene)
  }, [config?.scene])

  const pickScene = (next: SceneChoice) => {
    if (next === sceneChoice) return
    const commit = () => {
      if (next === "off") {
        store("pulsar:pond", "off")
        setSceneOn(false)
      } else {
        store("pulsar:pond", "on")
        store("pulsar:scene", next)
        setSavedScene(next)
        setSceneOn(true)
        applyFamily(familyOf(next))
      }
    }
    const prepare = () => {
      if (next === "off") return undefined
      if (next === "wraith") return loadRealmEngine()
      if (next === "pond") return loadPondEngine()
      return loadBambooKind(next === "plum" ? "landscape" : next)
    }
    if (transitionScene(prepare, () => flushSync(commit))) return
    commit()
  }

  const [open, detailTab, navigated, go, setDetailTab] = useNodeRoute()
  const listRef = useRef<HTMLElement>(null)
  const footRef = useRef<HTMLElement>(null)
  const listTop = useRef<{ scene: boolean; open: number | null; top: number } | null>(null)
  const tallScene = activeScene === "wraith"
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    const top = list.getBoundingClientRect().top + scrollY
    const was = listTop.current
    listTop.current = { scene: tallScene, open, top }
    if (canCrossFade()) return
    if (!was || was.open !== open || was.scene === tallScene || Math.abs(was.top - top) < 1) return
    if (MOTION.matches) return
    const from = `translateY(${was.top - top}px)`
    for (const el of [list, footRef.current]) {
      el?.animate([{ transform: from }, { transform: "none" }], { duration: 560, easing: "cubic-bezier(0.37, 0, 0.63, 1)" })
    }
  }, [tallScene, open])

  const iconHref = HAS_SITE_ICON ? INITIAL_ICON : activeScene === "off" ? DEFAULT_ICON : SCENE_ICONS[activeScene]
  useEffect(() => syncFavicon(iconHref), [iconHref])
  const rates = useRates(config ? config.live_rates : null)
  const nodesEnabled = !IS_ADMIN_ROUTE && !meError && (!me || me.public_page || me.authed)
  const { nodes, error, closed } = useNodes(nodesEnabled)
  const [filters, setFilters] = useState<Filters>(() => {
    const sort = stored("pulsar:sort")
    return { ...NO_FILTERS, sort: isSortKey(sort) ? sort : "default" }
  })
  useEffect(() => store("pulsar:sort", filters.sort), [filters.sort])
  const [layout, setLayout] = useState<"cards" | "table">(() => (stored("pulsar:view") === "table" ? "table" : "cards"))
  useEffect(() => store("pulsar:view", layout), [layout])

  const loadMe = useCallback(() => {
    return api<Me>("/me")
      .then((next) => {
        recordMeSnapshot(next)
        setMe(next)
        setMeError("")
      })
      .catch((e: Error) => setMeError(e.message))
  }, [])

  const headRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void loadMe()
    void loadConfig().then(setConfig)
    const runIdle = () => {
      prefetchDetail()
      if (lastScene === "wraith") preloadRealm()
      else if (lastScene === "pond") preloadPond()
      else preloadBamboo(lastScene === "plum" ? "landscape" : lastScene)
    }
    if (typeof requestIdleCallback === "function") {
      const id = requestIdleCallback(runIdle, { timeout: 1500 })
      return () => cancelIdleCallback(id)
    }
    const timer = setTimeout(runIdle, 600)
    return () => clearTimeout(timer)
  }, [loadMe, lastScene])

  useEffect(() => {
    if (closed) void loadMe()
  }, [closed, loadMe])

  const sorted = useMemo(() => [...(nodes ?? [])].sort((a, b) => a.sort - b.sort || a.id - b.id), [nodes])
  const selected = sorted.find((n) => n.id === open)
  const effectiveSort = filters.sort === "ping" && !settings.show_ping ? "default" : filters.sort
  const pingIds = useMemo(() => sorted.filter((n) => n.cpu_cores > 0 || n.mem_total > 0).map((n) => n.id), [sorted])
  const pingRanks = usePingRanks(pingIds, effectiveSort === "ping" && open === null, ping)
  const query = useDeferredValue(filters.query)
  const { group, region, status } = filters
  const scoped = useMemo(
    () => narrow(sorted, { group, region, status, sort: effectiveSort, query: "" }, pingRanks, rates),
    [sorted, group, region, status, effectiveSort, pingRanks, rates],
  )
  const searched = useMemo(() => searchNodes(scoped.shown, query), [scoped.shown, query])
  const view = useMemo(() => ({ ...scoped, shown: searched }), [scoped, searched])
  const overview = scoped.shown
  const pickRegion = useCallback((region: string | null) => setFilters((f) => ({ ...f, region })), [])
  useEffect(() => {
    if (nodes && (view.group !== filters.group || view.region !== filters.region)) {
      // oxlint-disable-next-line react/set-state-in-effect
      setFilters({ ...filters, group: view.group, region: view.region })
    }
  }, [nodes, view.group, view.region, filters])

  useEffect(() => syncTitle(selected?.name, me?.site_name), [selected?.name, me?.site_name])

  const [lang, setLang] = useState<Lang>(() => {
    const saved = stored("pulsar:lang")
    return isLang(saved) ? saved : detectLang()
  })
  const pickLang = useCallback((next: Lang) => {
    store("pulsar:lang", next)
    setLang(next)
  }, [])
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  const t = useMemo(() => stringsFor(lang), [lang])
  const primary = currencyForLang(lang)
  const secondary = primary === "USD" ? (settings.primary_currency !== "USD" ? settings.primary_currency : "CNY") : "USD"
  const i18nValue = useMemo(() => ({ lang, setLang: pickLang, t, currency: primary }), [lang, pickLang, t, primary])

  if (IS_ADMIN_ROUTE) {
    return (
      <I18nProvider value={i18nValue}>
      <ErrorBoundary
        fallback={(retry) => (
          <div className="grid min-h-svh place-items-center p-6">
            <EmptyState alert title={t.adminLoadError} action={{ label: t.retry, onClick: retry }}>
              {t.adminLoadHint}
            </EmptyState>
          </div>
        )}
      >
        <Suspense fallback={<div className="grid min-h-svh place-items-center text-sm text-muted-foreground">{t.loading}</div>}>
          <LazyAdmin />
        </Suspense>
      </ErrorBoundary>
      </I18nProvider>
    )
  }

  if (!me || !config) return (
    <div className="relative isolate min-h-svh">
      <div className="relative grid min-h-svh place-items-center p-6 text-sm text-muted-foreground">
        {meError ? <EmptyState alert title={t.loadError} action={{ label: t.retry, onClick: loadMe }}>{meError}</EmptyState> : <span data-sky-avoid="">{t.loading}</span>}
      </div>
    </div>
  )

  const Detail = detailReady ?? LazyDetail
  const notice = settings.notice.trim()

  return (
    <I18nProvider value={i18nValue}>
    <PingConfig value={ping}>
    <div className="flex min-h-svh flex-col">
      <TipLayer />
      {open === null && (
        <a
          href="#nodes"
          onClick={(e) => {
            e.preventDefault()
            const list = document.getElementById("nodes")
            list?.focus({ preventScroll: true })
            list?.scrollIntoView({ block: "start" })
          }}
          className="sr-only rounded-full border bg-popover px-4 py-2 text-sm shadow-sm outline-none focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus-visible:ring-[3px] focus-visible:ring-focus"
        >
          {t.skipToNodes}
        </a>
      )}
      <div ref={headRef} className={cn("scene-band relative isolate", tallScene && "tall-scene")}>
        <SceneStage
          hostRef={headRef}
          scene={activeScene}
          feed={settings.pond_feed}
          fish={settings.pond_fish}
          density={settings.bamboo_density}
        />
        <header className="relative z-20 mx-auto flex w-full max-w-[1320px] items-center gap-1 px-4 py-4 sm:px-6">
          <button
            data-sky-dim=""
            data-pond-dim=""
            data-ink-dim=""
            className="mr-auto flex min-w-0 items-center gap-2.5 font-semibold transition-opacity hover:opacity-70"
            onClick={() => go(null)}
          >
            <img src={iconHref} alt="" className="size-5 shrink-0" />
            <span className="truncate text-[15px]">{me.site_name || "Pulsar"}</span>
          </button>
          <div data-sky-dim="" data-pond-dim="" data-ink-dim="" className="flex shrink-0 items-center gap-1">
            <a
              href="/admin"
              className="mr-1 inline-flex h-8 items-center gap-1 rounded-full px-2 text-xs text-muted-foreground transition-colors outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-focus"
              data-tip={me.authed ? t.adminTipAuthed : t.adminTipGuest}
            >
              <DoorIcon className="size-4" />
              <span className="hidden sm:inline">{me.authed ? t.admin : t.login}</span>
            </a>
            {config?.pond && <SceneMenu choice={sceneChoice} lastScene={lastScene} onPick={pickScene} />}
            <LangMenu choice={lang} onPick={pickLang} />
            <ThemeSwitch mode={config?.color_mode ?? null} />
          </div>
        </header>

        {notice && (
          <div className="relative mx-auto w-full max-w-[1320px] px-4 sm:px-6">
            <Card className="items-start gap-2.5 bg-card px-4 py-3 text-sm">
              <RippleIcon className="mt-0.5 size-4 shrink-0 text-marker" />
              <p className="min-w-0 leading-relaxed break-words whitespace-pre-wrap">{notice}</p>
            </Card>
          </div>
        )}

        {open !== null ? (
          selected ? <NodeHead node={selected} onBack={() => go(null)} /> : <div className="h-28" />
        ) : !nodes || !config ? (
          <div className="h-[22rem]" />
        ) : (
          <Hero
            nodes={overview}
            scope={view.inGroup}
            region={view.region}
            onRegion={pickRegion}
            onOpen={go}
            summary={settings.show_summary}
            globe={settings.show_globe}
            variant={heroVariant}
            cost={settings.show_price && settings.show_cost && sorted.some((n) => n.price > 0)}
            rates={rates}
            primary={primary}
            secondary={secondary}
          />
        )}
      </div>

      <main ref={listRef} id="nodes" tabIndex={-1} className="mx-auto w-full max-w-[1320px] flex-1 scroll-mt-4 px-4 pb-10 outline-none sm:px-6">
        {open === null && <h1 className="sr-only">{me.site_name || "Pulsar"} · {t.nodeListAria}</h1>}
        <div key={open === null ? "list" : "detail"} className={cn("space-y-5", navigated && "route-main-enter")}>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        {open !== null ? (
          !nodes ? (
            <Skeleton className="h-96" />
          ) : selected ? (
            <Card className="flex-col bg-card p-4 sm:p-6">
              <ErrorBoundary
                key={selected.id}
                fallback={(retry) => (
                  <div className="py-10">
                    <EmptyState alert title={t.detailLoadError} action={{ label: t.retry, onClick: retry }}>
                      {t.detailLoadHint}
                    </EmptyState>
                  </div>
                )}
              >
                <Suspense fallback={<Skeleton className="h-[34rem]" />}>
                  <Detail
                    key={selected.id}
                    node={selected}
                    historyDays={me.history_days ?? 7}
                    price={settings.show_price}
                    rates={rates}
                    primary={primary}
                    secondary={secondary}
                    tab={detailTab}
                    onTab={setDetailTab}
                  />
                </Suspense>
              </ErrorBoundary>
            </Card>
          ) : (
            <div className="py-10">
              <EmptyState icon={SearchIcon} title={t.nodeNotFound} action={{ label: t.backToAllNodes, onClick: () => go(null), icon: BackIcon }}>
                {t.nodeNotFoundHint}
              </EmptyState>
            </div>
          )
        ) : !nodes || !config ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-72" />
            ))}
          </div>
        ) : (
          <NodeList
            nodes={sorted}
            groups={view.groups}
            ungrouped={view.ungrouped}
            group={view.group}
            shown={view.shown}
            counts={view.counts}
            filters={filters}
            onFilters={setFilters}
            onOpen={go}
            onPrefetch={prefetchDetail}
            toolbar={settings.show_toolbar}
            price={settings.show_price}
            ping={settings.show_ping}
            rates={rates}
            primary={primary}
            view={layout}
            onView={setLayout}
          />
        )}
        </div>
      </main>

      <footer ref={footRef} className="mx-auto w-full max-w-[1320px] px-4 pt-4 pb-10 text-center text-xs text-muted-foreground sm:px-6">
        {settings.footer.trim() && <p className="mb-1 break-words">{settings.footer.trim()}</p>}
        <p>
          <a className="hover:text-foreground" href="https://github.com/murelux/pulsar" target="_blank" rel="noreferrer">Pulsar</a>
          <span className="mx-1.5 opacity-50">·</span>
          {sceneAttribution(lastScene, t)}
        </p>
      </footer>
    </div>
    </PingConfig>
    </I18nProvider>
  )
}
