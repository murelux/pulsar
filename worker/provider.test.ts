/// <reference types="node" />
import assert from "node:assert/strict"
import {
  fetchKiwiVmServiceInfo,
  isProviderSyncDue,
  PROVIDER_ERROR_RETRY_SEC,
  PROVIDER_SYNC_INTERVAL_SEC,
} from "./provider.ts"

// Missing credentials rejected before making a request
let called = false
const empty = await fetchKiwiVmServiceInfo("", "secret-key-1234", async () => {
  called = true
  return new Response()
})
assert.equal(empty.ok, false)
assert.equal(called, false)

// Success scales both data_counter and plan_monthly_data by monthly_data_multiplier
// and sends credentials in POST body (never in URL query string).
let seenUrl = ""
let seenMethod = ""
let seenBody = ""
const ok = await fetchKiwiVmServiceInfo(
  "123456",
  "private_api_key_xyz",
  async (input, init) => {
    seenUrl = String(input)
    seenMethod = init?.method ?? "GET"
    seenBody = String(init?.body ?? "")
    return new Response(
      JSON.stringify({
        error: 0,
        data_counter: 123_456,
        plan_monthly_data: 1_000_000,
        monthly_data_multiplier: 3,
        data_next_reset: 1_767_225_600,
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    )
  },
  5000,
  1_766_000_000,
)
assert.equal(seenUrl, "https://api.64clouds.com/v1/getServiceInfo")
assert.equal(seenMethod, "POST")
assert.equal(seenUrl.includes("private_api_key_xyz"), false)
assert.equal(seenBody, "veid=123456&api_key=private_api_key_xyz")
assert.deepEqual(ok, {
  ok: true,
  traffic: {
    used: 370_368,
    limit: 3_000_000,
    multiplier: 3,
    next_reset: 1_767_225_600,
    synced_at: 1_766_000_000,
    last_attempt_at: 1_766_000_000,
  },
})

// Missing multiplier defaults to 1
const noMult = await fetchKiwiVmServiceInfo(
  "123",
  "key_abcd",
  async () =>
    new Response(
      JSON.stringify({
        error: 0,
        data_counter: 500,
        plan_monthly_data: 2000,
        data_next_reset: 0,
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    ),
  5000,
  100,
)
assert.equal(noMult.ok, true)
if (noMult.ok) {
  assert.equal(noMult.traffic.multiplier, 1)
  assert.equal(noMult.traffic.used, 500)
  assert.equal(noMult.traffic.limit, 2000)
}

// API-level error redacts the secret key if echoed back
const apiErr = await fetchKiwiVmServiceInfo(
  "123",
  "super_secret_token_999",
  async () =>
    new Response(
      JSON.stringify({ error: 700005, message: "Authentication failure for super_secret_token_999" }),
      { status: 200, headers: { "content-type": "application/json" } },
    ),
)
assert.equal(apiErr.ok, false)
if (!apiErr.ok) {
  assert.equal(apiErr.error.includes("super_secret_token_999"), false)
  assert.equal(apiErr.error, "Authentication failure for [redacted]")
}

// HTTP error handled cleanly with CF-Ray header, redacted body preview, and no error-field leak
const httpErr = await fetchKiwiVmServiceInfo(
  "123456",
  "key_secret_abcd",
  async () =>
    new Response("Forbidden for 123456 key_secret_abcd", {
      status: 403,
      headers: { "cf-ray": "abc123-SJC", "cf-cache-status": "DYNAMIC" },
    }),
)
assert.deepEqual(httpErr, { ok: false, error: "KiwiVM HTTP 403 (CF-Ray: abc123-SJC)" })

const http503 = await fetchKiwiVmServiceInfo("123", "key_abcd", async () => new Response("fail", { status: 503 }))
assert.deepEqual(http503, { ok: false, error: "KiwiVM HTTP 503" })

// Missing counters rejected
const missingFields = await fetchKiwiVmServiceInfo(
  "123",
  "key_abcd",
  async () => new Response(JSON.stringify({ error: 0, hostname: "vps" }), { status: 200 }),
)
assert.equal(missingFields.ok, false)

// Persisted cooldown survives DO restart (memLastAttemptSec = 0)
const syncedTraffic = { used: 10, limit: 100, multiplier: 1, next_reset: 0, synced_at: 1000, last_attempt_at: 1000 }
assert.equal(isProviderSyncDue(syncedTraffic, 0, 1000 + PROVIDER_SYNC_INTERVAL_SEC - 1, false), false)
assert.equal(isProviderSyncDue(syncedTraffic, 0, 1000 + PROVIDER_SYNC_INTERVAL_SEC, false), true)
assert.equal(isProviderSyncDue(syncedTraffic, 0, 1005, true), true)

const erroredTraffic = { ...syncedTraffic, last_attempt_at: 2000, error: "timeout" }
assert.equal(isProviderSyncDue(erroredTraffic, 0, 2000 + PROVIDER_ERROR_RETRY_SEC - 1, false), false)
assert.equal(isProviderSyncDue(erroredTraffic, 0, 2000 + PROVIDER_ERROR_RETRY_SEC, false), true)

console.log("provider 校验通过")
