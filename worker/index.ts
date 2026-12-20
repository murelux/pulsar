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
import { isReadOnlyMethod, isSameOriginRequest, readJsonBody } from "./model.ts"

export { PulsarHub }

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
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
} as const

const HSTS_HEADER = "max-age=31536000; includeSubDomains"

function applySecurityHeaders(headers: Headers, isHttps: boolean) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v)
  }
  if (isHttps && !headers.has("strict-transport-security")) {
    headers.set("strict-transport-security", HSTS_HEADER)
  }
  const ct = headers.get("content-type") ?? ""
  if (ct.toLowerCase().includes("text/html") && !headers.has("content-security-policy")) {
    headers.set("content-security-policy", HTML_CSP)
  }
}

type WorkerEnv = Env & {
  ACCESS_TEAM_DOMAIN?: string
  ACCESS_AUD?: string
}

function plain(status: number, message: string, isHttps: boolean): Response {
  const headers = new Headers({
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "no-store",
  })
  applySecurityHeaders(headers, isHttps)
  return new Response(message, { status, headers })
}

function json(data: unknown, isHttps: boolean, status = 200): Response {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  })
  applySecurityHeaders(headers, isHttps)
  return new Response(JSON.stringify(data), { status, headers })
}

function getHub(env: Env) {
  return env.PULSAR_HUB.getByName("default")
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url)
    const { pathname } = url
    const isHttps = url.protocol === "https:"

    // Dynamically template the request origin into install.sh so any fork works out of the box.
    if (pathname === "/install.sh") {
      const assetReq = new Request(new URL("/install.sh", url.origin).toString(), { method: "GET" })
      const res = await env.ASSETS.fetch(assetReq)
      if (!res.ok) return plain(404, "install.sh not found", isHttps)
      const script = (await res.text()).replaceAll("__PULSAR_ORIGIN__", url.origin)
      const headers = new Headers({
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
      })
      applySecurityHeaders(headers, isHttps)
      return new Response(script, { status: 200, headers })
    }

    // Protect /admin SPA routes with Cloudflare Access JWT verification.
    if (pathname === "/admin" || pathname.startsWith("/admin/")) {
      const auth = await authenticateAccessRequest(request, env)
      if (!auth.ok) return plain(auth.status, auth.message, isHttps)
      const indexReq = new Request(new URL("/", url.origin).toString(), { method: "GET" })
      const res = await env.ASSETS.fetch(indexReq)
      const headers = new Headers(res.headers)
      headers.set("cache-control", "no-store")
      applySecurityHeaders(headers, isHttps)
      return new Response(res.body, {
        status: res.status,
        statusText: res.statusText,
        headers,
      })
    }

    if (!pathname.startsWith("/api/")) {
      const res = await env.ASSETS.fetch(request)
      const headers = new Headers(res.headers)
      applySecurityHeaders(headers, isHttps)
      return new Response(res.body, {
        status: res.status,
        statusText: res.statusText,
        headers,
      })
    }

    const hub = getHub(env)

    // Push mode collector report endpoint (per-node Bearer token auth).
    if (pathname === "/api/report") {
      if (request.method.toUpperCase() !== "POST") return plain(405, "Method Not Allowed", isHttps)
      const authz = request.headers.get("authorization") ?? ""
      const m = authz.match(/^Bearer\s+([A-Za-z0-9._-]{16,256})$/i)
      if (!m) return plain(401, "Missing or invalid Bearer token", isHttps)
      const body = await readJsonBody(request)
      const snap = parseAgentSnapshot(body)
      if (!snap) return plain(400, "Invalid metrics payload", isHttps)
      const clientProbesVersion = (request.headers.get("x-probes-version") ?? "").trim().slice(0, 32)
      const res = await hub.handleReport(m[1], snap, clientProbesVersion)
      if (!res.ok) {
        if (res.status === 429) {
          const headers = new Headers({
            "content-type": "text/plain; charset=utf-8",
            "cache-control": "no-store",
            "retry-after": "1",
          })
          applySecurityHeaders(headers, isHttps)
          return new Response("Too Many Requests", { status: 429, headers })
        }
        return plain(res.status, res.status === 400 ? "Invalid snapshot timestamp" : "Unauthorized node token", isHttps)
      }
      return json(
        {
          ok: true,
          ...(res.probes_version ? { probes_version: res.probes_version } : {}),
          ...(res.probes_config ? { probes_config: res.probes_config } : {}),
        },
        isHttps,
      )
    }

    // Protected admin API routes (Cloudflare Access JWT auth + same-origin check).
    if (pathname === "/api/admin" || pathname.startsWith("/api/admin/")) {
      const auth = await authenticateAccessRequest(request, env)
      if (!auth.ok) return plain(auth.status, auth.message, isHttps)

      const method = request.method.toUpperCase()
      if (!isReadOnlyMethod(method) && !isSameOriginRequest(request, url)) {
        return plain(403, "Cross-origin request denied", isHttps)
      }

      if (pathname === "/api/admin/me" && method === "GET") {
        return json({ email: auth.identity.email, sub: auth.identity.sub }, isHttps)
      }

      if (pathname === "/api/admin/settings") {
        if (method === "GET") return json(await hub.getAdminSettings(), isHttps)
        if (method === "PATCH" || method === "PUT") {
          const body = await readJsonBody(request)
          if (!body) return plain(400, "Invalid JSON payload", isHttps)
          return json(await hub.updateSettings(body), isHttps)
        }
        return plain(405, "Method Not Allowed", isHttps)
      }

      if (pathname === "/api/admin/reset" && method === "POST") {
        return json(await hub.resetDefaults(), isHttps)
      }

      if (pathname === "/api/admin/nodes") {
        if (method === "GET") return json(await hub.listNodes(true, false), isHttps)
        if (method === "POST") {
          const body = await readJsonBody(request)
          if (!body) return plain(400, "Invalid JSON payload", isHttps)
          return json(await hub.createNode(body), isHttps, 201)
        }
        return plain(405, "Method Not Allowed", isHttps)
      }

      const tokenMatch = pathname.match(/^\/api\/admin\/nodes\/(\d+)\/token$/)
      if (tokenMatch && method === "POST") {
        const res = await hub.regenerateNodeToken(Number(tokenMatch[1]))
        if (!res) return plain(404, "节点不存在", isHttps)
        return json(res, isHttps)
      }

      const nodeMatch = pathname.match(/^\/api\/admin\/nodes\/(\d+)$/)
      if (nodeMatch) {
        const nodeId = Number(nodeMatch[1])
        if (method === "PATCH" || method === "PUT") {
          const body = await readJsonBody(request)
          if (!body) return plain(400, "Invalid JSON payload", isHttps)
          const updated = await hub.updateNode(nodeId, body)
          if (!updated) return plain(404, "节点不存在", isHttps)
          return json(updated, isHttps)
        }
        if (method === "DELETE") {
          const removed = await hub.deleteNode(nodeId)
          if (!removed) return plain(404, "节点不存在", isHttps)
          return json({ ok: true }, isHttps)
        }
        return plain(405, "Method Not Allowed", isHttps)
      }

      return plain(404, "管理接口不存在", isHttps)
    }

    // Strict read-only guard on all public API endpoints.
    if (!isReadOnlyMethod(request.method)) {
      return plain(405, "当前为公开只读接口，不支持修改操作", isHttps)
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
      return json(await hub.getMe(email), isHttps)
    }

    if (pathname === "/api/config") {
      return json(await hub.getThemeConfig(), isHttps)
    }

    if (pathname === "/api/nodes") {
      return json(await hub.listNodes(false, true), isHttps)
    }

    if (pathname === "/api/ws") {
      if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
        return plain(426, "Expected Upgrade: websocket", isHttps)
      }
      if (!isSameOriginRequest(request, url)) {
        return plain(403, "Cross-origin WebSocket denied", isHttps)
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
      if (!data) return plain(404, "节点不存在", isHttps)
      return json(data, isHttps)
    }

    return plain(404, "接口不存在", isHttps)
  },

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const hub = getHub(env)
    ctx.waitUntil(
      hub
        .pollAll(true)
        .then((res) => {
          if (res.ok > 0 || res.failed > 0) {
            console.log(JSON.stringify({ message: "scheduled pull complete", ...res }))
          }
        })
        .catch((err: unknown) => {
          console.error(
            JSON.stringify({
              message: "scheduled task failed",
              error: err instanceof Error ? err.message : String(err),
            }),
          )
        }),
    )
  },
} satisfies ExportedHandler<WorkerEnv>
