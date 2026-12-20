/// <reference types="node" />
import assert from "node:assert/strict"
import {
  bucketMetrics,
  bucketPings,
  compileProbeTargets,
  computeDaysUntil,
  computeMonthUsed,
  constantTimeEqual,
  discoverVpcBindings,
  formatMonthStart,
  hasLegacyProviderCreds,
  isSameOriginRequest,
  isValidHostPort,
  probesVersion,
  readJsonBody,
  resolveOfflineAfterSeconds,
  sanitizeNodePatch,
  sanitizeProbeConfig,
  sanitizeSettingsPatch,
  serializeNode,
  sha256Hex,
  stripLegacyProviderCreds,
  type NodeRecord,
} from "./model.ts"

const sampleNode: NodeRecord = {
  id: 1,
  slug: "node-1",
  name: "Paris-1",
  sort: 1,
  public: true,
  country: "FR",
  group: "EU",
  public_remark: "Public note",
  remark: "Private SSH info",
  price: 5,
  currency: "USD",
  billing_cycle: "monthly",
  expires_at: "2026-12-30",
  traffic_base: 1024,
  traffic_limit: 1000,
  traffic_mode: "max",
  traffic_reset_day: 1,
  token_hash: "deadbeef",
  vpc_binding: "NODE_1",
  os: "Debian 12",
  kernel: "6.1.0",
  arch: "amd64",
  virt: "none",
  cpu_name: "Xeon",
  cpu_cores: 2,
  mem_total: 2048,
  swap_total: 0,
  disk_total: 20480,
  agent_version: "1.0.0",
  hostname: "secret-host.internal",
  last_seen: 1_760_000_000,
  counters: null,
  metrics: {
    uptime: 100,
    cpu: 10,
    load: [0.1, 0.2, 0.3],
    mem_total: 2048,
    mem_used: 512,
    swap_total: 0,
    swap_used: 0,
    disk_total: 20480,
    disk_used: 4096,
    net_rx: 50,
    net_tx: 25,
    total_rx: 500,
    total_tx: 200,
    month_rx: 300,
    month_tx: 120,
    day_rx: 30,
    day_tx: 12,
    tcp: 5,
    udp: 2,
    procs: 40,
  },
}

// Public projection hides hostname, remark, token_hash, and vpc_binding
const pub = serializeNode(sampleNode, false, 1_760_000_050)
assert.equal(pub.online, true)
assert.equal(pub.month_used, 300) // max(300, 120)
assert.equal("hostname" in pub, false)
assert.equal("remark" in pub, false)
assert.equal("token_hash" in pub, false)
assert.equal("vpc_binding" in pub, false)

// Admin projection exposes metadata without leaking token_hash
const adm = serializeNode(sampleNode, true, 1_760_000_050) as Record<string, unknown>
assert.equal(adm.hostname, "secret-host.internal")
assert.equal(adm.remark, "Private SSH info")
assert.equal(adm.has_token, true)
assert.equal("token_hash" in adm, false)

// Agent-reported billing traffic overrides public month_used & traffic_limit without exposing internal fields
const kiwiNode: NodeRecord = {
  ...sampleNode,
  provider_traffic: {
    used: 45_000_000_000,
    limit: 500_000_000_000,
    multiplier: 2,
    next_reset: Date.parse("2027-01-15T00:00:00Z") / 1000,
    synced_at: 1_760_000_000,
  },
}
const kiwiPub = serializeNode(kiwiNode, false, 1_760_000_050) as Record<string, unknown>
assert.equal(kiwiPub.month_used, 45_000_000_000)
assert.equal(kiwiPub.traffic_limit, 500_000_000_000)
assert.equal(kiwiPub.traffic_reset_day, 15)
assert.equal("provider" in kiwiPub, false)
assert.equal("provider_veid" in kiwiPub, false)
assert.equal("provider_api_key" in kiwiPub, false)
assert.equal("provider_traffic" in kiwiPub, false)

const kiwiAdm = serializeNode(kiwiNode, true, 1_760_000_050) as Record<string, unknown>
assert.equal("provider" in kiwiAdm, false)
assert.equal("provider_veid" in kiwiAdm, false)
assert.equal("provider_api_key" in kiwiAdm, false)
assert.equal("has_provider_api_key" in kiwiAdm, false)
assert.deepEqual(kiwiAdm.provider_traffic, kiwiNode.provider_traffic)
// Admin projection retains manual fallback quota/reset day instead of rounded API figures
assert.equal(kiwiAdm.traffic_limit, 1000)
assert.equal(kiwiAdm.traffic_reset_day, 1)

