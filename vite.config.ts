import https from "node:https"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { defineConfig, type Plugin } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

/**
 * `bun run demo`: a hub that lives in the page. scripts/dev-hub.js is the
 * stand-in the theme site previews every theme against -- thirty generated
 * nodes, among them an offline one, one that has not reported yet, expired and
 * expiring plans, several currencies and a very long name -- answering /api and
 * the WebSocket without a request leaving the browser. scripts/dev-demo.js adds
 * what it lacks for trying the theme out: settings, and a way to reach a state
 * from the address. Both run ahead of the theme's own scripts.
 *
 * Development server only; nothing of either is in a build.
 */
function demoHub(): Plugin {
  const scripts = { "/@demo-hub.js": "/scripts/dev-hub.js", "/@demo-tools.js": "/scripts/dev-demo.js" }
  return {
    name: "inkpond-demo-hub",
    apply: "serve",
    configureServer(server) {
      for (const [path, file] of Object.entries(scripts)) {
        server.middlewares.use(path, (_req, res) => {
          res.setHeader("content-type", "text/javascript; charset=utf-8")
          res.end(readFileSync(import.meta.dirname + file))
        })
      }
    },
    transformIndexHtml: () =>
      Object.keys(scripts).map((src) => ({ tag: "script", attrs: { src }, injectTo: "head-prepend" as const })),
  }
}

/**
 * The country flags, at fixed addresses: `/flags/JP.svg`, copied out of
 * country-flag-icons into the build and served from it in development. A flag
 * is fetched only when a node of that country is on the page. With hashed
 * names, the bundle had to carry every flag's address, 19 kB for 265 of them;
 * this way it carries only which codes exist (`virtual:flag-codes`), and the
 * address follows from the code.
 */
function flags(): Plugin {
  const dir = import.meta.dirname + "/node_modules/country-flag-icons/3x2"
  const files = () => readdirSync(dir).filter((f) => /^[A-Z0-9-]+\.svg$/.test(f))
  return {
    name: "inkpond-flags",
    resolveId: (id) => (id === "virtual:flag-codes" ? "\0virtual:flag-codes" : undefined),
    load(id) {
      if (id !== "\0virtual:flag-codes") return
      return `export default ${JSON.stringify(files().map((f) => f.slice(0, -4)).join(" "))}`
    },
    configureServer(server) {
      server.middlewares.use("/flags", (req, res, next) => {
        const name = req.url?.slice(1).split("?")[0] ?? ""
        if (!/^[A-Z0-9-]+\.svg$/.test(name) || !existsSync(`${dir}/${name}`)) return next()
        res.setHeader("content-type", "image/svg+xml")
        res.end(readFileSync(`${dir}/${name}`))
      })
    },
    generateBundle() {
      for (const f of files()) this.emitFile({ type: "asset", fileName: `flags/${f}`, source: readFileSync(`${dir}/${f}`) })
    },
  }
}

/**
 * The figures' Latin face, asked for by the page itself. A font is fetched only
 * once text set in it is laid out, which here is after the entry script has
 * downloaded, run and rendered: the overview's large figures then appear in the
 * fallback monospace and jump when Geist Mono lands. Preloaded, the 23 kB file
 * comes down beside the script and is there for the first render. Only the
 * Latin subset: digits, units and node names are what the page sets in it.
 */
function preloadFont(): Plugin {
  return {
    name: "inkpond-preload-font",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        const file = Object.keys(ctx.bundle ?? {}).find((f) => f.startsWith("assets/geist-mono-latin-wght-normal-") && f.endsWith(".woff2"))
        if (!file) return
        return [{
          tag: "link",
          attrs: { rel: "preload", as: "font", type: "font/woff2", href: `/${file}`, crossorigin: "" },
          injectTo: "head" as const,
        }]
      },
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), flags(), preloadFont(), mode === "demo" && demoHub()],
  // import.meta.dirname rather than new URL(...).pathname: the latter is
  // URL-encoded, so a checkout under a path containing a space or a non-ASCII
  // name resolves to %20 and the alias silently points nowhere.
  resolve: { alias: { "@": import.meta.dirname + "/src" } },
  build: {
    chunkSizeWarningLimit: 900,
    // Flags stay files. Vite would inline every one under 4 KiB -- all of them --
    // as a data URL, and because the page imports the whole set, all of them
    // would ship in the entry chunk whichever flags a hub's nodes need.
  },
  // A theme reads public data only, so any hub with its status page open can
  // serve as the source: MONITOR_HUB=https://hub.example.com bun run dev.
  // changeOrigin sends that hub its own name as Host, which the proxy or CDN in
  // front of it routes by.
  // Behind an HTTP proxy (https_proxy and the like), the requests go through it,
  // as everything else on the machine does; the agent reads those variables.
  server: {
    proxy: {
      "/api": {
        target: process.env.MONITOR_HUB || "http://127.0.0.1:9911",
        changeOrigin: true,
        ws: true,
        ...(process.env.MONITOR_HUB?.startsWith("https:") && (process.env.https_proxy || process.env.HTTPS_PROXY)
          ? { agent: new https.Agent({ proxyEnv: process.env } as https.AgentOptions) }
          : {}),
      },
    },
  },
}))
