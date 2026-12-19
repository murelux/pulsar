/**
 * Cloudflare Worker entrypoint for Pulsar.
 *
 * - Public read-only status page, static assets, and dynamically templated
 *   `/install.sh` (embeds the request origin automatically).
 * - Dual-mode collection:
 *     1. Push mode (default): `POST /api/report` authenticated by per-node
 *        Bearer token (SHA-256 hash stored in Durable Object SQLite).
 *     2. Optional VPC pull mode: dynamically pulls any `NODE_*` Workers VPC
 *        Service bindings configured on the Worker environment.
 * - Protected admin console (`/admin`, `/admin/*`, `/api/admin/*`) gated by
 *   Cloudflare Access SSO + Worker-side RS256 JWKS verification.
 */

import { authenticateAccessRequest, extractAccessJwt, readAccessConfig, verifyAccessJwt } from "./access.ts"
import { parseAgentSnapshot } from "./collector.ts"
import { PulsarHub } from "./store.ts"
import { isReadOnlyMethod } from "./model.ts"

export { PulsarHub }

const MAX_BODY_BYTES = 64 * 1024

const HTML_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self' ws: wss: https://latest.currency-api.pages.dev https://cdn.jsdelivr.net https://api.frankfurter.dev",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ")

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
} as const

function applyHtmlHeaders(headers: Headers) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v)
  }
  const ct = headers.get("content-type") ?? ""
  if (ct.toLowerCase().includes("text/html") && !headers.has("content-security-policy")) {
    headers.set("content-security-policy", HTML_CSP)
  }
}

function sameOriginCheck(request: Request, url: URL): boolean {
  const origin = request.headers.get("origin")
  if (!origin) return true
  try {
    return new URL(origin).origin === url.origin
  } catch {
    return false
  }
}

type WorkerEnv = Env & {
  ACCESS_TEAM_DOMAIN?: string
  ACCESS_AUD?: string
}

function plain(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      ...SECURITY_HEADERS,
    },
  })
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...SECURITY_HEADERS,
    },
  })
}

