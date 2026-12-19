/// <reference types="node" />
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { isReadOnlyMethod } from "./model.ts"
import { NODES_CONFIG, SITE_CONFIG } from "./site.config.ts"

assert.equal(isReadOnlyMethod("GET"), true)
assert.equal(isReadOnlyMethod("HEAD"), true)
assert.equal(isReadOnlyMethod("POST"), false)
assert.equal(isReadOnlyMethod("PUT"), false)
assert.equal(isReadOnlyMethod("PATCH"), false)
assert.equal(isReadOnlyMethod("DELETE"), false)

assert.equal(Array.isArray(NODES_CONFIG), true)
assert.ok(SITE_CONFIG.site_name.length > 0)
assert.ok(SITE_CONFIG.history_days >= 1 && SITE_CONFIG.history_days <= 30)
assert.equal(SITE_CONFIG.theme_config.scene, "wraith")
assert.equal(SITE_CONFIG.theme_config.pond_feed, true)
assert.equal(SITE_CONFIG.theme_config.pond_fish, "auto")
assert.equal(SITE_CONFIG.theme_config.bamboo_density, "medium")
assert.equal(SITE_CONFIG.theme_config.inscription, "")

// install.sh templating must replace only DEFAULT_ORIGIN and never turn the unset-origin guard into a self-match
for (const rel of ["../public/install.sh", "../agent/install.sh"]) {
  const raw = readFileSync(new URL(rel, import.meta.url), "utf8")
  const origin = "https://status.example.com"
  const rendered = raw.replaceAll("__PULSAR_ORIGIN__", origin)
  assert.equal((raw.match(/__PULSAR_ORIGIN__/g) ?? []).length, 1, `${rel} should contain exactly one template marker`)
  assert.ok(rendered.includes(`DEFAULT_ORIGIN="${origin}"`), `${rel} should inject origin into DEFAULT_ORIGIN`)
  assert.equal(rendered.includes(`"$BASE_URL" = "${origin}"`), false, `${rel} guard must not compare against injected origin`)
}

console.log("worker read-only config 校验通过")
