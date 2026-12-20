/**
 * Pulls read-only host metrics and 3-carrier TCP probe samples from each
 * server's loopback `pulsar-agent` through its Cloudflare VPC Service binding.
 */

export type AgentProbeSample = {
  id: number
  name: string
  type: string
  ts: number
  latency: number | null
  ok: boolean
}

export type AgentProviderTraffic = {
  used: number
  limit: number
  multiplier: number
  next_reset: number
  synced_at: number
  error?: string
}

export type AgentSnapshot = {
  version: string
  ts: number
  hostname: string
  os: string
  kernel: string
  arch: string
  cpu_name: string
  cpu_cores: number
  cpu_total: number
  cpu_idle: number
  uptime: number
  load: [number, number, number]
  mem_total: number
  mem_used: number
  swap_total: number
  swap_used: number
  disk_total: number
  disk_used: number
  net_rx: number
  net_tx: number
  tcp: number
  udp: number
  procs: number
  probes: AgentProbeSample[]
  provider_traffic?: AgentProviderTraffic | null
}

export type CounterState = {
  ts: number
  cpu_total: number
  cpu_idle: number
  net_rx: number
  net_tx: number
  day_key: string
  month_key: string
  day_rx: number
  day_tx: number
  month_rx: number
  month_tx: number
  total_rx: number
  total_tx: number
}

export type ComputedMetrics = {
  uptime: number
  cpu: number
  load: [number, number, number]
  mem_total: number
  mem_used: number
  swap_total: number
  swap_used: number
  disk_total: number
  disk_used: number
  net_rx: number
  net_tx: number
  total_rx: number
  total_tx: number
  month_rx: number
  month_tx: number
  day_rx: number
  day_tx: number
  tcp: number
  udp: number
  procs: number
}

const isNonNegNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

/** Validates an incoming snapshot from `pulsar-agent`. Returns null on malformed payloads. */
export function parseAgentSnapshot(raw: unknown): AgentSnapshot | null {
  if (!raw || typeof raw !== "object") return null
  const s = raw as Record<string, unknown>
  const numKeys = [
    "ts",
    "cpu_cores",
    "cpu_total",
    "cpu_idle",
    "uptime",
    "mem_total",
    "mem_used",
    "swap_total",
    "swap_used",
    "disk_total",
    "disk_used",
    "net_rx",
    "net_tx",
    "tcp",
    "udp",
    "procs",
  ]
  for (const key of numKeys) {
    if (!isNonNegNum(s[key])) return null
  }
  if (!Array.isArray(s.load) || s.load.length !== 3 || !s.load.every(isNonNegNum)) return null
  const probes: AgentProbeSample[] = []
  if (Array.isArray(s.probes)) {
    for (const item of s.probes.slice(0, 48)) {
      if (!item || typeof item !== "object") continue
      const p = item as Record<string, unknown>
      if (typeof p.id !== "number" || !Number.isInteger(p.id) || p.id <= 0) continue
      if (typeof p.name !== "string" || !p.name.trim()) continue
      if (!isNonNegNum(p.ts)) continue
      const latency = p.latency === null || p.latency === undefined ? null : isNonNegNum(p.latency) ? p.latency : null
      probes.push({
        id: p.id,
        name: p.name.trim().slice(0, 64),
        type: typeof p.type === "string" ? p.type.slice(0, 16) : "tcp",
        ts: Math.floor(p.ts),
        latency,
        ok: p.ok === true && latency !== null,
      })
    }
  }
  let providerTraffic: AgentProviderTraffic | null = null
  if (s.provider_traffic && typeof s.provider_traffic === "object" && !Array.isArray(s.provider_traffic)) {
    const pt = s.provider_traffic as Record<string, unknown>
    if (
      isNonNegNum(pt.used) &&
      isNonNegNum(pt.limit) &&
      isNonNegNum(pt.next_reset) &&
      isNonNegNum(pt.synced_at)
    ) {
      const mult = isNonNegNum(pt.multiplier) && pt.multiplier >= 1 && pt.multiplier <= 100 ? Math.floor(pt.multiplier) : 1
      const errStr = typeof pt.error === "string" && pt.error.trim() ? pt.error.trim().slice(0, 200) : undefined
      providerTraffic = {
        used: Math.floor(pt.used),
        limit: Math.floor(pt.limit),
        multiplier: mult,
        next_reset: Math.floor(pt.next_reset),
        synced_at: Math.floor(pt.synced_at),
        ...(errStr ? { error: errStr } : {}),
      }
    }
  }
  return {
    version: typeof s.version === "string" ? s.version.slice(0, 32) : "",
    ts: Math.floor(s.ts as number),
    hostname: typeof s.hostname === "string" ? s.hostname.slice(0, 128) : "",
    os: typeof s.os === "string" ? s.os.slice(0, 128) : "",
    kernel: typeof s.kernel === "string" ? s.kernel.slice(0, 128) : "",
    arch: typeof s.arch === "string" ? s.arch.slice(0, 32) : "",
    cpu_name: typeof s.cpu_name === "string" ? s.cpu_name.slice(0, 128) : "",
    cpu_cores: Math.floor(s.cpu_cores as number),
    cpu_total: s.cpu_total as number,
    cpu_idle: s.cpu_idle as number,
    uptime: s.uptime as number,
    load: [s.load[0], s.load[1], s.load[2]],
    mem_total: s.mem_total as number,
    mem_used: s.mem_used as number,
    swap_total: s.swap_total as number,
    swap_used: s.swap_used as number,
    disk_total: s.disk_total as number,
    disk_used: s.disk_used as number,
    net_rx: s.net_rx as number,
    net_tx: s.net_tx as number,
    tcp: Math.floor(s.tcp as number),
    udp: Math.floor(s.udp as number),
    procs: Math.floor(s.procs as number),
    probes,
    ...(providerTraffic ? { provider_traffic: providerTraffic } : {}),
  }
}

