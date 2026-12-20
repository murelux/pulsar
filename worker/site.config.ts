/**
 * Initial seed configuration for Pulsar.
 * Used ONLY when the Durable Object SQLite database has no saved settings or
 * nodes yet. After first boot, edit everything online in `/admin`.
 */

import { DEFAULT_OFFLINE_AFTER_SECONDS, DEFAULT_THEME_CONFIG, type ThemeConfig } from "./model.ts"

export type NodeDisplayConfig = {
  id: number
  slug: string
  name: string
  sort: number
  country: string // ISO 3166-1 alpha-2, e.g. "US", "JP", "DE"
  group: string
  public_remark: string
  price: number
  currency: string
  billing_cycle: "once" | "monthly" | "quarterly" | "semiannual" | "yearly" | "biennial" | "triennial" | `${number}m`
  expires_at: string | null // "YYYY-MM-DD" or null
  traffic_base: 1000 | 1024
  traffic_limit: number // bytes, 0 = unlimited
  traffic_mode: "sum" | "up" | "down" | "max"
  traffic_reset_day: number
  vpc_binding?: string // Optional Workers VPC binding name, e.g. "NODE_1"
}

export const SITE_CONFIG: {
  site_name: string
  history_days: number
  offline_after_seconds: number
  theme_config: ThemeConfig
} = {
  site_name: "Pulsar",
  history_days: 30,
  offline_after_seconds: DEFAULT_OFFLINE_AFTER_SECONDS,
  theme_config: { ...DEFAULT_THEME_CONFIG },
}

export const NODES_CONFIG: readonly NodeDisplayConfig[] = []