// Legacy persisted KiwiVM credentials are stripped cleanly on load
const legacyRaw = {
  ...kiwiNode,
  provider: "kiwivm",
  provider_veid: "123456",
  provider_api_key: "super_secret_kiwi_key",
  provider_traffic: { ...kiwiNode.provider_traffic!, last_attempt_at: 1_760_000_010 },
} as NodeRecord & Record<string, unknown>
const scrubbed = stripLegacyProviderCreds(legacyRaw) as Record<string, unknown>
assert.equal(hasLegacyProviderCreds(legacyRaw), true)
assert.equal(hasLegacyProviderCreds(scrubbed), false)
assert.equal("provider" in scrubbed, false)
assert.equal("provider_veid" in scrubbed, false)
assert.equal("provider_api_key" in scrubbed, false)
assert.equal("last_attempt_at" in (scrubbed.provider_traffic as Record<string, unknown>), false)

// month_start clamps invalid calendar dates such as day 31 in February
assert.equal(formatMonthStart("2026-02", 31), "2026-02-28")
assert.equal(formatMonthStart("2024-02", 31), "2024-02-29")
assert.equal(formatMonthStart("2026-04", 31), "2026-04-30")
assert.equal(formatMonthStart("2026-12", 15), "2026-12-15")
assert.equal(formatMonthStart("", 15), "")

// Server-side provider credential fields are ignored; explicit clear_provider_traffic is accepted
const clearPatch = sanitizeNodePatch({
  provider: "kiwivm",
  provider_veid: "123456",
  provider_api_key: "secret",
  clear_provider_traffic: true,
})
assert.deepEqual(clearPatch, { clear_provider_traffic: true })

// Settings sanitizer drops deprecated currency fields and unknown keys
const sPatch = sanitizeSettingsPatch({
  site_name: "  Demo  ",
  history_days: 99,
  offline_after_seconds: 100_000,
  theme_config: { scene: "bamboo", pond_fish: "many", primary_currency: "USD", secondary_currency: "CNY", bad_key: 1 },
})
assert.deepEqual(sPatch, {
  site_name: "Demo",
  history_days: 30,
  offline_after_seconds: 86_400,
  theme_config: { scene: "bamboo", pond_fish: "many" },
})

// Offline threshold must stay strictly greater than report interval; otherwise auto-adjust to report + 3600s
assert.deepEqual(resolveOfflineAfterSeconds(180, 300), { value: 3900, adjusted: true })
assert.deepEqual(resolveOfflineAfterSeconds(300, 300), { value: 3900, adjusted: true })
assert.deepEqual(resolveOfflineAfterSeconds(301, 300), { value: 301, adjusted: false })
assert.deepEqual(resolveOfflineAfterSeconds(180, 15), { value: 180, adjusted: false })
assert.deepEqual(resolveOfflineAfterSeconds(5, 15), { value: 3615, adjusted: true })

// Same-origin CSRF & WebSocket guard checks Sec-Fetch-Site, Origin, and Referer
const targetUrl = new URL("https://status.example.com/api/admin/reset")
assert.equal(isSameOriginRequest(new Request(targetUrl, { method: "POST", headers: { "sec-fetch-site": "same-origin", origin: "https://status.example.com" } }), targetUrl), true)
assert.equal(isSameOriginRequest(new Request(targetUrl, { method: "POST", headers: { "sec-fetch-site": "cross-site" } }), targetUrl), false)
assert.equal(isSameOriginRequest(new Request(targetUrl, { method: "POST", headers: { "sec-fetch-site": "same-site", origin: "https://other.example.com" } }), targetUrl), false)
assert.equal(isSameOriginRequest(new Request(targetUrl, { method: "POST", headers: { origin: "https://evil.example" } }), targetUrl), false)
assert.equal(isSameOriginRequest(new Request(targetUrl, { method: "POST", headers: { referer: "https://evil.example/page" } }), targetUrl), false)
assert.equal(isSameOriginRequest(new Request(targetUrl, { method: "POST", headers: { referer: "https://status.example.com/admin" } }), targetUrl), true)
assert.equal(isSameOriginRequest(new Request(targetUrl, { method: "POST" }), targetUrl), true)

// Streaming JSON body reader enforces UTF-8 byte limits even without Content-Length
const okBody = await readJsonBody(new Request(targetUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ok: true }) }), 64)
assert.deepEqual(okBody, { ok: true })
const overBytes = await readJsonBody(new Request(targetUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ s: "中".repeat(30) }) }), 64)
assert.equal(overBytes, null)