export function dateKeys(tsSec: number, resetDay = 1): { day: string; month: string } {
  const d = new Date(tsSec * 1000)
  const day = d.toISOString().slice(0, 10)
  const rd = Math.min(31, Math.max(1, Math.floor(resetDay || 1)))
  let y = d.getUTCFullYear()
  let m = d.getUTCMonth() // 0-indexed
  const daysInMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  const effectiveReset = Math.min(rd, daysInMonth)
  if (d.getUTCDate() < effectiveReset) {
    m -= 1
    if (m < 0) {
      m = 11
      y -= 1
    }
  }
  const month = `${y}-${String(m + 1).padStart(2, "0")}`
  return { day, month }
}

/**
 * Computes CPU %, network rates, and cumulative day/month/total traffic from
 * raw monotonic agent counters. Protects against host reboot counter resets.
 */
export function computeMetrics(
  snap: AgentSnapshot,
  prev: CounterState | null,
  resetDay = 1,
): { metrics: ComputedMetrics; next: CounterState } {
  const { day, month } = dateKeys(snap.ts, resetDay)
  let cpu = 0
  let rxRate = 0
  let txRate = 0
  let dayRx = prev && prev.day_key === day ? prev.day_rx : 0
  let dayTx = prev && prev.day_key === day ? prev.day_tx : 0
  let monthRx = prev && prev.month_key === month ? prev.month_rx : 0
  let monthTx = prev && prev.month_key === month ? prev.month_tx : 0
  let totalRx = prev ? prev.total_rx : 0
  let totalTx = prev ? prev.total_tx : 0

  if (prev && snap.ts > prev.ts) {
    const dt = snap.ts - prev.ts
    const dTotal = snap.cpu_total - prev.cpu_total
    const dIdle = snap.cpu_idle - prev.cpu_idle
    if (dTotal > 0 && dIdle >= 0 && dIdle <= dTotal) {
      cpu = clamp(((dTotal - dIdle) / dTotal) * 100, 0, 100)
    }
    // Only accumulate positive deltas so a reboot/interface reset never produces negative spikes.
    const dRx = snap.net_rx >= prev.net_rx ? snap.net_rx - prev.net_rx : 0
    const dTx = snap.net_tx >= prev.net_tx ? snap.net_tx - prev.net_tx : 0
    if (dt > 0) {
      rxRate = dRx / dt
      txRate = dTx / dt
    }
    dayRx += dRx
    dayTx += dTx
    monthRx += dRx
    monthTx += dTx
    totalRx += dRx
    totalTx += dTx
  }

  return {
    metrics: {
      uptime: Math.floor(snap.uptime),
      cpu: Math.round(cpu * 100) / 100,
      load: snap.load,
      mem_total: Math.floor(snap.mem_total),
      mem_used: Math.floor(snap.mem_used),
      swap_total: Math.floor(snap.swap_total),
      swap_used: Math.floor(snap.swap_used),
      disk_total: Math.floor(snap.disk_total),
      disk_used: Math.floor(snap.disk_used),
      net_rx: Math.round(rxRate * 100) / 100,
      net_tx: Math.round(txRate * 100) / 100,
      total_rx: Math.floor(totalRx),
      total_tx: Math.floor(totalTx),
      month_rx: Math.floor(monthRx),
      month_tx: Math.floor(monthTx),
      day_rx: Math.floor(dayRx),
      day_tx: Math.floor(dayTx),
      tcp: snap.tcp,
      udp: snap.udp,
      procs: snap.procs,
    },
    next: {
      ts: snap.ts,
      cpu_total: snap.cpu_total,
      cpu_idle: snap.cpu_idle,
      net_rx: snap.net_rx,
      net_tx: snap.net_tx,
      day_key: day,
      month_key: month,
      day_rx: Math.floor(dayRx),
      day_tx: Math.floor(dayTx),
      month_rx: Math.floor(monthRx),
      month_tx: Math.floor(monthTx),
      total_rx: Math.floor(totalRx),
      total_tx: Math.floor(totalTx),
    },
  }
}

export type FetcherLike = {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
}

export type PullResult = {
  id: number
  ok: boolean
  snapshot?: AgentSnapshot
  error?: string
}

/** Pulls one server's loopback agent through its VPC Service binding with timeout isolation. */
export async function pullNode(id: number, binding: FetcherLike | undefined, timeoutMs = 4500): Promise<PullResult> {
  if (!binding) return { id, ok: false, error: "binding missing" }
  try {
    const res = await binding.fetch("http://pulsar-agent/metrics.json", {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: "application/json" },
    })
    if (!res.ok) return { id, ok: false, error: `HTTP ${res.status}` }
    const snapshot = parseAgentSnapshot(await res.json())
    if (!snapshot) return { id, ok: false, error: "invalid snapshot" }
    return { id, ok: true, snapshot }
  } catch (err) {
    return { id, ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}
