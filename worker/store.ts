import { DurableObject } from "cloudflare:workers"
import { computeMetrics, pullNode, type AgentProbeSample, type AgentSnapshot, type FetcherLike } from "./collector.ts"
import { fetchKiwiVmServiceInfo, isProviderSyncDue } from "./provider.ts"
import {
  bucketMetrics,
  bucketPings,
  constantTimeEqual,
  DEFAULT_PROBE_CONFIG,
  DEFAULT_THEME_CONFIG,
  discoverVpcBindings,
  generateNodeToken,
  HOUR_RETENTION_SECONDS,
  MINUTE_RETENTION_SECONDS,
  probesVersion,
  sanitizeNodePatch,
  sanitizeProbeConfig,
  sanitizeSettingsPatch,
  serializeNode,
  sha256Hex,
  slugifyNodeName,
  type MetricRow,
  type NodePatch,
  type NodeRecord,
  type ProbeTargetConfig,
  type SettingsPatch,
  type SiteSettings,
} from "./model.ts"
import { NODES_CONFIG, SITE_CONFIG, type NodeDisplayConfig } from "./site.config.ts"

const LIVE_CACHE_MS = 900
const LIVE_ALARM_MS = 1_000
const LIVE_BACKOFF_ALARM_MS = 5_000
const HISTORY_INTERVAL_SEC = 60
const NODE_PERSIST_INTERVAL_SEC = 600
const PRUNE_INTERVAL_SEC = 6 * 3600
const WRITE_QUOTA_BACKOFF_SEC = 300
const MIN_REPORT_INTERVAL_MS = 800
const MAX_WS_CONNECTIONS = 100
const MAX_TS_PAST_SEC = 300
const MAX_TS_FUTURE_SEC = 60
const REQUIRED_TABLES = ["settings", "nodes", "metrics_minute", "ping_minute", "metrics_hour"] as const

function isQuotaWriteError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return /rows written|free tier|quota|rate limit/i.test(msg)
}

function isFetcherLike(val: unknown): val is FetcherLike {
  return !!val && typeof val === "object" && typeof (val as FetcherLike).fetch === "function"
}

function makeSeedNode(cfg: NodeDisplayConfig): NodeRecord {
  return {
    id: cfg.id,
    slug: cfg.slug,
    name: cfg.name,
    sort: cfg.sort,
    public: true,
    country: cfg.country,
    group: cfg.group,
    public_remark: cfg.public_remark,
    remark: "",
    price: cfg.price,
    currency: cfg.currency,
    billing_cycle: cfg.billing_cycle,
    expires_at: cfg.expires_at,
    traffic_base: cfg.traffic_base,
    traffic_limit: cfg.traffic_limit,
    traffic_mode: cfg.traffic_mode,
    traffic_reset_day: cfg.traffic_reset_day,
    vpc_binding: cfg.vpc_binding ?? "",
    os: "",
    kernel: "",
    arch: "",
    virt: "none",
    cpu_name: "",
    cpu_cores: 0,
    mem_total: 0,
    swap_total: 0,
    disk_total: 0,
    agent_version: "",
    hostname: "",
    last_seen: 0,
    counters: null,
    metrics: null,
  }
}