function getHub(env: Env) {
  return env.PULSAR_HUB.getByName("default")
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  const ct = request.headers.get("content-type") ?? ""
  if (!ct.toLowerCase().includes("application/json")) return null
  const lenHeader = request.headers.get("content-length")
  if (lenHeader && Number(lenHeader) > MAX_BODY_BYTES) return null
  const raw = await request.text()
  if (raw.length > MAX_BODY_BYTES) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url)
    const { pathname } = url

    // Dynamically template the request origin into install.sh so any fork works out of the box.
    if (pathname === "/install.sh") {
      const assetReq = new Request(new URL("/install.sh", url.origin).toString(), { method: "GET" })
      const res = await env.ASSETS.fetch(assetReq)
      if (!res.ok) return plain(404, "install.sh not found")
      const script = (await res.text()).replaceAll("__PULSAR_ORIGIN__", url.origin)
      return new Response(script, {
        status: 200,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store",
          ...SECURITY_HEADERS,
        },
      })
    }

    // Protect /admin SPA routes with Cloudflare Access JWT verification.
    if (pathname === "/admin" || pathname.startsWith("/admin/")) {
      const auth = await authenticateAccessRequest(request, env)
      if (!auth.ok) return plain(auth.status, auth.message)
      const indexReq = new Request(new URL("/", url.origin).toString(), { method: "GET" })
      const res = await env.ASSETS.fetch(indexReq)
      const headers = new Headers(res.headers)
      headers.set("cache-control", "no-store")
      applyHtmlHeaders(headers)
      return new Response(res.body, {
        status: res.status,
        statusText: res.statusText,
        headers,
      })
    }

    if (!pathname.startsWith("/api/")) {
      const res = await env.ASSETS.fetch(request)
      const headers = new Headers(res.headers)
      applyHtmlHeaders(headers)
      return new Response(res.body, {
        status: res.status,
        statusText: res.statusText,
        headers,
      })
    }

    const hub = getHub(env)

    // Push mode collector report endpoint (per-node Bearer token auth).
    if (pathname === "/api/report") {
      if (request.method.toUpperCase() !== "POST") return plain(405, "Method Not Allowed")
      const authz = request.headers.get("authorization") ?? ""
      const m = authz.match(/^Bearer\s+([A-Za-z0-9._-]{16,256})$/i)
      if (!m) return plain(401, "Missing or invalid Bearer token")
      const body = await readJsonBody(request)
      const snap = parseAgentSnapshot(body)
      if (!snap) return plain(400, "Invalid metrics payload")
      const clientProbesVersion = (request.headers.get("x-probes-version") ?? "").trim().slice(0, 32)
      const res = await hub.handleReport(m[1], snap, clientProbesVersion)
      if (!res.ok) {
        if (res.status === 429) {
          return new Response("Too Many Requests", {
            status: 429,
            headers: {
              "content-type": "text/plain; charset=utf-8",
              "cache-control": "no-store",
              "retry-after": "1",
              ...SECURITY_HEADERS,
            },
          })
        }
        return plain(res.status, res.status === 400 ? "Invalid snapshot timestamp" : "Unauthorized node token")
      }
      return json({
        ok: true,
        ...(res.probes_version ? { probes_version: res.probes_version } : {}),
        ...(res.probes_config ? { probes_config: res.probes_config } : {}),
      })
    }

    // Protected admin API routes (Cloudflare Access JWT auth + same-origin check).
    if (pathname === "/api/admin" || pathname.startsWith("/api/admin/")) {
      const auth = await authenticateAccessRequest(request, env)
      if (!auth.ok) return plain(auth.status, auth.message)

      const method = request.method.toUpperCase()
      if (!isReadOnlyMethod(method) && !sameOriginCheck(request, url)) {
        return plain(403, "Cross-origin request denied")
      }

      if (pathname === "/api/admin/me" && method === "GET") {
        return json({ email: auth.identity.email, sub: auth.identity.sub })
      }

      if (pathname === "/api/admin/settings") {
        if (method === "GET") return json(await hub.getAdminSettings())
        if (method === "PATCH" || method === "PUT") {
          const body = await readJsonBody(request)
          if (!body) return plain(400, "Invalid JSON payload")
          return json(await hub.updateSettings(body))
        }
        return plain(405, "Method Not Allowed")
      }

      if (pathname === "/api/admin/reset" && method === "POST") {
        return json(await hub.resetDefaults())
      }

      if (pathname === "/api/admin/nodes") {
        if (method === "GET") return json(await hub.listNodes(true, false))
        if (method === "POST") {
          const body = await readJsonBody(request)
          if (!body) return plain(400, "Invalid JSON payload")
          return json(await hub.createNode(body), 201)
        }
        return plain(405, "Method Not Allowed")
      }

      const tokenMatch = pathname.match(/^\/api\/admin\/nodes\/(\d+)\/token$/)
      if (tokenMatch && method === "POST") {
        const res = await hub.regenerateNodeToken(Number(tokenMatch[1]))
        if (!res) return plain(404, "节点不存在")
        return json(res)
      }

      const syncMatch = pathname.match(/^\/api\/admin\/nodes\/(\d+)\/sync$/)
      if (syncMatch && method === "POST") {
        const res = await hub.syncNodeProvider(Number(syncMatch[1]), true)
        if (!res) return plain(404, "节点不存在")
        return json(res)
      }

      const nodeMatch = pathname.match(/^\/api\/admin\/nodes\/(\d+)$/)
      if (nodeMatch) {
        const nodeId = Number(nodeMatch[1])
        if (method === "PATCH" || method === "PUT") {
          const body = await readJsonBody(request)
          if (!body) return plain(400, "Invalid JSON payload")
          const updated = await hub.updateNode(nodeId, body)
          if (!updated) return plain(404, "节点不存在")
          return json(updated)
        }
        if (method === "DELETE") {
          const removed = await hub.deleteNode(nodeId)
          if (!removed) return plain(404, "节点不存在")
          return json({ ok: true })
        }
        return plain(405, "Method Not Allowed")
      }

      return plain(404, "管理接口不存在")
    }

    // Strict read-only guard on all public API endpoints.
    if (!isReadOnlyMethod(request.method)) {
      return plain(405, "当前为公开只读接口，不支持修改操作")
    }

    if (pathname === "/api/me") {
      let email: string | null = null
      const cfg = readAccessConfig(env)
      const token = extractAccessJwt(request)
      if (cfg && token) {
        try {
          const id = await verifyAccessJwt(token, cfg)
          email = id?.email ?? null
        } catch {
          email = null
        }
      }
      return json(await hub.getMe(email))
    }

    if (pathname === "/api/config" || pathname === "/api/themes/inkpond/config") {
      return json(await hub.getThemeConfig())
    }

    if (pathname === "/api/nodes") {
      return json(await hub.listNodes(false, true))
    }

    if (pathname === "/api/ws") {
      if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
        return plain(426, "Expected Upgrade: websocket")
      }
      return hub.fetch(new Request(request.url, { headers: request.headers }))
    }

    const metricsMatch = pathname.match(/^\/api\/nodes\/(\d+)\/metrics$/)
    if (metricsMatch) {
      const nodeId = Number(metricsMatch[1])
      const hours = Number(url.searchParams.get("hours") ?? "6")
      const points = Number(url.searchParams.get("points") ?? "300")
      const series = url.searchParams.get("series") ?? "metrics"
      const data = await hub.getMetrics(nodeId, hours, points, series)
      if (!data) return plain(404, "节点不存在")
      return json(data)
    }

    return plain(404, "接口不存在")
  },

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const hub = getHub(env)
    ctx.waitUntil(
      Promise.allSettled([
        hub.pollAll(true).then((res) => {
          if (res.ok > 0 || res.failed > 0) {
            console.log(JSON.stringify({ message: "scheduled pull complete", ...res }))
          }
        }),
        hub.syncAllProviders(false).then((res) => {
          if (res.synced > 0 || res.failed > 0) {
            console.log(JSON.stringify({ message: "scheduled provider sync complete", ...res }))
          }
        }),
      ]).then((results) => {
        for (const r of results) {
          if (r.status === "rejected") {
            console.error(
              JSON.stringify({
                message: "scheduled task failed",
                error: r.reason instanceof Error ? r.reason.message : String(r.reason),
              }),
            )
          }
        }
      }),
    )
  },
} satisfies ExportedHandler<WorkerEnv>
