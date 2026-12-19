import type { ComputedMetrics, CounterState } from "./collector.ts"
import type { ProviderTraffic, ProviderType } from "./provider.ts"

export const OFFLINE_AFTER_SECONDS = 180
export const MINUTE_RETENTION_SECONDS = 7 * 86_400
export const HOUR_RETENTION_SECONDS = 30 * 86_400

export type NodeRecord = {
  id: number
  slug: string
  name: string
  sort: number
  public: boolean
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
  vpc_binding?: string
  token_hash?: string
  provider?: ProviderType
  provider_veid?: string
  provider_api_key?: string
  provider_traffic?: ProviderTraffic | null
  os: string
  kernel: string
  arch: string
  virt: string
  cpu_name: string
  cpu_cores: number
  mem_total: number
  swap_total: number
  disk_total: number
  agent_version: string
  hostname: string
  last_seen: number
  counters: CounterState | null
  metrics: ComputedMetrics | null
}

export type PrimaryCurrency = "CNY" | "USD" | "TWD" | "GBP" | "EUR" | "JPY" | "KRW"

export type ThemeConfig = {
  notice: string
  footer: string
  show_summary: boolean
  show_globe: boolean
  show_toolbar: boolean
  show_price: boolean
  show_cost: boolean
  primary_currency: PrimaryCurrency
  secondary_currency: PrimaryCurrency
  live_rates: boolean
  show_ping: boolean
  ping_hours: "1" | "6" | "24"
  pond: boolean
  scene: "wraith" | "pond" | "bamboo" | "plum" | "pine"
  pond_feed: boolean
  pond_fish: "auto" | "few" | "many"
  bamboo_density: "sparse" | "medium" | "lush"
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

export type SiteSettings = {
  site_name: string
  public_page: boolean
  history_days: number
  theme_config: ThemeConfig
  probe_config: ProbeConfig
}

const MAX_PROBE_TARGETS = 48
const MAX_PROBE_REGIONS = 24

const PROBE_SLOTS: readonly {
  key: keyof Omit<ProbeRegionConfig, "region">
  carrier: "电信" | "联通" | "移动"
}[] = [
  { key: "ct_tcp", carrier: "电信" },
  { key: "cu_tcp", carrier: "联通" },
  { key: "cm_tcp", carrier: "移动" },
]

export function isValidHostPort(raw: string): boolean {
  const s = raw.trim()
  if (!s || s.length > 128) return false
  const m = s.match(/^(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+):(\d{1,5})$/)
  if (!m) return false
  const port = Number(m[2])
  return Number.isInteger(port) && port >= 1 && port <= 65535
}

export function compileProbeTargets(regions: ProbeRegionConfig[]): ProbeTargetConfig[] {
  const out: ProbeTargetConfig[] = []
  let id = 1
  for (const r of regions) {
    const region = r.region.trim().slice(0, 16)
    for (const slot of PROBE_SLOTS) {
      if (out.length >= MAX_PROBE_TARGETS) return out
      const target = r[slot.key].trim()
      if (!target || !isValidHostPort(target)) continue
      out.push({
        id: id++,
        name: `${region ? `${region} ` : ""}${slot.carrier} TCP`,
        type: "tcp",
        target,
      })
    }
  }
  return out
}

export function probesVersion(
  cfg: Pick<ProbeConfig, "report_interval_seconds" | "interval_seconds" | "timeout_ms" | "probes">,
): string {
  const payload = JSON.stringify({
    report_interval_seconds: cfg.report_interval_seconds,
    interval_seconds: cfg.interval_seconds,
    timeout_ms: cfg.timeout_ms,
    probes: cfg.probes,
  })
  let h = 2166136261
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(16).padStart(8, "0")
}

export const DEFAULT_PROBE_REGIONS: ProbeRegionConfig[] = [
  {
    region: "北京",
    ct_tcp: "bj-ct-v4.ip.zstaticcdn.com:80",
    cu_tcp: "bj-cu-v4.ip.zstaticcdn.com:80",
    cm_tcp: "bj-cm-v4.ip.zstaticcdn.com:80",
  },
]

export const DEFAULT_PROBE_CONFIG: ProbeConfig = {
  report_interval_seconds: 15,
  interval_seconds: 60,
  timeout_ms: 2500,
  regions: DEFAULT_PROBE_REGIONS,
  probes: compileProbeTargets(DEFAULT_PROBE_REGIONS),
}

export const DEFAULT_THEME_CONFIG: ThemeConfig = {
  notice: "",
  footer: "",
  show_summary: true,
  show_globe: true,
  show_toolbar: true,
  show_price: true,
  show_cost: true,
  primary_currency: "CNY",
  secondary_currency: "USD",
  live_rates: true,
  show_ping: true,
  ping_hours: "1",
  pond: true,
  scene: "wraith",
  pond_feed: true,
  pond_fish: "auto",
  bamboo_density: "medium",
}

export const DEFAULT_SETTINGS: SiteSettings = {
  site_name: "Pulsar",
  public_page: true,
  history_days: 30,
  theme_config: DEFAULT_THEME_CONFIG,
  probe_config: DEFAULT_PROBE_CONFIG,
}

export type MetricRow = {
  ts: number
  cpu: number
  cpu_max: number
  mem_used: number
  swap_used: number
  disk_used: number
  net_rx: number
  net_rx_max: number
  net_tx: number
  net_tx_max: number
  tcp: number
  udp: number
  procs: number
  minutes: number
}

export type RawPingSample = {
  task_id: number
  name: string
  ts: number
  latency: number | null
  ok: boolean
}

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

export function isReadOnlyMethod(method: string): boolean {
  const m = method.toUpperCase()
  return m === "GET" || m === "HEAD"
}

export function discoverVpcBindings(env: Record<string, unknown>): string[] {
  return Object.keys(env)
    .filter((k) => {
      if (!/^NODE_[A-Z0-9_]+$/.test(k)) return false
      const v = env[k]
      return !!v && typeof v === "object" && typeof (v as { fetch?: unknown }).fetch === "function"
    })
    .sort()
}

export function computeDaysUntil(date: string | null, nowMs = Date.now()): number | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const target = Date.parse(`${date}T00:00:00Z`)
  if (!Number.isFinite(target)) return null
  const d = new Date(nowMs)
  const today = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  return Math.round((target - today) / 86_400_000)
}

