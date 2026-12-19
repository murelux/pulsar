/**
 * Server-side VPS provider traffic sync clients.
 *
 * Credentials stay strictly in Durable Object SQLite (never sent to VPS agents,
 * never projected to public APIs or WebSocket broadcasts, and never logged).
 */

export type ProviderType = "" | "kiwivm"

export type ProviderTraffic = {
  /** Authoritative billed usage in bytes for the current cycle (already multiplied). */
  used: number
  /** Authoritative monthly allowance in bytes (already multiplied). */
  limit: number
  /** Provider bandwidth accounting multiplier (e.g. 1, 2, 3). */
  multiplier: number
  /** Next traffic reset timestamp (Unix seconds), or 0 when unavailable. */
  next_reset: number
  /** Last successful sync timestamp (Unix seconds). */
  synced_at: number
  /** Last sync attempt timestamp (Unix seconds), persisted across DO restarts. */
  last_attempt_at?: number
  /** Last sync error message, redacted. Absent when the latest sync succeeded. */
  error?: string
}

export const PROVIDER_SYNC_INTERVAL_SEC = 600 // 10 minutes
export const PROVIDER_ERROR_RETRY_SEC = 180 // 3 minutes

/** Returns whether a provider sync is due based on persisted and in-memory timestamps. */
export function isProviderSyncDue(
  traffic: ProviderTraffic | null | undefined,
  memLastAttemptSec: number,
  nowSec: number,
  force = false,
): boolean {
  if (force) return true
  const lastAttempt = Math.max(memLastAttemptSec, traffic?.last_attempt_at ?? 0, traffic?.synced_at ?? 0)
  if (lastAttempt <= 0) return true
  const cooldown = traffic?.error ? PROVIDER_ERROR_RETRY_SEC : PROVIDER_SYNC_INTERVAL_SEC
  return nowSec - lastAttempt >= cooldown
}

const KIWIVM_BASE_URL = "https://api.64clouds.com/v1"

export type ProviderSyncResult =
  | { ok: true; traffic: ProviderTraffic }
  | { ok: false; error: string }

function redactSecret(message: string, secrets: string[]): string {
  let out = message.trim().slice(0, 400)
  for (const secret of secrets) {
    if (secret && secret.length >= 4) {
      out = out.split(secret).join("[redacted]")
    }
  }
  return out
}

function isNonNegFinite(val: unknown): val is number {
  return typeof val === "number" && Number.isFinite(val) && val >= 0
}

/**
 * Queries BandwagonHost KiwiVM `getServiceInfo` via POST form body so `veid`
 * and `api_key` stay out of the request URL. Both `data_counter` and
 * `plan_monthly_data` are scaled by `monthly_data_multiplier`.
 */
export async function fetchKiwiVmServiceInfo(
  veid: string,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 8000,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<ProviderSyncResult> {
  const cleanVeid = veid.trim()
  const cleanKey = apiKey.trim()
  if (!cleanVeid || !cleanKey) {
    return { ok: false, error: "VEID 或 API Key 为空" }
  }
  const body = new URLSearchParams({ veid: cleanVeid, api_key: cleanKey }).toString()
  try {
    const res = await fetchImpl(`${KIWIVM_BASE_URL}/getServiceInfo`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) {
      const text = await res.text().catch(() => "")
      const cfRay = res.headers.get("cf-ray")
      const isDummyProbe = cleanVeid === "123456" && cleanKey === "invalid_test"
      console.error("KiwiVM request failed", {
        status: res.status,
        cfRay,
        cfCacheStatus: res.headers.get("cf-cache-status"),
        server: res.headers.get("server"),
        contentType: res.headers.get("content-type"),
        bodyLength: text.length,
        hasCloudflareChallengeMarker: /challenge-platform|cf-chl-/i.test(text),
        isDummyProbe,
        bodyPreview: redactSecret(text, [cleanKey, cleanVeid]),
      })
      return { ok: false, error: `KiwiVM HTTP ${res.status}${cfRay ? ` (CF-Ray: ${cfRay})` : ""}` }
    }
    const raw = (await res.json()) as Record<string, unknown> | null
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { ok: false, error: "KiwiVM 返回格式无效" }
    }
    const errCode = raw.error
    if (errCode !== 0) {
      const msg = typeof raw.message === "string" && raw.message.trim()
        ? raw.message
        : `KiwiVM error ${String(errCode ?? "unknown")}`
      return { ok: false, error: redactSecret(msg, [cleanKey]) }
    }
    if (!isNonNegFinite(raw.data_counter) || !isNonNegFinite(raw.plan_monthly_data)) {
      return { ok: false, error: "KiwiVM 缺少流量计数字段" }
    }
    const multiplier =
      typeof raw.monthly_data_multiplier === "number" &&
      Number.isFinite(raw.monthly_data_multiplier) &&
      raw.monthly_data_multiplier > 0
        ? raw.monthly_data_multiplier
        : 1
    const nextReset = isNonNegFinite(raw.data_next_reset) ? Math.floor(raw.data_next_reset) : 0
    return {
      ok: true,
      traffic: {
        used: Math.floor(raw.data_counter * multiplier),
        limit: Math.floor(raw.plan_monthly_data * multiplier),
        multiplier,
        next_reset: nextReset,
        synced_at: nowSec,
        last_attempt_at: nowSec,
      },
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { ok: false, error: redactSecret(msg || "KiwiVM 请求失败", [cleanKey]) }
  }
}
