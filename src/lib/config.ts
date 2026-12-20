import { api } from "@/lib/api"

/** Public site display settings served by `/api/config`. */
export type Config = {
  notice: string
  show_summary: boolean
  show_globe: boolean
  show_toolbar: boolean
  footer: string
  show_price: boolean
  show_cost: boolean
  live_rates: boolean
  show_ping: boolean
  ping_hours: "1" | "6" | "24"
  pond: boolean
  scene: "wraith" | "pond" | "bamboo" | "plum" | "pine"
  pond_feed: boolean
  pond_fish: "auto" | "few" | "many"
  bamboo_density: "sparse" | "medium" | "lush"
}

export const DEFAULTS: Config = {
  notice: "",
  show_summary: true,
  show_globe: true,
  show_toolbar: true,
  footer: "",
  show_price: true,
  show_cost: true,
  live_rates: true,
  show_ping: true,
  ping_hours: "1",
  pond: true,
  scene: "wraith",
  pond_feed: true,
  pond_fish: "auto",
  bamboo_density: "medium",
}

const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback)
const str = (v: unknown, fallback: string) => (typeof v === "string" ? v : fallback)
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback

function pick(saved: Record<string, unknown>): Config {
  return {
    notice: str(saved.notice, DEFAULTS.notice),
    show_summary: bool(saved.show_summary, DEFAULTS.show_summary),
    show_globe: bool(saved.show_globe, DEFAULTS.show_globe),
    show_toolbar: bool(saved.show_toolbar, DEFAULTS.show_toolbar),
    footer: str(saved.footer, DEFAULTS.footer),
    show_price: bool(saved.show_price, DEFAULTS.show_price),
    show_cost: bool(saved.show_cost, DEFAULTS.show_cost),
    live_rates: bool(saved.live_rates, DEFAULTS.live_rates),
    show_ping: bool(saved.show_ping, DEFAULTS.show_ping),
    ping_hours: oneOf(saved.ping_hours, ["1", "6", "24"] as const, DEFAULTS.ping_hours),
    pond: bool(saved.pond, DEFAULTS.pond),
    scene: oneOf(saved.scene, ["wraith", "pond", "bamboo", "plum", "pine"] as const, DEFAULTS.scene),
    pond_feed: bool(saved.pond_feed, DEFAULTS.pond_feed),
    pond_fish: oneOf(saved.pond_fish, ["auto", "few", "many"] as const, DEFAULTS.pond_fish),
    bamboo_density: oneOf(saved.bamboo_density, ["sparse", "medium", "lush"] as const, DEFAULTS.bamboo_density),
  }
}

const CACHE_KEY = "pulsar:config"

/** Last validated settings saved in this browser, for immediate mount across navigations. */
export function cachedConfig(): Config | null {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(CACHE_KEY) : null
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === "object" ? pick(parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** Fetches the operator's settings from `/api/config`. Any failure falls back to cache or defaults. */
export function loadConfig(): Promise<Config> {
  return api<Record<string, unknown>>("/config")
    .then((saved) => {
      const cfg = pick(saved && typeof saved === "object" ? saved : {})
      try {
        if (typeof localStorage !== "undefined") localStorage.setItem(CACHE_KEY, JSON.stringify(cfg))
      } catch {
        // Storage may be disabled for the site.
      }
      return cfg
    })
    .catch(() => cachedConfig() ?? DEFAULTS)
}