export function computeMonthUsed(mode: string, rx: number, tx: number): number {
  switch (mode) {
    case "up":
      return tx
    case "down":
      return rx
    case "max":
      return Math.max(rx, tx)
    default:
      return rx + tx
  }
}

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value)
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder()
  const ab = enc.encode(a)
  const bb = enc.encode(b)
  if (ab.length !== bb.length) return false
  let diff = 0
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i]
  return diff === 0
}

export function generateNodeToken(): string {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")
}

export function slugifyNodeName(name: string, fallbackId: number): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
  return clean || `node-${fallbackId}`
}

export function formatMonthStart(monthKey: string | undefined, resetDay: number): string {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return ""
  const [yStr, mStr] = monthKey.split("-")
  const y = Number(yStr)
  const m = Number(mStr)
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return ""
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const day = Math.min(daysInMonth, Math.max(1, Math.floor(resetDay || 1)))
  return `${monthKey}-${String(day).padStart(2, "0")}`
}

/** Projects an internal node record into the payload shape expected by the Pulsar frontend. */
export function serializeNode(node: NodeRecord, admin: boolean, nowSec = Math.floor(Date.now() / 1000)) {
  const online = node.last_seen > 0 && nowSec - node.last_seen <= OFFLINE_AFTER_SECONDS
  const lastSeenAgo = node.last_seen > 0 ? Math.max(0, nowSec - node.last_seen) : null
  const m = node.metrics
  const monthRx = m?.month_rx ?? node.counters?.month_rx ?? 0
  const monthTx = m?.month_tx ?? node.counters?.month_tx ?? 0
  const providerTraffic =
    node.provider === "kiwivm" && node.provider_traffic && node.provider_traffic.synced_at > 0
      ? node.provider_traffic
      : null
  const monthUsed = providerTraffic
    ? providerTraffic.used
    : computeMonthUsed(node.traffic_mode, monthRx, monthTx)
  const trafficLimit = providerTraffic && providerTraffic.limit > 0
    ? providerTraffic.limit
    : node.traffic_limit
  const trafficResetDay = providerTraffic && providerTraffic.next_reset > 0
    ? new Date(providerTraffic.next_reset * 1000).getUTCDate()
    : node.traffic_reset_day
  const base = {
    id: node.id,
    name: node.name,
    sort: node.sort,
    public: node.public,
    online,
    country: node.country,
    group: node.group,
    public_remark: node.public_remark,
    last_seen: node.last_seen,
    last_seen_ago: lastSeenAgo,
    metrics: m
      ? {
          uptime: m.uptime,
          cpu: m.cpu,
          load: m.load,
          mem_total: m.mem_total,
          mem_used: m.mem_used,
          swap_total: m.swap_total,
          swap_used: m.swap_used,
          disk_total: m.disk_total,
          disk_used: m.disk_used,
          net_rx: m.net_rx,
          net_tx: m.net_tx,
          total_rx: m.total_rx,
          total_tx: m.total_tx,
          month_rx: m.month_rx,
          month_tx: m.month_tx,
          tcp: m.tcp,
          udp: m.udp,
          procs: m.procs,
        }
      : null,
    os: node.os,
    kernel: node.kernel,
    arch: node.arch,
    virt: node.virt,
    cpu_name: node.cpu_name,
    cpu_cores: node.cpu_cores,
    mem_total: node.mem_total,
    swap_total: node.swap_total,
    disk_total: node.disk_total,
    agent_version: node.agent_version,
    price: node.price,
    currency: node.currency,
    billing_cycle: node.billing_cycle,
    expires_at: node.expires_at,
    expires_in: computeDaysUntil(node.expires_at, nowSec * 1000),
    traffic_base: node.traffic_base,
    traffic_limit: trafficLimit,
    traffic_mode: node.traffic_mode,
    traffic_reset_day: trafficResetDay,
    total_rx: m?.total_rx ?? node.counters?.total_rx ?? 0,
    total_tx: m?.total_tx ?? node.counters?.total_tx ?? 0,
    month_rx: monthRx,
    month_tx: monthTx,
    month_used: monthUsed,
    month_start: formatMonthStart(node.counters?.month_key, node.traffic_reset_day),
    day_rx: m?.day_rx ?? node.counters?.day_rx ?? 0,
    day_tx: m?.day_tx ?? node.counters?.day_tx ?? 0,
  }
  if (!admin) return base
  return {
    ...base,
    // Keep manual fallback quota/reset day intact when editing in /admin.
    traffic_limit: node.traffic_limit,
    traffic_reset_day: node.traffic_reset_day,
    slug: node.slug,
    hostname: node.hostname,
    remark: node.remark,
    has_token: Boolean(node.token_hash),
    vpc_binding: node.vpc_binding ?? "",
    provider: node.provider ?? "",
    provider_veid: node.provider_veid ?? "",
    has_provider_api_key: Boolean(node.provider_api_key),
    provider_traffic: node.provider_traffic ?? null,
  }
}

