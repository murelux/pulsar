/// <reference types="node" />
import assert from "node:assert/strict"
import { computeMetrics, dateKeys, parseAgentSnapshot, pullNode } from "./collector.ts"

const raw = {
  version: "1.0.0",
  ts: 1_760_000_000,
  hostname: "node-1",
  os: "Debian GNU/Linux 12",
  kernel: "6.1.0",
  arch: "amd64",
  cpu_name: "Intel Xeon",
  cpu_cores: 4,
  cpu_total: 1000,
  cpu_idle: 800,
  uptime: 3600,
  load: [0.1, 0.2, 0.3],
  mem_total: 4096,
  mem_used: 1024,
  swap_total: 0,
  swap_used: 0,
  disk_total: 40960,
  disk_used: 10240,
  net_rx: 5000,
  net_tx: 2000,
  tcp: 12,
  udp: 4,
  procs: 88,
  probes: [
    { id: 1, name: "电信 TCP", type: "tcp", ts: 1_760_000_000, latency: 42.5, ok: true },
    { id: 4, name: "电信 UDP", type: "udp-dns", ts: 1_760_000_000, latency: null, ok: false },
  ],
}

const snap1 = parseAgentSnapshot(raw)
assert.ok(snap1)
assert.equal(snap1.probes.length, 2)
assert.equal(snap1.probes[1].ok, false)
assert.equal(snap1.probes[1].latency, null)

// Optional agent-reported provider_traffic (e.g. local KiwiVM sync) is validated cleanly
const snapWithPt = parseAgentSnapshot({
  ...raw,
  provider_traffic: {
    used: 289586367516,
    limit: 1610612736000,
    multiplier: 1,
    next_reset: 1799235595,
    synced_at: 1760000000,
  },
})
assert.ok(snapWithPt?.provider_traffic)
assert.equal(snapWithPt.provider_traffic.used, 289586367516)
assert.equal(snapWithPt.provider_traffic.limit, 1610612736000)
assert.equal(snapWithPt.provider_traffic.next_reset, 1799235595)

// Invalid snapshots are rejected cleanly
assert.equal(parseAgentSnapshot(null), null)
assert.equal(parseAgentSnapshot({ ...raw, cpu_total: "bad" }), null)
assert.equal(parseAgentSnapshot({ ...raw, load: [1, 2] }), null)

// First sample initializes counters with 0 delta
const first = computeMetrics(snap1, null)
assert.equal(first.metrics.cpu, 0)
assert.equal(first.metrics.day_rx, 0)
assert.equal(first.metrics.net_rx, 0)

// Second sample 10 seconds later: 200 total ticks, 150 idle => 25% CPU; +1000 rx => 100 B/s
const snap2 = parseAgentSnapshot({
  ...raw,
  ts: 1_760_000_010,
  cpu_total: 1200,
  cpu_idle: 950,
  net_rx: 6000,
  net_tx: 2500,
})!
const second = computeMetrics(snap2, first.next)
assert.equal(second.metrics.cpu, 25)
assert.equal(second.metrics.net_rx, 100)
assert.equal(second.metrics.net_tx, 50)
assert.equal(second.metrics.day_rx, 1000)
assert.equal(second.metrics.month_tx, 500)
assert.equal(second.metrics.total_rx, 1000)

// Host reboot counter reset must never produce negative rates or drop totals
const snapReboot = parseAgentSnapshot({
  ...raw,
  ts: 1_760_000_020,
  cpu_total: 50,
  cpu_idle: 40,
  net_rx: 200,
  net_tx: 100,
})!
const afterReboot = computeMetrics(snapReboot, second.next)
assert.equal(afterReboot.metrics.net_rx, 0)
assert.equal(afterReboot.metrics.net_tx, 0)
assert.equal(afterReboot.metrics.total_rx, 1000)
assert.equal(afterReboot.metrics.total_tx, 500)

// Single-node timeout/error isolation
const missing = await pullNode(1, undefined)
assert.equal(missing.ok, false)

const bad = await pullNode(2, {
  fetch: async () => new Response("boom", { status: 502 }),
})
assert.equal(bad.ok, false)
assert.equal(bad.error, "HTTP 502")

const good = await pullNode(3, {
  fetch: async () => new Response(JSON.stringify(raw), { status: 200, headers: { "content-type": "application/json" } }),
})
assert.equal(good.ok, true)
assert.equal(good.snapshot?.hostname, "node-1")

// Field and array length caps protect against oversized report payloads
const oversized = parseAgentSnapshot({
  ...raw,
  hostname: "a".repeat(500),
  os: "b".repeat(500),
  probes: Array.from({ length: 60 }, (_, i) => ({ id: i + 1, name: `p${i}`, type: "tcp", ts: 1_760_000_000, latency: 10, ok: true })),
})
assert.ok(oversized)
assert.equal(oversized.hostname.length, 128)
assert.equal(oversized.os.length, 128)
assert.equal(oversized.probes.length, 48)

// Custom billing reset day rolls month_key on the configured day (clamped to month length)
assert.deepEqual(dateKeys(Date.parse("2026-12-14T12:00:00Z") / 1000, 15), { day: "2026-12-14", month: "2026-11" })
assert.deepEqual(dateKeys(Date.parse("2026-12-15T00:00:00Z") / 1000, 15), { day: "2026-12-15", month: "2026-12" })
assert.deepEqual(dateKeys(Date.parse("2026-02-28T12:00:00Z") / 1000, 31), { day: "2026-02-28", month: "2026-02" })

console.log("collector 校验通过")
