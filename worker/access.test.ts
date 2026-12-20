/// <reference types="node" />
import assert from "node:assert/strict"
import { fetchJwks, verifyAccessJwt } from "./access.ts"

function toBase64Url(data: Uint8Array | string): string {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data
  let bin = ""
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")
}

async function signJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateKey: CryptoKey,
): Promise<string> {
  const h = toBase64Url(JSON.stringify(header))
  const p = toBase64Url(JSON.stringify(payload))
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    privateKey,
    new TextEncoder().encode(`${h}.${p}`),
  )
  return `${h}.${p}.${toBase64Url(new Uint8Array(sig))}`
}

const pair = await crypto.subtle.generateKey(
  {
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  },
  true,
  ["sign", "verify"],
)

const keys = new Map<string, CryptoKey>([["test-kid", pair.publicKey]])
const cfg = { teamDomain: "https://team.cloudflareaccess.com", aud: "test-aud-123" }
const now = 1_750_000_000

const valid = await signJwt(
  { alg: "RS256", kid: "test-kid" },
  { iss: cfg.teamDomain, aud: [cfg.aud], exp: now + 3600, nbf: now - 10, email: "Admin@Example.com", sub: "u1" },
  pair.privateKey,
)
const verified = await verifyAccessJwt(valid, cfg, { nowSec: now, keysOverride: keys })
assert.deepEqual(verified, { email: "admin@example.com", sub: "u1", iss: cfg.teamDomain })

const expired = await signJwt(
  { alg: "RS256", kid: "test-kid" },
  { iss: cfg.teamDomain, aud: cfg.aud, exp: now - 10, email: "admin@example.com" },
  pair.privateKey,
)
assert.equal(await verifyAccessJwt(expired, cfg, { nowSec: now, keysOverride: keys }), null)

const wrongAud = await signJwt(
  { alg: "RS256", kid: "test-kid" },
  { iss: cfg.teamDomain, aud: "other-aud", exp: now + 3600, email: "admin@example.com" },
  pair.privateKey,
)
assert.equal(await verifyAccessJwt(wrongAud, cfg, { nowSec: now, keysOverride: keys }), null)

const tampered = `${valid.slice(0, -4)}AAAA`
assert.equal(await verifyAccessJwt(tampered, cfg, { nowSec: now, keysOverride: keys }), null)

const noEmail = await signJwt(
  { alg: "RS256", kid: "test-kid" },
  { iss: cfg.teamDomain, aud: cfg.aud, exp: now + 3600 },
  pair.privateKey,
)
assert.equal(await verifyAccessJwt(noEmail, cfg, { nowSec: now, keysOverride: keys }), null)

// Empty JWKS payload must throw and never be cached
let emptyCalls = 0
await assert.rejects(
  fetchJwks("https://empty-jwks.example.com", false, async () => {
    emptyCalls++
    return new Response(JSON.stringify({ keys: [] }), { status: 200, headers: { "content-type": "application/json" } })
  }),
  /no usable RSA keys/,
)
await assert.rejects(
  fetchJwks("https://empty-jwks.example.com", false, async () => {
    emptyCalls++
    return new Response(JSON.stringify({ keys: [] }), { status: 200, headers: { "content-type": "application/json" } })
  }),
  /no usable RSA keys/,
)
assert.equal(emptyCalls, 2)

console.log("access jwt 校验通过")