/** Buckets raw metric rows down to at most `points` points using `step` seconds. */
export function bucketMetrics(rows: MetricRow[], step: number): MetricRow[] {
  if (!rows.length) return []
  const map = new Map<number, MetricRow[]>()
  for (const r of rows) {
    const key = Math.floor(r.ts / step) * step
    let list = map.get(key)
    if (!list) map.set(key, (list = []))
    list.push(r)
  }
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([ts, g]) => {
      const avg = (fn: (r: MetricRow) => number) => g.reduce((s, r) => s + fn(r), 0) / g.length
      const max = (fn: (r: MetricRow) => number) => g.reduce((s, r) => Math.max(s, fn(r)), 0)
      return {
        ts,
        cpu: Math.round(avg((r) => r.cpu) * 100) / 100,
        cpu_max: Math.round(max((r) => r.cpu_max) * 100) / 100,
        mem_used: Math.round(avg((r) => r.mem_used)),
        swap_used: Math.round(avg((r) => r.swap_used)),
        disk_used: Math.round(avg((r) => r.disk_used)),
        net_rx: Math.round(avg((r) => r.net_rx) * 100) / 100,
        net_rx_max: Math.round(max((r) => r.net_rx_max) * 100) / 100,
        net_tx: Math.round(avg((r) => r.net_tx) * 100) / 100,
        net_tx_max: Math.round(max((r) => r.net_tx_max) * 100) / 100,
        tcp: Math.round(avg((r) => r.tcp)),
        udp: Math.round(avg((r) => r.udp)),
        procs: Math.round(avg((r) => r.procs)),
        minutes: g.reduce((s, r) => s + r.minutes, 0),
      }
    })
}