export class PulsarHub extends DurableObject<Env> {
  private lastLivePullMs = 0
  private pulling: Promise<void> | null = null
  private liveNodes = new Map<number, NodeRecord>()
  private lastHistorySec = new Map<number, number>()
  private lastNodePersistSec = new Map<number, number>()
  private lastPingWritten = new Map<string, string>()
  private lastReportMs = new Map<number, number>()
  private lastProviderSyncSec = new Map<number, number>()
  private syncingProviders = new Set<number>()
  private lastPruneSec = 0
  private writeBackoffUntilSec = 0
  private lastPullFailedAll = false
  private settingsCache: SiteSettings | null = null

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.blockConcurrencyWhile(async () => {
      const sql = this.ctx.storage.sql
      const existingTables = new Set(
        sql
          .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
          .toArray()
          .map((r) => r.name),
      )
      const needsSchema = REQUIRED_TABLES.some((t) => !existingTables.has(t))
      if (needsSchema) {
        sql.exec(`
          CREATE TABLE IF NOT EXISTS settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            data TEXT NOT NULL
          );
          CREATE TABLE IF NOT EXISTS nodes (
            id INTEGER PRIMARY KEY,
            slug TEXT NOT NULL UNIQUE,
            data TEXT NOT NULL
          );
          CREATE TABLE IF NOT EXISTS metrics_minute (
            node_id INTEGER NOT NULL,
            ts INTEGER NOT NULL,
            cpu REAL NOT NULL,
            cpu_max REAL NOT NULL,
            mem_used REAL NOT NULL,
            swap_used REAL NOT NULL,
            disk_used REAL NOT NULL,
            net_rx REAL NOT NULL,
            net_rx_max REAL NOT NULL,
            net_tx REAL NOT NULL,
            net_tx_max REAL NOT NULL,
            tcp INTEGER NOT NULL,
            udp INTEGER NOT NULL,
            procs INTEGER NOT NULL,
            samples INTEGER NOT NULL DEFAULT 1,
            PRIMARY KEY (node_id, ts)
          );
          CREATE TABLE IF NOT EXISTS ping_minute (
            node_id INTEGER NOT NULL,
            task_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            ts INTEGER NOT NULL,
            latency REAL,
            ok INTEGER NOT NULL,
            PRIMARY KEY (node_id, task_id, ts)
          );
          CREATE TABLE IF NOT EXISTS metrics_hour (
            node_id INTEGER NOT NULL,
            ts INTEGER NOT NULL,
            cpu REAL NOT NULL,
            cpu_max REAL NOT NULL,
            mem_used REAL NOT NULL,
            swap_used REAL NOT NULL,
            disk_used REAL NOT NULL,
            net_rx REAL NOT NULL,
            net_rx_max REAL NOT NULL,
            net_tx REAL NOT NULL,
            net_tx_max REAL NOT NULL,
            tcp INTEGER NOT NULL,
            udp INTEGER NOT NULL,
            procs INTEGER NOT NULL,
            minutes INTEGER NOT NULL,
            PRIMARY KEY (node_id, ts)
          );
          CREATE INDEX IF NOT EXISTS idx_metrics_minute_ts ON metrics_minute(ts);
          CREATE INDEX IF NOT EXISTS idx_ping_minute_ts ON ping_minute(ts);
          CREATE INDEX IF NOT EXISTS idx_metrics_hour_ts ON metrics_hour(ts);
        `)
      }

      const existingSettings = sql.exec<{ data: string }>("SELECT data FROM settings WHERE id = 1").toArray()[0]
      if (!existingSettings) {
        const seed: SiteSettings = {
          site_name: SITE_CONFIG.site_name,
          public_page: true,
          history_days: SITE_CONFIG.history_days,
          theme_config: { ...DEFAULT_THEME_CONFIG, ...SITE_CONFIG.theme_config },
          probe_config: DEFAULT_PROBE_CONFIG,
        }
        try {
          sql.exec("INSERT INTO settings (id, data) VALUES (1, ?)", JSON.stringify(seed))
        } catch (err) {
          if (!isQuotaWriteError(err)) throw err
        }
        this.settingsCache = seed
      } else {
        this.settingsCache = this.mergeSettings(JSON.parse(existingSettings.data) as Partial<SiteSettings>)
      }

      const existingNodes = sql.exec<{ data: string }>("SELECT data FROM nodes ORDER BY id ASC").toArray()
      if (existingNodes.length === 0 && NODES_CONFIG.length > 0) {
        for (const cfg of NODES_CONFIG) {
          const rec = makeSeedNode(cfg)
          try {
            sql.exec("INSERT INTO nodes (id, slug, data) VALUES (?, ?, ?)", rec.id, rec.slug, JSON.stringify(rec))
          } catch (err) {
            if (!isQuotaWriteError(err)) throw err
          }
          this.liveNodes.set(rec.id, rec)
        }
      } else {
        for (const row of existingNodes) {
          const rec = JSON.parse(row.data) as NodeRecord
          this.liveNodes.set(rec.id, rec)
        }
      }
    })
  }

  private mergeSettings(raw: Partial<SiteSettings>): SiteSettings {
    return {
      site_name: typeof raw.site_name === "string" && raw.site_name.trim() ? raw.site_name : SITE_CONFIG.site_name,
      public_page: true,
      history_days: typeof raw.history_days === "number" ? Math.min(30, Math.max(1, raw.history_days)) : SITE_CONFIG.history_days,
      theme_config: {
        ...DEFAULT_THEME_CONFIG,
        ...SITE_CONFIG.theme_config,
        ...(raw.theme_config && typeof raw.theme_config === "object" ? raw.theme_config : {}),
      },
      probe_config: sanitizeProbeConfig(raw.probe_config) ?? DEFAULT_PROBE_CONFIG,
    }
  }

  private envRecord(): Record<string, unknown> {
    return this.env as unknown as Record<string, unknown>
  }

  private getVpcBindings(): string[] {
    return discoverVpcBindings(this.envRecord())
  }

  private bindingForNode(node: NodeRecord): FetcherLike | undefined {
    const envRec = this.envRecord()
    if (node.vpc_binding && isFetcherLike(envRec[node.vpc_binding])) {
      return envRec[node.vpc_binding] as FetcherLike
    }
    const guess = `NODE_${node.slug.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`
    if (isFetcherLike(envRec[guess])) return envRec[guess] as FetcherLike
    return undefined
  }

  private loadNodes(): NodeRecord[] {
    return [...this.liveNodes.values()].sort((a, b) => a.sort - b.sort || a.id - b.id)
  }

  private loadSettings(): SiteSettings {
    if (this.settingsCache) return this.settingsCache
    const row = this.ctx.storage.sql.exec<{ data: string }>("SELECT data FROM settings WHERE id = 1").toArray()[0]
    const merged = row ? this.mergeSettings(JSON.parse(row.data) as Partial<SiteSettings>) : this.mergeSettings({})
    this.settingsCache = merged
    return merged
  }

  private saveSettings(next: SiteSettings) {
    this.settingsCache = next
    this.ctx.storage.sql.exec("INSERT OR REPLACE INTO settings (id, data) VALUES (1, ?)", JSON.stringify(next))
  }

  private saveNode(node: NodeRecord) {
    this.liveNodes.set(node.id, node)
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO nodes (id, slug, data) VALUES (?, ?, ?)",
      node.id,
      node.slug,
      JSON.stringify(node),
    )
  }

  private trySaveNode(node: NodeRecord, nowSec: number): boolean {
    this.liveNodes.set(node.id, node)
    if (nowSec < this.writeBackoffUntilSec) return false
    try {
      this.ctx.storage.sql.exec(
        "INSERT OR REPLACE INTO nodes (id, slug, data) VALUES (?, ?, ?)",
        node.id,
        node.slug,
        JSON.stringify(node),
      )
      return true
    } catch (err) {
      this.handleWriteError("node_save", node.id, nowSec, err)
      return false
    }
  }

  private handleWriteError(op: string, nodeId: number, nowSec: number, err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    if (isQuotaWriteError(err)) {
      this.writeBackoffUntilSec = nowSec + WRITE_QUOTA_BACKOFF_SEC
    } else if (msg.includes("SQLITE_FULL")) {
      this.prune(nowSec, true)
    }
    console.error(JSON.stringify({ message: "sqlite write failed", op, nodeId, error: msg }))
  }

  private writePings(nodeId: number, probes: AgentProbeSample[], nowSec: number) {
    if (!probes.length || nowSec < this.writeBackoffUntilSec) return
    const sql = this.ctx.storage.sql
    try {
      for (const p of probes) {
        if (/udp/i.test(p.name) || /udp/i.test(p.type)) continue
        const pTs = Math.floor(p.ts / 60) * 60
        const key = `${nodeId}:${p.id}`
        const sig = `${pTs}:${p.latency ?? "null"}:${p.ok ? 1 : 0}:${p.name}`
        if (this.lastPingWritten.get(key) === sig) continue
        sql.exec(
          `INSERT OR REPLACE INTO ping_minute (node_id, task_id, name, ts, latency, ok)
           VALUES (?, ?, ?, ?, ?, ?)`,
          nodeId,
          p.id,
          p.name,
          pTs,
          p.latency,
          p.ok ? 1 : 0,
        )
        this.lastPingWritten.set(key, sig)
      }
    } catch (err) {
      this.handleWriteError("ping", nodeId, nowSec, err)
    }
  }

  private writeHistory(
    nodeId: number,
    ts: number,
    metrics: NonNullable<NodeRecord["metrics"]>,
    probes: AgentProbeSample[],
  ) {
    if (ts < this.writeBackoffUntilSec) return
    const sql = this.ctx.storage.sql
    const minTs = Math.floor(ts / 60) * 60
    const hourTs = Math.floor(ts / 3600) * 3600
    try {
      sql.exec(
        `INSERT INTO metrics_minute (node_id, ts, cpu, cpu_max, mem_used, swap_used, disk_used, net_rx, net_rx_max, net_tx, net_tx_max, tcp, udp, procs, samples)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT(node_id, ts) DO UPDATE SET
           cpu = (cpu * samples + excluded.cpu) / (samples + 1),
           cpu_max = MAX(cpu_max, excluded.cpu_max),
           mem_used = (mem_used * samples + excluded.mem_used) / (samples + 1),
           swap_used = (swap_used * samples + excluded.swap_used) / (samples + 1),
           disk_used = (disk_used * samples + excluded.disk_used) / (samples + 1),
           net_rx = (net_rx * samples + excluded.net_rx) / (samples + 1),
           net_rx_max = MAX(net_rx_max, excluded.net_rx_max),
           net_tx = (net_tx * samples + excluded.net_tx) / (samples + 1),
           net_tx_max = MAX(net_tx_max, excluded.net_tx_max),
           tcp = (tcp * samples + excluded.tcp) / (samples + 1),
           udp = (udp * samples + excluded.udp) / (samples + 1),
           procs = (procs * samples + excluded.procs) / (samples + 1),
           samples = samples + 1`,
        nodeId,
        minTs,
        metrics.cpu,
        metrics.cpu,
        metrics.mem_used,
        metrics.swap_used,
        metrics.disk_used,
        metrics.net_rx,
        metrics.net_rx,
        metrics.net_tx,
        metrics.net_tx,
        metrics.tcp,
        metrics.udp,
        metrics.procs,
      )
      sql.exec(
        `INSERT INTO metrics_hour (node_id, ts, cpu, cpu_max, mem_used, swap_used, disk_used, net_rx, net_rx_max, net_tx, net_tx_max, tcp, udp, procs, minutes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT(node_id, ts) DO UPDATE SET
           cpu = (cpu * minutes + excluded.cpu) / (minutes + 1),
           cpu_max = MAX(cpu_max, excluded.cpu_max),
           mem_used = (mem_used * minutes + excluded.mem_used) / (minutes + 1),
           swap_used = (swap_used * minutes + excluded.swap_used) / (minutes + 1),
           disk_used = (disk_used * minutes + excluded.disk_used) / (minutes + 1),
           net_rx = (net_rx * minutes + excluded.net_rx) / (minutes + 1),
           net_rx_max = MAX(net_rx_max, excluded.net_rx_max),
           net_tx = (net_tx * minutes + excluded.net_tx) / (minutes + 1),
           net_tx_max = MAX(net_tx_max, excluded.net_tx_max),
           tcp = (tcp * minutes + excluded.tcp) / (minutes + 1),
           udp = (udp * minutes + excluded.udp) / (minutes + 1),
           procs = (procs * minutes + excluded.procs) / (minutes + 1),
           minutes = MIN(60, minutes + 1)`,
        nodeId,
        hourTs,
        metrics.cpu,
        metrics.cpu,
        metrics.mem_used,
        metrics.swap_used,
        metrics.disk_used,
        metrics.net_rx,
        metrics.net_rx,
        metrics.net_tx,
        metrics.net_tx,
        metrics.tcp,
        metrics.udp,
        metrics.procs,
      )
    } catch (err) {
      this.handleWriteError("history", nodeId, ts, err)
      return
    }
    this.writePings(nodeId, probes, ts)
  }

  private prune(nowSec: number, aggressive = false) {
    if (!aggressive && (nowSec < this.writeBackoffUntilSec || nowSec - this.lastPruneSec < PRUNE_INTERVAL_SEC)) {
      return
    }
    const sql = this.ctx.storage.sql
    const minCut = nowSec - (aggressive ? 2 * 86_400 : MINUTE_RETENTION_SECONDS)
    const hourCut = nowSec - (aggressive ? 14 * 86_400 : HOUR_RETENTION_SECONDS)
    try {
      sql.exec("DELETE FROM metrics_minute WHERE ts < ?", minCut)
      sql.exec("DELETE FROM ping_minute WHERE ts < ?", minCut)
      sql.exec("DELETE FROM metrics_hour WHERE ts < ?", hourCut)
      this.lastPruneSec = nowSec
    } catch (err) {
      this.handleWriteError("prune", 0, nowSec, err)
    }
  }

  private broadcast() {
    const sockets = this.ctx.getWebSockets()
    if (!sockets.length) return
    const nowSec = Math.floor(Date.now() / 1000)
    const payload = JSON.stringify({
      nodes: this.loadNodes().filter((n) => n.public).map((n) => serializeNode(n, false, nowSec)),
      admin: false,
    })
    for (const ws of sockets) {
      try {
        ws.send(payload)
      } catch {
        try {
          ws.close(1011, "send failed")
        } catch {
          // Ignore already closed socket.
        }
      }
    }
  }

  private applySnapshot(node: NodeRecord, snap: AgentSnapshot, persistHistory: boolean) {
    const prevMetrics = node.metrics
    const prevTs = node.counters?.ts ?? 0
    const { metrics, next } = computeMetrics(snap, node.counters, node.traffic_reset_day)
    // Preserve previous live rates if two polls land within the same second.
    if (prevMetrics && snap.ts <= prevTs) {
      metrics.cpu = prevMetrics.cpu
      metrics.net_rx = prevMetrics.net_rx
      metrics.net_tx = prevMetrics.net_tx
    }
    const metaChanged =
      (Boolean(snap.version) && snap.version !== node.agent_version) ||
      (Boolean(snap.os) && snap.os !== node.os) ||
      (Boolean(snap.kernel) && snap.kernel !== node.kernel) ||
      (Boolean(snap.hostname) && snap.hostname !== node.hostname) ||
      (Boolean(snap.cpu_cores) && snap.cpu_cores !== node.cpu_cores) ||
      (Boolean(snap.mem_total) && snap.mem_total !== node.mem_total) ||
      (Boolean(snap.disk_total) && snap.disk_total !== node.disk_total)
    node.os = snap.os || node.os
    node.kernel = snap.kernel || node.kernel
    node.arch = snap.arch || node.arch
    node.cpu_name = snap.cpu_name || node.cpu_name
    node.cpu_cores = snap.cpu_cores || node.cpu_cores
    node.mem_total = snap.mem_total || node.mem_total
    node.swap_total = snap.swap_total
    node.disk_total = snap.disk_total || node.disk_total
    node.agent_version = snap.version || node.agent_version
    node.hostname = snap.hostname || node.hostname
    node.last_seen = snap.ts
    node.counters = next
    node.metrics = metrics
    let providerUpdated = false
    if (snap.provider_traffic) {
      const pt = snap.provider_traffic
      if (pt.error) {
        node.provider_traffic = {
          used: node.provider_traffic?.used ?? pt.used,
          limit: node.provider_traffic?.limit ?? pt.limit,
          multiplier: node.provider_traffic?.multiplier ?? pt.multiplier,
          next_reset: node.provider_traffic?.next_reset ?? pt.next_reset,
          synced_at: node.provider_traffic?.synced_at ?? pt.synced_at,
          last_attempt_at: snap.ts,
          error: pt.error,
        }
      } else if (pt.synced_at > 0) {
        node.provider_traffic = {
          used: pt.used,
          limit: pt.limit,
          multiplier: pt.multiplier,
          next_reset: pt.next_reset,
          synced_at: pt.synced_at,
          last_attempt_at: snap.ts,
        }
        this.lastProviderSyncSec.set(node.id, snap.ts)
      }
      providerUpdated = true
    }
    this.liveNodes.set(node.id, node)
    const lastNodeSave = this.lastNodePersistSec.get(node.id) ?? 0
    if (metaChanged || providerUpdated || (persistHistory && (lastNodeSave === 0 || snap.ts - lastNodeSave >= NODE_PERSIST_INTERVAL_SEC))) {
      if (this.trySaveNode(node, snap.ts)) {
        this.lastNodePersistSec.set(node.id, snap.ts)
      }
    }
    if (persistHistory) {
      this.writeHistory(node.id, snap.ts, metrics, snap.probes)
      this.lastHistorySec.set(node.id, snap.ts)
    }
  }

  async handleReport(
    bearerToken: string,
    snap: AgentSnapshot,
    clientProbesVersion = "",
  ): Promise<{
    ok: boolean
    status: number
    probes_version?: string
    probes_config?: {
      report_interval_seconds: number
      interval_seconds: number
      timeout_ms: number
      probes: ProbeTargetConfig[]
    }
  }> {
    const tokenHash = await sha256Hex(bearerToken)
    let matched: NodeRecord | undefined
    for (const node of this.liveNodes.values()) {
      if (node.token_hash && constantTimeEqual(node.token_hash, tokenHash)) {
        matched = node
        break
      }
    }
    if (!matched) {
      return { ok: false, status: 401 }
    }
    const nowMs = Date.now()
    const nowSec = Math.floor(nowMs / 1000)
    if (snap.ts < nowSec - MAX_TS_PAST_SEC || snap.ts > nowSec + MAX_TS_FUTURE_SEC) {
      return { ok: false, status: 400 }
    }
    const lastMs = this.lastReportMs.get(matched.id) ?? 0
    if (nowMs - lastMs < MIN_REPORT_INTERVAL_MS) {
      return { ok: false, status: 429 }
    }
    this.lastReportMs.set(matched.id, nowMs)
    const lastHist = this.lastHistorySec.get(matched.id) ?? 0
    const shouldPersist = lastHist === 0 || nowSec - lastHist >= HISTORY_INTERVAL_SEC
    this.applySnapshot(matched, snap, shouldPersist)
    if (shouldPersist) {
      this.prune(nowSec)
      this.lastHistorySec.set(matched.id, nowSec)
    } else if (snap.probes.length > 0) {
      this.writePings(matched.id, snap.probes, nowSec)
    }
    this.broadcast()
    const cfg = this.loadSettings().probe_config ?? DEFAULT_PROBE_CONFIG
    const ver = probesVersion(cfg)
    if (clientProbesVersion !== ver) {
      return {
        ok: true,
        status: 200,
        probes_version: ver,
        probes_config: {
          report_interval_seconds: cfg.report_interval_seconds,
          interval_seconds: cfg.interval_seconds,
          timeout_ms: cfg.timeout_ms,
          probes: cfg.probes,
        },
      }
    }
    return { ok: true, status: 200, probes_version: ver }
  }

  async pollAll(persistHistory: boolean): Promise<{ ok: number; failed: number }> {
    if (this.pulling) {
      await this.pulling
      return { ok: 0, failed: 0 }
    }
    let ok = 0
    let failed = 0
    const run = (async () => {
      const pullTargets = this.loadNodes()
        .map((node) => ({ node, binding: this.bindingForNode(node) }))
        .filter((x): x is { node: NodeRecord; binding: FetcherLike } => Boolean(x.binding))
      if (!pullTargets.length) return
      const results = await Promise.all(
        pullTargets.map(({ node, binding }) => pullNode(node.id, binding)),
      )
      for (const res of results) {
        const node = this.liveNodes.get(res.id)
        if (!node) continue
        if (res.ok && res.snapshot) {
          this.applySnapshot(node, res.snapshot, persistHistory)
          ok++
        } else {
          failed++
          console.error(
            JSON.stringify({ message: "node pull failed", node: node.slug, error: res.error ?? "unknown" }),
          )
        }
      }
      this.lastLivePullMs = Date.now()
      this.lastPullFailedAll = ok === 0 && failed > 0
      if (persistHistory) this.prune(Math.floor(Date.now() / 1000))
      this.broadcast()
    })()
    this.pulling = run
    try {
      await run
    } finally {
      this.pulling = null
    }
    return { ok, failed }
  }

  private async ensureFreshLive() {
    if (this.getVpcBindings().length === 0) return
    if (Date.now() - this.lastLivePullMs >= LIVE_CACHE_MS) {
      await this.pollAll(false)
    }
  }

  async getMe(authedEmail?: string | null) {
    const settings = this.loadSettings()
    return {
      authed: Boolean(authedEmail),
      email: authedEmail ?? undefined,
      github: false,
      site_name: settings.site_name,
      public_page: true,
      history_days: settings.history_days,
    }
  }

  async getThemeConfig() {
    return this.loadSettings().theme_config
  }

  async getAdminSettings() {
    return {
      ...this.loadSettings(),
      vpc_bindings: this.getVpcBindings(),
    }
  }

  async updateSettings(patchInput: Record<string, unknown>) {
    const patch: SettingsPatch = sanitizeSettingsPatch(patchInput)
    const cur = this.loadSettings()
    const next: SiteSettings = {
      site_name: patch.site_name ?? cur.site_name,
      public_page: true,
      history_days: patch.history_days ?? cur.history_days,
      theme_config: {
        ...cur.theme_config,
        ...(patch.theme_config ?? {}),
      },
      probe_config: patch.probe_config ?? cur.probe_config ?? DEFAULT_PROBE_CONFIG,
    }
    this.saveSettings(next)
    return { ...next, vpc_bindings: this.getVpcBindings() }
  }

  async resetDefaults() {
    const seedSettings: SiteSettings = {
      site_name: SITE_CONFIG.site_name,
      public_page: true,
      history_days: SITE_CONFIG.history_days,
      theme_config: { ...DEFAULT_THEME_CONFIG, ...SITE_CONFIG.theme_config },
      probe_config: DEFAULT_PROBE_CONFIG,
    }
    this.saveSettings(seedSettings)
    for (const cfg of NODES_CONFIG) {
      const existing = this.liveNodes.get(cfg.id)
      const base = existing ?? makeSeedNode(cfg)
      const updated: NodeRecord = {
        ...base,
        name: cfg.name,
        sort: cfg.sort,
        public: true,
        country: cfg.country,
        group: cfg.group,
        public_remark: cfg.public_remark,
        price: cfg.price,
        currency: cfg.currency,
        billing_cycle: cfg.billing_cycle,
        expires_at: cfg.expires_at,
        traffic_base: cfg.traffic_base,
        traffic_limit: cfg.traffic_limit,
        traffic_mode: cfg.traffic_mode,
        traffic_reset_day: cfg.traffic_reset_day,
        vpc_binding: cfg.vpc_binding ?? base.vpc_binding ?? "",
      }
      this.saveNode(updated)
    }
    this.broadcast()
    return { ...seedSettings, vpc_bindings: this.getVpcBindings() }
  }

  async listNodes(admin = false, refresh = true) {
    if (refresh) await this.ensureFreshLive()
    const nowSec = Math.floor(Date.now() / 1000)
    const nodes = admin ? this.loadNodes() : this.loadNodes().filter((n) => n.public)
    return {
      nodes: nodes.map((n) => serializeNode(n, admin, nowSec)),
      admin,
    }
  }

  async createNode(input: Record<string, unknown>) {
    const patch = sanitizeNodePatch(input)
    const name = patch.name ?? "New Node"
    const maxId = [...this.liveNodes.keys()].reduce((m, id) => Math.max(m, id), 0)
    const id = maxId + 1
    let slug = slugifyNodeName(name, id)
    const usedSlugs = new Set([...this.liveNodes.values()].map((n) => n.slug))
    if (usedSlugs.has(slug)) slug = `${slug}-${id}`

    const token = generateNodeToken()
    const tokenHash = await sha256Hex(token)
    const node: NodeRecord = {
      id,
      slug,
      name,
      sort: patch.sort ?? id,
      public: patch.public ?? true,
      country: patch.country ?? "",
      group: patch.group ?? "",
      public_remark: patch.public_remark ?? "",
      remark: patch.remark ?? "",
      price: patch.price ?? 0,
      currency: patch.currency ?? "USD",
      billing_cycle: patch.billing_cycle ?? "monthly",
      expires_at: patch.expires_at ?? null,
      traffic_base: patch.traffic_base ?? 1024,
      traffic_limit: patch.traffic_limit ?? 0,
      traffic_mode: patch.traffic_mode ?? "sum",
      traffic_reset_day: patch.traffic_reset_day ?? 1,
      vpc_binding: patch.vpc_binding ?? "",
      token_hash: tokenHash,
      os: "",
      kernel: "",
      arch: "",
      virt: "none",
      cpu_name: "",
      cpu_cores: 0,
      mem_total: 0,
      swap_total: 0,
      disk_total: 0,
      agent_version: "",
      hostname: "",
      last_seen: 0,
      counters: null,
      metrics: null,
    }
    this.saveNode(node)
    if (node.provider === "kiwivm" && node.provider_veid && node.provider_api_key) {
      await this.syncNodeProvider(node.id, true)
    } else {
      this.broadcast()
    }
    return { node: serializeNode(this.liveNodes.get(node.id) ?? node, true), token }
  }

  async updateNode(nodeId: number, input: Record<string, unknown>) {
    const existing = this.liveNodes.get(nodeId)
    if (!existing) return null
    const rawPatch: NodePatch = sanitizeNodePatch(input)
    const { clear_provider_api_key: clearKey, ...patch } = rawPatch
    const nextProvider = patch.provider !== undefined ? patch.provider : existing.provider ?? ""
    const nextVeid = patch.provider_veid !== undefined ? patch.provider_veid : existing.provider_veid ?? ""
    const nextApiKey = clearKey
      ? ""
      : patch.provider_api_key !== undefined
        ? patch.provider_api_key
        : existing.provider_api_key ?? ""
    const credsChanged =
      nextProvider !== (existing.provider ?? "") ||
      nextVeid !== (existing.provider_veid ?? "") ||
      nextApiKey !== (existing.provider_api_key ?? "")

    const updated: NodeRecord = {
      ...existing,
      ...patch,
      provider: nextProvider,
      provider_veid: nextProvider ? nextVeid : "",
      provider_api_key: nextProvider ? nextApiKey : "",
      provider_traffic: nextProvider
        ? credsChanged
          ? null
          : existing.provider_traffic ?? null
        : null,
    }
    if (!nextProvider || credsChanged) {
      this.lastProviderSyncSec.delete(nodeId)
    }
    this.saveNode(updated)
    if (
      updated.provider === "kiwivm" &&
      updated.provider_veid &&
      updated.provider_api_key &&
      (credsChanged || !updated.provider_traffic?.synced_at)
    ) {
      await this.syncNodeProvider(nodeId, true)
    } else {
      this.broadcast()
    }
    return serializeNode(this.liveNodes.get(nodeId) ?? updated, true)
  }

  async syncNodeProvider(nodeId: number, force = false) {
    const node = this.liveNodes.get(nodeId)
    if (!node) return null
    if (node.provider !== "kiwivm") {
      return serializeNode(node, true)
    }
    if (this.syncingProviders.has(nodeId)) {
      return serializeNode(node, true)
    }
    const veid = node.provider_veid?.trim() ?? ""
    const apiKey = node.provider_api_key?.trim() ?? ""
    const nowSec = Math.floor(Date.now() / 1000)
    if (!veid || !apiKey) {
      node.provider_traffic = {
        used: node.provider_traffic?.used ?? 0,
        limit: node.provider_traffic?.limit ?? 0,
        multiplier: node.provider_traffic?.multiplier ?? 1,
        next_reset: node.provider_traffic?.next_reset ?? 0,
        synced_at: node.provider_traffic?.synced_at ?? 0,
        last_attempt_at: nowSec,
        error: "请填写 VEID 与 API Key",
      }
      this.trySaveNode(node, nowSec)
      return serializeNode(node, true)
    }
    const memLastAttempt = this.lastProviderSyncSec.get(nodeId) ?? 0
    if (!isProviderSyncDue(node.provider_traffic, memLastAttempt, nowSec, force)) {
      return serializeNode(node, true)
    }
    this.lastProviderSyncSec.set(nodeId, nowSec)
    this.syncingProviders.add(nodeId)
    let res: Awaited<ReturnType<typeof fetchKiwiVmServiceInfo>>
    try {
      res = await fetchKiwiVmServiceInfo(veid, apiKey, fetch, 8000, nowSec)
    } finally {
      this.syncingProviders.delete(nodeId)
    }
    // Re-read after await so concurrent delete/update/report/token changes are never clobbered.
    const latest = this.liveNodes.get(nodeId)
    if (!latest) return null
    if (
      latest.provider !== "kiwivm" ||
      (latest.provider_veid?.trim() ?? "") !== veid ||
      (latest.provider_api_key?.trim() ?? "") !== apiKey
    ) {
      return serializeNode(latest, true)
    }
    if (res.ok) {
      latest.provider_traffic = { ...res.traffic, last_attempt_at: nowSec }
      this.trySaveNode(latest, nowSec)
      this.broadcast()
    } else {
      latest.provider_traffic = {
        used: latest.provider_traffic?.used ?? 0,
        limit: latest.provider_traffic?.limit ?? 0,
        multiplier: latest.provider_traffic?.multiplier ?? 1,
        next_reset: latest.provider_traffic?.next_reset ?? 0,
        synced_at: latest.provider_traffic?.synced_at ?? 0,
        last_attempt_at: nowSec,
        error: res.error,
      }
      this.trySaveNode(latest, nowSec)
      console.error(JSON.stringify({ message: "provider sync failed", node: latest.slug, provider: latest.provider, error: res.error }))
    }
    return serializeNode(latest, true)
  }

  async syncAllProviders(force = false): Promise<{ synced: number; failed: number }> {
    const targets = this.loadNodes().filter(
      (n) => n.provider === "kiwivm" && Boolean(n.provider_veid) && Boolean(n.provider_api_key),
    )
    if (!targets.length) return { synced: 0, failed: 0 }
    let synced = 0
    let failed = 0
    const nowSec = Math.floor(Date.now() / 1000)
    for (const node of targets) {
      const memLastAttempt = this.lastProviderSyncSec.get(node.id) ?? 0
      if (!isProviderSyncDue(node.provider_traffic, memLastAttempt, nowSec, force)) continue
      const res = await this.syncNodeProvider(node.id, true)
      if (res && !this.liveNodes.get(node.id)?.provider_traffic?.error) synced++
      else failed++
    }
    return { synced, failed }
  }

  async regenerateNodeToken(nodeId: number) {
    const existing = this.liveNodes.get(nodeId)
    if (!existing) return null
    const token = generateNodeToken()
    existing.token_hash = await sha256Hex(token)
    this.saveNode(existing)
    return { node: serializeNode(existing, true), token }
  }

  async deleteNode(nodeId: number) {
    if (!this.liveNodes.has(nodeId)) return false
    this.liveNodes.delete(nodeId)
    this.lastHistorySec.delete(nodeId)
    this.lastNodePersistSec.delete(nodeId)
    this.lastReportMs.delete(nodeId)
    this.lastProviderSyncSec.delete(nodeId)
    for (const k of this.lastPingWritten.keys()) {
      if (k.startsWith(`${nodeId}:`)) this.lastPingWritten.delete(k)
    }
    const sql = this.ctx.storage.sql
    sql.exec("DELETE FROM nodes WHERE id = ?", nodeId)
    sql.exec("DELETE FROM metrics_minute WHERE node_id = ?", nodeId)
    sql.exec("DELETE FROM ping_minute WHERE node_id = ?", nodeId)
    sql.exec("DELETE FROM metrics_hour WHERE node_id = ?", nodeId)
    this.broadcast()
    return true
  }

  async getMetrics(nodeId: number, hours: number, points: number, series: string) {
    const node = this.liveNodes.get(nodeId)
    if (!node || !node.public) return null
    const clampedHours = Math.min(24 * 30, Math.max(1, hours || 6))
    const clampedPoints = Math.min(1440, Math.max(30, points || 300))
    const nowSec = Math.floor(Date.now() / 1000)
    const fromSec = nowSec - clampedHours * 3600
    const useHour = clampedHours > 168
    const baseStep = useHour ? 3600 : 60
    const step = Math.max(baseStep, Math.ceil((clampedHours * 3600) / clampedPoints / baseStep) * baseStep)
    const sql = this.ctx.storage.sql

    if (series === "ping") {
      const rows = sql
        .exec<{ task_id: number; name: string; ts: number; latency: number | null; ok: number }>(
          "SELECT task_id, name, ts, latency, ok FROM ping_minute WHERE node_id = ? AND ts >= ? AND lower(name) NOT LIKE '%udp%' ORDER BY ts ASC",
          nodeId,
          fromSec,
        )
        .toArray()
        .map((r) => ({ task_id: r.task_id, name: r.name, ts: r.ts, latency: r.latency, ok: r.ok === 1 }))
      const result = bucketPings(rows, Math.max(30, Math.ceil((clampedHours * 3600) / clampedPoints / 30) * 30))
      const cfgProbes = (this.loadSettings().probe_config ?? DEFAULT_PROBE_CONFIG).probes
      const probe_targets: Record<string, string> = {}
      for (const p of cfgProbes) {
        const key = String(p.id)
        if (result.probes[key] && result.probes[key] === p.name) {
          probe_targets[key] = p.target
        }
      }
      return { metrics: [], ping: result.ping, probes: result.probes, probe_targets, loss: result.loss, step }
    }

    const rawRows = useHour
      ? sql
          .exec<MetricRow>(
            "SELECT ts, cpu, cpu_max, mem_used, swap_used, disk_used, net_rx, net_rx_max, net_tx, net_tx_max, tcp, udp, procs, minutes FROM metrics_hour WHERE node_id = ? AND ts >= ? ORDER BY ts ASC",
            nodeId,
            fromSec,
          )
          .toArray()
      : sql
          .exec<Omit<MetricRow, "minutes"> & { samples: number }>(
            "SELECT ts, cpu, cpu_max, mem_used, swap_used, disk_used, net_rx, net_rx_max, net_tx, net_tx_max, tcp, udp, procs, samples FROM metrics_minute WHERE node_id = ? AND ts >= ? ORDER BY ts ASC",
            nodeId,
            fromSec,
          )
          .toArray()
          .map((r) => ({ ...r, minutes: 1 }))

    return { metrics: bucketMetrics(rawRows, step), ping: [], probes: {}, step }
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected Upgrade: websocket", { status: 426 })
    }
    if (this.ctx.getWebSockets().length >= MAX_WS_CONNECTIONS) {
      return new Response("Too many WebSocket connections", { status: 503 })
    }
    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)
    this.ctx.acceptWebSocket(server)

    await this.ensureFreshLive()
    const payload = await this.listNodes(false, false)
    server.send(JSON.stringify(payload))

    if (this.getVpcBindings().length > 0) {
      await this.ctx.storage.setAlarm(Date.now() + (this.lastPullFailedAll ? LIVE_BACKOFF_ALARM_MS : LIVE_ALARM_MS))
    }
    return new Response(null, { status: 101, webSocket: client })
  }

  async alarm(): Promise<void> {
    if (this.ctx.getWebSockets().length === 0 || this.getVpcBindings().length === 0) return
    await this.pollAll(false)
    if (this.ctx.getWebSockets().length > 0 && this.getVpcBindings().length > 0) {
      await this.ctx.storage.setAlarm(Date.now() + (this.lastPullFailedAll ? LIVE_BACKOFF_ALARM_MS : LIVE_ALARM_MS))
    }
  }

  async webSocketMessage(ws: WebSocket, _message: string | ArrayBuffer): Promise<void> {
    if (ws.readyState === WebSocket.OPEN) {
      await this.ensureFreshLive()
      ws.send(JSON.stringify(await this.listNodes(false, false)))
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string, _wasClean: boolean): Promise<void> {
    try {
      ws.close(code, reason)
    } catch {
      // Already closed.
    }
  }
}
