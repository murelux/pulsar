/// <reference types="node" />
import assert from "node:assert/strict"
import { isIsoDate, keepRates, mergeRates } from "./rates.ts"

assert.equal(isIsoDate("2026-12-18"), true)
assert.equal(isIsoDate("undefined"), false)
assert.equal(isIsoDate("2026-1-8"), false)
assert.equal(isIsoDate(null), false)
assert.equal(isIsoDate(undefined), false)

const merged = mergeRates([
  { date: "2026-12-17", live: true, cny: { USD: 7.0, TWD: 0.21 } },
  { date: "2026-12-18", live: true, cny: { USD: 6.9 } },
])
assert.ok(merged)
assert.equal(merged.date, "2026-12-18")
assert.equal(merged.cny.USD, 6.9)
assert.equal(merged.cny.TWD, 0.21)

const kept = keepRates(
  { date: "2026-12-18", live: true, cny: { USD: 6.8 } },
  { date: "2026-12-18", live: true, cny: { USD: 6.9, EUR: 7.5 } },
)
assert.equal(kept.cny.USD, 6.8)
assert.equal(kept.cny.EUR, 7.5)

console.log("rates 校验通过")