/** Aggregates raw ping samples into chart buckets and computes exact per-probe loss %. */
export function bucketPings(rows: RawPingSample[], step: number): {
  ping: { task_id: number; ts: number; latency: number | null; band?: [number, number]; loss?: number }[]
  probes: Record<string, string>
  loss: Record<string, number>
} {
  const probes: Record<string, string> = {}
  const totals = new Map<number, { total: number; lost: number }>()
  const groups = new Map<string, { task_id: number; ts: number; items: RawPingSample[] }>()

  for (const r of rows) {
    probes[String(r.task_id)] = r.name
    const t = totals.get(r.task_id) ?? { total: 0, lost: 0 }
    t.total++
    if (!r.ok || r.latency === null) t.lost++
    totals.set(r.task_id, t)

    const bTs = Math.floor(r.ts / step) * step
    const k = `${r.task_id}:${bTs}`
    let g = groups.get(k)
    if (!g) groups.set(k, (g = { task_id: r.task_id, ts: bTs, items: [] }))
    g.items.push(r)
  }

  const loss: Record<string, number> = {}
  for (const [id, t] of totals) {
    if (t.lost > 0 && t.total > 0) loss[String(id)] = Math.round((t.lost / t.total) * 10_000) / 100
  }

  const ping = [...groups.values()]
    .sort((a, b) => a.ts - b.ts || a.task_id - b.task_id)
    .map((g) => {
      const answered = g.items.flatMap((x) => (x.ok && x.latency !== null ? [x.latency] : []))
      const lostCount = g.items.length - answered.length
      const bucketLoss = lostCount > 0 ? Math.round((lostCount / g.items.length) * 10_000) / 100 : undefined
      if (!answered.length) {
        return { task_id: g.task_id, ts: g.ts, latency: null, ...(bucketLoss ? { loss: bucketLoss } : {}) }
      }
      const lo = Math.min(...answered)
      const hi = Math.max(...answered)
      return {
        task_id: g.task_id,
        ts: g.ts,
        latency: Math.round(median(answered) * 100) / 100,
        ...(hi > lo ? { band: [Math.round(lo * 100) / 100, Math.round(hi * 100) / 100] as [number, number] } : {}),
        ...(bucketLoss ? { loss: bucketLoss } : {}),
      }
    })

  return { ping, probes, loss }
}

export type NodePatch = Partial<
  Pick<
    NodeRecord,
    | "name"
    | "sort"
    | "public"
    | "country"
    | "group"
    | "public_remark"
    | "remark"
    | "price"
    | "currency"
    | "billing_cycle"
    | "expires_at"
    | "traffic_base"
    | "traffic_limit"
    | "traffic_mode"
    | "traffic_reset_day"
    | "vpc_binding"
    | "provider"
    | "provider_veid"
    | "provider_api_key"
  >
> & {
  clear_provider_api_key?: boolean
}

