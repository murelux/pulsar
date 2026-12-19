const ME_KEY = "inkpond:me"
const NODES_KEY = "inkpond:nodes"
let meSnapshot: unknown = null
let nodesSnapshot: { nodes: unknown[]; admin: boolean } | null = null

function readSession<T>(key: string): T | null {
  try {
    const raw = typeof sessionStorage !== "undefined" ? sessionStorage.getItem(key) : null
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function writeSession(key: string, value: unknown) {
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage may be disabled for the site.
  }
}

function removeSession(key: string) {
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(key)
  } catch {
    // Ignore storage errors.
  }
}

export function recordMeSnapshot(me: unknown) {
  meSnapshot = me
  const m = me as { public_page?: boolean; authed?: boolean } | null
  if (m && (m.public_page || m.authed)) writeSession(ME_KEY, me)
}

export function readMeSnapshot<T>(): T | null {
  return (meSnapshot as T | null) ?? readSession<T>(ME_KEY)
}

export function recordNodesSnapshot(nodes: unknown[], admin?: boolean) {
  if (typeof admin === "boolean") nodesSnapshot = { nodes, admin }
  if (admin) removeSession(NODES_KEY)
  else writeSession(NODES_KEY, nodes)
}

export function clearNodesSnapshot() {
  nodesSnapshot = null
  removeSession(NODES_KEY)
}

export function readNodesSnapshot<T>(): T[] | null {
  if (nodesSnapshot?.nodes) return nodesSnapshot.nodes as T[]
  const cached = readSession<unknown>(NODES_KEY)
  return Array.isArray(cached) ? (cached as T[]) : null
}

export type ProviderTraffic = {
  used: number
  limit: number
  multiplier: number
  next_reset: number
  synced_at: number
  error?: string
}

export type AdminNode = {
  id: number
  slug: string
  name: string
  sort: number
  public: boolean
  online: boolean
  country: string
  group: string
  public_remark: string
  remark: string
  price: number
  currency: string
  billing_cycle: string
  expires_at: string | null
  traffic_base: 1000 | 1024
  traffic_limit: number
  traffic_mode: string
  traffic_reset_day: number
  has_token: boolean
  vpc_binding: string
  provider: "" | "kiwivm"
  provider_veid: string
  has_provider_api_key: boolean
  provider_traffic: ProviderTraffic | null
  last_seen: number
  agent_version: string
  hostname: string
}

export type ProbeRegionConfig = {
  region: string
  ct_tcp: string
  cu_tcp: string
  cm_tcp: string
}

export type ProbeTargetConfig = {
  id: number
  name: string
  type: "tcp"
  target: string
}

export type ProbeConfig = {
  report_interval_seconds: number
  interval_seconds: number
  timeout_ms: number
  regions: ProbeRegionConfig[]
  probes: ProbeTargetConfig[]
}

export type AdminSettings = {
  site_name: string
  public_page: boolean
  history_days: number
  theme_config: {
    notice: string
    footer: string
    show_summary: boolean
    show_globe: boolean
    show_toolbar: boolean
    show_price: boolean
    show_cost: boolean
    primary_currency: "CNY" | "USD" | "TWD" | "GBP" | "EUR" | "JPY" | "KRW"
    secondary_currency: "CNY" | "USD" | "TWD" | "GBP" | "EUR" | "JPY" | "KRW"
    live_rates: boolean
    show_ping: boolean
    ping_hours: "1" | "6" | "24"
    pond: boolean
    scene: "wraith" | "pond" | "bamboo" | "plum" | "pine"
    pond_feed: boolean
    pond_fish: "auto" | "few" | "many"
    bamboo_density: "sparse" | "medium" | "lush"
  }
  probe_config: ProbeConfig
  vpc_bindings: string[]
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "same-origin",
    ...init,
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  })
  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new Error(text.trim() || `HTTP ${res.status}`)
  }
  return (await res.json()) as T
}

export const adminFetchMe = () => req<{ email: string; sub: string }>("/api/admin/me")
export const adminFetchSettings = () => req<AdminSettings>("/api/admin/settings")
export const adminUpdateSettings = (patch: Record<string, unknown>) =>
  req<AdminSettings>("/api/admin/settings", { method: "PATCH", body: JSON.stringify(patch) })
export const adminResetDefaults = () => req<AdminSettings>("/api/admin/reset", { method: "POST" })
export const adminFetchNodes = () => req<{ nodes: AdminNode[] }>("/api/admin/nodes")
export const adminCreateNode = (input: Record<string, unknown>) =>
  req<{ node: AdminNode; token: string }>("/api/admin/nodes", { method: "POST", body: JSON.stringify(input) })
export const adminUpdateNode = (id: number, patch: Record<string, unknown>) =>
  req<AdminNode>(`/api/admin/nodes/${id}`, { method: "PATCH", body: JSON.stringify(patch) })
export const adminDeleteNode = (id: number) =>
  req<{ ok: boolean }>(`/api/admin/nodes/${id}`, { method: "DELETE" })
export const adminRegenToken = (id: number) =>
  req<{ node: AdminNode; token: string }>(`/api/admin/nodes/${id}/token`, { method: "POST" })
export const adminSyncNodeProvider = (id: number) =>
  req<AdminNode>(`/api/admin/nodes/${id}/sync`, { method: "POST" })
