/**
 * Zero-dependency Cloudflare Access JWT verification for Workers using Web Crypto
 * RS256 and the team's JWKS certs endpoint.
 */

export type AccessConfig = {
  teamDomain: string
  aud: string
}

export type AccessIdentity = {
  email: string
  sub: string
  iss: string
}

type JwkEntry = JsonWebKey & { kid?: string; alg?: string }
type JwksCache = { fetchedAt: number; keys: Map<string, CryptoKey> }

const JWKS_TTL_MS = 10 * 60 * 1000
const JWKS_TIMEOUT_MS = 5_000
const jwksCache = new Map<string, JwksCache>()

function normalizeDomain(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim().replace(/\/+$/, "")
  if (!trimmed) return ""
  if (trimmed.startsWith("https://")) return trimmed
  if (trimmed.startsWith("http://")) return ""
  return `https://${trimmed}`
}

export function readAccessConfig(env: { ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string }): AccessConfig | null {
  const teamDomain = normalizeDomain(env.ACCESS_TEAM_DOMAIN)
  const aud = (env.ACCESS_AUD ?? "").trim()
  if (!teamDomain || !aud) return null
  return { teamDomain, aud }
}

function base64UrlToBytes(input: string): Uint8Array | null {
  if (!input || !/^[A-Za-z0-9_-]+$/.test(input)) return null
  const padded = input + "=".repeat((4 - (input.length % 4)) % 4)
  const base64 = padded.replace(/-/g, "+").replace(/_/g, "/")
  try {
    const bin = atob(base64)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

function parseJsonSegment(segment: string): Record<string, unknown> | null {
  const bytes = base64UrlToBytes(segment)
  if (!bytes) return null
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes))
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

export async function fetchJwks(
  teamDomain: string,
  force = false,
  fetchImpl: typeof fetch = fetch,
): Promise<Map<string, CryptoKey>> {
  const now = Date.now()
  const cached = jwksCache.get(teamDomain)
  if (!force && cached && now - cached.fetchedAt < JWKS_TTL_MS) {
    return cached.keys
  }
  const resp = await fetchImpl(`${teamDomain}/cdn-cgi/access/certs`, {
    signal: AbortSignal.timeout(JWKS_TIMEOUT_MS),
    cf: { cacheTtl: 600, cacheEverything: true },
  } as RequestInit)
  if (!resp.ok) {
    throw new Error(`JWKS HTTP ${resp.status}`)
  }
  const body = (await resp.json()) as { keys?: JwkEntry[] }
  const map = new Map<string, CryptoKey>()
  for (const jwk of body.keys ?? []) {
    if (!jwk.kid || jwk.kty !== "RSA") continue
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    )
    map.set(jwk.kid, key)
  }
  if (map.size === 0) {
    throw new Error("JWKS returned no usable RSA keys")
  }
  jwksCache.set(teamDomain, { fetchedAt: now, keys: map })
  return map
}

export type VerifyAccessOptions = {
  nowSec?: number
  keysOverride?: Map<string, CryptoKey>
  fetcher?: (teamDomain: string, force: boolean) => Promise<Map<string, CryptoKey>>
}

/**
 * Verifies a Cloudflare Access JWT string against the configured issuer,
 * audience, RS256 signature, and validity window.
 */
export async function verifyAccessJwt(
  token: string | null | undefined,
  cfg: AccessConfig,
  opts: VerifyAccessOptions = {},
): Promise<AccessIdentity | null> {
  if (!token) return null
  const parts = token.trim().split(".")
  if (parts.length !== 3) return null
  const [headerB64, payloadB64, sigB64] = parts

  const header = parseJsonSegment(headerB64)
  const payload = parseJsonSegment(payloadB64)
  const sig = base64UrlToBytes(sigB64)
  if (!header || !payload || !sig) return null
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) return null

  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000)
  if (payload.iss !== cfg.teamDomain) return null
  const aud = payload.aud
  const audOk = aud === cfg.aud || (Array.isArray(aud) && aud.includes(cfg.aud))
  if (!audOk) return null
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp) || payload.exp <= nowSec) return null
  if (typeof payload.nbf === "number" && Number.isFinite(payload.nbf) && payload.nbf > nowSec + 30) return null

  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : ""
  if (!email) return null

  const getKeys = opts.fetcher ?? fetchJwks
  let key: CryptoKey | undefined
  if (opts.keysOverride) {
    key = opts.keysOverride.get(header.kid)
  } else {
    let keys = await getKeys(cfg.teamDomain, false)
    key = keys.get(header.kid)
    if (!key) {
      keys = await getKeys(cfg.teamDomain, true)
      key = keys.get(header.kid)
    }
  }
  if (!key) return null

  const signed = new TextEncoder().encode(`${headerB64}.${payloadB64}`)
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, sig, signed)
  if (!ok) return null

  return {
    email,
    sub: typeof payload.sub === "string" ? payload.sub : "",
    iss: cfg.teamDomain,
  }
}

export function extractAccessJwt(request: Request): string | null {
  const header = request.headers.get("cf-access-jwt-assertion")
  if (header && header.trim()) return header.trim()
  return null
}

/**
 * Checks whether a request bears a valid Cloudflare Access assertion header.
 * Fails closed when Access env vars are not configured.
 */
export async function authenticateAccessRequest(
  request: Request,
  env: { ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string },
): Promise<{ ok: true; identity: AccessIdentity } | { ok: false; status: number; message: string }> {
  const cfg = readAccessConfig(env)
  if (!cfg) {
    return {
      ok: false,
      status: 503,
      message: "尚未在 Cloudflare 环境变量中配置 ACCESS_TEAM_DOMAIN 与 ACCESS_AUD",
    }
  }
  const token = extractAccessJwt(request)
  if (!token) {
    return {
      ok: false,
      status: 403,
      message: "缺少 Cloudflare Access 认证凭证（请通过 Access 登录门户访问）",
    }
  }
  try {
    const identity = await verifyAccessJwt(token, cfg)
    if (!identity) {
      return { ok: false, status: 403, message: "Cloudflare Access 凭证无效或已过期" }
    }
    return { ok: true, identity }
  } catch {
    return { ok: false, status: 502, message: "无法获取 Cloudflare Access 公钥进行验签" }
  }
}