export function sanitizeNodePatch(input: Record<string, unknown>): NodePatch {
  const out: NodePatch = {}
  if (typeof input.name === "string" && input.name.trim()) out.name = input.name.trim().slice(0, 80)
  if (typeof input.sort === "number" && Number.isFinite(input.sort)) out.sort = Math.floor(input.sort)
  if (typeof input.public === "boolean") out.public = input.public
  if (typeof input.country === "string") out.country = input.country.trim().toUpperCase().slice(0, 2)
  if (typeof input.group === "string") out.group = input.group.trim().slice(0, 40)
  if (typeof input.public_remark === "string") out.public_remark = input.public_remark.trim().slice(0, 200)
  if (typeof input.remark === "string") out.remark = input.remark.trim().slice(0, 500)
  if (typeof input.price === "number" && Number.isFinite(input.price) && input.price >= 0) out.price = input.price
  if (typeof input.currency === "string" && /^[A-Za-z]{3}$/.test(input.currency.trim())) {
    out.currency = input.currency.trim().toUpperCase()
  }
  if (typeof input.billing_cycle === "string" && /^(once|monthly|quarterly|semiannual|yearly|biennial|triennial|\d+m)$/.test(input.billing_cycle)) {
    out.billing_cycle = input.billing_cycle
  }
  if (input.expires_at === null || input.expires_at === "") out.expires_at = null
  else if (typeof input.expires_at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.expires_at)) out.expires_at = input.expires_at
  if (input.traffic_base === 1000 || input.traffic_base === 1024) out.traffic_base = input.traffic_base
  if (typeof input.traffic_limit === "number" && Number.isFinite(input.traffic_limit) && input.traffic_limit >= 0) {
    out.traffic_limit = Math.floor(input.traffic_limit)
  }
  if (typeof input.traffic_mode === "string" && ["sum", "up", "down", "max"].includes(input.traffic_mode)) {
    out.traffic_mode = input.traffic_mode
  }
  if (typeof input.traffic_reset_day === "number" && Number.isInteger(input.traffic_reset_day) && input.traffic_reset_day >= 1 && input.traffic_reset_day <= 31) {
    out.traffic_reset_day = input.traffic_reset_day
  }
  if (typeof input.vpc_binding === "string") {
    const clean = input.vpc_binding.trim()
    if (clean === "" || /^NODE_[A-Z0-9_]{1,40}$/.test(clean)) out.vpc_binding = clean
  }
  if (input.provider === "" || input.provider === "kiwivm") {
    out.provider = input.provider
  }
  if (typeof input.provider_veid === "string") {
    const clean = input.provider_veid.trim()
    if (clean === "" || /^[A-Za-z0-9_-]{1,32}$/.test(clean)) out.provider_veid = clean
  }
  if (typeof input.provider_api_key === "string") {
    const clean = input.provider_api_key.trim()
    if (clean.length > 0 && clean.length <= 128) out.provider_api_key = clean
  }
  if (input.clear_provider_api_key === true) {
    out.clear_provider_api_key = true
  }
  return out
}

export type SettingsPatch = {
  site_name?: string
  history_days?: number
  theme_config?: Partial<ThemeConfig>
  probe_config?: ProbeConfig
}

export function sanitizeProbeConfig(input: unknown): ProbeConfig | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined
  const raw = input as Record<string, unknown>
  const reportInterval =
    typeof raw.report_interval_seconds === "number" && Number.isFinite(raw.report_interval_seconds)
      ? Math.min(300, Math.max(1, Math.floor(raw.report_interval_seconds)))
      : 15
  const interval =
    typeof raw.interval_seconds === "number" && Number.isFinite(raw.interval_seconds)
      ? Math.min(300, Math.max(5, Math.floor(raw.interval_seconds)))
      : 60
  const timeout =
    typeof raw.timeout_ms === "number" && Number.isFinite(raw.timeout_ms)
      ? Math.min(10_000, Math.max(200, Math.floor(raw.timeout_ms)))
      : 2500
  if (!Array.isArray(raw.regions)) return undefined
  const regions: ProbeRegionConfig[] = []
  for (const item of raw.regions.slice(0, MAX_PROBE_REGIONS)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue
    const r = item as Record<string, unknown>
    const cleanSlot = (v: unknown) => {
      if (typeof v !== "string") return ""
      const t = v.trim()
      return isValidHostPort(t) ? t : ""
    }
    regions.push({
      region: typeof r.region === "string" ? r.region.trim().slice(0, 16) : "",
      ct_tcp: cleanSlot(r.ct_tcp),
      cu_tcp: cleanSlot(r.cu_tcp),
      cm_tcp: cleanSlot(r.cm_tcp),
    })
  }
  return {
    report_interval_seconds: reportInterval,
    interval_seconds: interval,
    timeout_ms: timeout,
    regions,
    probes: compileProbeTargets(regions),
  }
}

