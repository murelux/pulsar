/// <reference types="node" />
import assert from "node:assert/strict"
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

console.log("worker read-only config 校验通过")