// Unified multi-region probe config compilation, validation & version hash
assert.equal(isValidHostPort("bj-ct-v4.ip.zstaticcdn.com:80"), true)
assert.equal(isValidHostPort("[::1]:53"), true)
assert.equal(isValidHostPort("bad-host-no-port"), false)
assert.equal(isValidHostPort("example.com:99999"), false)
const compiled = compileProbeTargets([
  {
    region: "北京",
    ct_tcp: "bj-ct.example.com:80",
    cu_tcp: "invalid",
    cm_tcp: "bj-cm.example.com:80",
  },
  {
    region: "深圳",
    ct_tcp: "sz-ct.example.com:443",
    cu_tcp: "",
    cm_tcp: "",
  },
])
assert.deepEqual(compiled, [
  { id: 1, name: "北京 电信 TCP", type: "tcp", target: "bj-ct.example.com:80" },
  { id: 2, name: "北京 移动 TCP", type: "tcp", target: "bj-cm.example.com:80" },
  { id: 3, name: "深圳 电信 TCP", type: "tcp", target: "sz-ct.example.com:443" },
])
const sanitizedProbes = sanitizeProbeConfig({
  report_interval_seconds: 0, // clamped to 1
  interval_seconds: 1, // clamped to 5
  timeout_ms: 50_000, // clamped to 10000
  regions: [
    {
      region: "上海",
      ct_tcp: "sh-ct.example.com:80",
      cu_tcp: "bad",
      cm_tcp: "",
    },
  ],
})
assert.ok(sanitizedProbes)
assert.equal(sanitizedProbes.report_interval_seconds, 1)
assert.equal(sanitizedProbes.interval_seconds, 5)
assert.equal(sanitizedProbes.timeout_ms, 10_000)
const defaultProbes = sanitizeProbeConfig({ regions: [] })
assert.ok(defaultProbes)
assert.equal(defaultProbes.report_interval_seconds, 15)
assert.equal(defaultProbes.interval_seconds, 60)
assert.equal(sanitizedProbes.probes.length, 1)
assert.equal(sanitizedProbes.probes[0].name, "上海 电信 TCP")
assert.equal(probesVersion(sanitizedProbes).length, 8)
const h1 = await sha256Hex("token-abc")
const h2 = await sha256Hex("token-abc")
const h3 = await sha256Hex("token-xyz")
assert.equal(constantTimeEqual(h1, h2), true)
assert.equal(constantTimeEqual(h1, h3), false)

// Dynamic VPC binding discovery
const discovered = discoverVpcBindings({
  ASSETS: { fetch: async () => new Response() },
  NODE_2: { fetch: async () => new Response() },
  NODE_1: { fetch: async () => new Response() },
  NODE_NOT_BINDING: "plain-string",
  OTHER: { fetch: async () => new Response() },
})
assert.deepEqual(discovered, ["NODE_1", "NODE_2"])

// Offline threshold check (default 180s and custom 3900s)
const off = serializeNode(sampleNode, false, 1_760_000_200)
assert.equal(off.online, false)
assert.equal(off.last_seen_ago, 200)
const stillOnline = serializeNode(sampleNode, false, 1_760_000_200, 3900)
assert.equal(stillOnline.online, true)
const customOff = serializeNode(sampleNode, false, 1_760_003_901, 3900)
assert.equal(customOff.online, false)

assert.equal(computeMonthUsed("up", 10, 20), 20)
assert.equal(computeMonthUsed("down", 10, 20), 10)
assert.equal(computeMonthUsed("sum", 10, 20), 30)
assert.equal(computeDaysUntil("2026-12-20", Date.parse("2026-12-19T12:00:00Z")), 1)
assert.equal(computeDaysUntil("bad-date"), null)

const patch = sanitizeNodePatch({
  name: "  Tokyo  ",
  country: "jp",
  price: -5, // invalid, ignored
  currency: "jpy",
  public: false,
  traffic_mode: "invalid",
})
assert.deepEqual(patch, { name: "Tokyo", country: "JP", currency: "JPY", public: false })

const metrics = bucketMetrics(
  [
    { ts: 60, cpu: 10, cpu_max: 20, mem_used: 100, swap_used: 0, disk_used: 500, net_rx: 10, net_rx_max: 20, net_tx: 5, net_tx_max: 10, tcp: 2, udp: 1, procs: 10, minutes: 1 },
    { ts: 90, cpu: 30, cpu_max: 40, mem_used: 200, swap_used: 0, disk_used: 600, net_rx: 30, net_rx_max: 50, net_tx: 15, net_tx_max: 20, tcp: 4, udp: 3, procs: 20, minutes: 1 },
  ],
  60,
)
assert.equal(metrics.length, 1)
assert.equal(metrics[0].cpu, 20)
assert.equal(metrics[0].cpu_max, 40)
assert.equal(metrics[0].net_rx_max, 50)
assert.equal(metrics[0].minutes, 2)

const pings = bucketPings(
  [
    { task_id: 1, name: "电信 TCP", ts: 60, latency: 40, ok: true },
    { task_id: 1, name: "电信 TCP", ts: 90, latency: 60, ok: true },
    { task_id: 1, name: "电信 TCP", ts: 100, latency: null, ok: false },
    { task_id: 4, name: "电信 UDP", ts: 60, latency: 20, ok: true },
  ],
  60,
)
assert.equal(pings.probes["1"], "电信 TCP")
assert.equal(pings.probes["4"], "电信 UDP")
assert.equal(pings.loss["1"], 33.33)
assert.equal(pings.ping.find((p) => p.task_id === 1)?.latency, 50)
assert.deepEqual(pings.ping.find((p) => p.task_id === 1)?.band, [40, 60])

console.log("hub model 校验通过")