export function sanitizeSettingsPatch(input: Record<string, unknown>): SettingsPatch {
  const out: SettingsPatch = {}
  if (typeof input.site_name === "string" && input.site_name.trim()) {
    out.site_name = input.site_name.trim().slice(0, 60)
  }
  if (typeof input.history_days === "number" && Number.isInteger(input.history_days)) {
    out.history_days = Math.min(30, Math.max(1, input.history_days))
  }
  const probeCfg = sanitizeProbeConfig(input.probe_config)
  if (probeCfg) out.probe_config = probeCfg
  const rawTheme = input.theme_config
  if (rawTheme && typeof rawTheme === "object" && !Array.isArray(rawTheme)) {
    const t = rawTheme as Record<string, unknown>
    const theme: Partial<ThemeConfig> = {}
    if (typeof t.notice === "string") theme.notice = t.notice.slice(0, 500)
    if (typeof t.footer === "string") theme.footer = t.footer.slice(0, 200)
    if (typeof t.show_summary === "boolean") theme.show_summary = t.show_summary
    if (typeof t.show_globe === "boolean") theme.show_globe = t.show_globe
    if (typeof t.show_toolbar === "boolean") theme.show_toolbar = t.show_toolbar
    if (typeof t.show_price === "boolean") theme.show_price = t.show_price
    if (typeof t.show_cost === "boolean") theme.show_cost = t.show_cost
    if (
      t.primary_currency === "CNY" ||
      t.primary_currency === "USD" ||
      t.primary_currency === "TWD" ||
      t.primary_currency === "GBP" ||
      t.primary_currency === "EUR" ||
      t.primary_currency === "JPY" ||
      t.primary_currency === "KRW"
    ) {
      theme.primary_currency = t.primary_currency
    }
    if (
      t.secondary_currency === "CNY" ||
      t.secondary_currency === "USD" ||
      t.secondary_currency === "TWD" ||
      t.secondary_currency === "GBP" ||
      t.secondary_currency === "EUR" ||
      t.secondary_currency === "JPY" ||
      t.secondary_currency === "KRW"
    ) {
      theme.secondary_currency = t.secondary_currency
    }
    if (typeof t.live_rates === "boolean") theme.live_rates = t.live_rates
    if (typeof t.show_ping === "boolean") theme.show_ping = t.show_ping
    if (t.ping_hours === "1" || t.ping_hours === "6" || t.ping_hours === "24") theme.ping_hours = t.ping_hours
    if (typeof t.pond === "boolean") theme.pond = t.pond
    if (t.scene === "wraith" || t.scene === "pond" || t.scene === "bamboo" || t.scene === "plum" || t.scene === "pine") {
      theme.scene = t.scene
    }
    if (typeof t.pond_feed === "boolean") theme.pond_feed = t.pond_feed
    if (t.pond_fish === "auto" || t.pond_fish === "few" || t.pond_fish === "many") theme.pond_fish = t.pond_fish
    if (t.bamboo_density === "sparse" || t.bamboo_density === "medium" || t.bamboo_density === "lush") {
      theme.bamboo_density = t.bamboo_density
    }
    if (Object.keys(theme).length > 0) out.theme_config = theme
  }
  return out
}
