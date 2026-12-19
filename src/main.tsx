import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

// The figures' typeface. One file a script, fetched by unicode-range: a page
// of digits and Latin letters loads the Latin file and nothing else.
import "@fontsource-variable/geist-mono/wght.css"

import { ErrorBoundary } from "./components/ErrorBoundary"
import App from "./App.tsx"
import "./index.css"

const root = createRoot(document.getElementById("root")!)
root.render(
  <StrictMode>
    <ErrorBoundary
      fallback={(retry) => (
        <div className="grid min-h-svh place-items-center p-6 text-center text-sm text-muted-foreground">
          <div className="space-y-3">
            <p className="text-foreground">页面渲染异常，请重试或刷新页面。</p>
            <div className="flex justify-center gap-2">
              <button
                type="button"
                onClick={retry}
                className="rounded-lg border bg-card px-3 py-1.5 text-xs text-foreground transition-colors hover:border-ring"
              >
                重试
              </button>
              <button
                type="button"
                onClick={() => location.reload()}
                className="rounded-lg border bg-card px-3 py-1.5 text-xs text-foreground transition-colors hover:border-ring"
              >
                刷新页面
              </button>
            </div>
          </div>
        </div>
      )}
    >
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
