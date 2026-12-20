import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { BackIcon, CheckIcon } from "@/components/icons"
import { LangMenu } from "@/components/HeaderMenus"
import { Card } from "@/components/ui/card"
import {
  adminCreateNode,
  adminDeleteNode,
  adminFetchMe,
  adminFetchNodes,
  adminFetchSettings,
  adminRegenToken,
  adminResetDefaults,
  adminSyncNodeProvider,
  adminUpdateNode,
  adminUpdateSettings,
  type AdminNode,
  type AdminSettings,
  type ProbeRegionConfig,
} from "@/lib/admin"
import { adminStrings } from "@/lib/admin-i18n"
import { trafficBytes } from "@/lib/format"
import { useI18n } from "@/lib/i18n"
import { cn } from "@/lib/utils"

const INPUT =
  "h-9 w-full min-w-0 rounded-lg border bg-background/70 px-3 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-focus"
const SELECT = cn(INPUT, "pulsar-select")
const LABEL = "flex min-w-0 flex-col gap-1 text-xs"
const BTN =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors outline-none hover:bg-secondary focus-visible:ring-[3px] focus-visible:ring-focus disabled:opacity-50"
const BTN_PRIMARY =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-medium whitespace-nowrap text-primary-foreground transition-opacity outline-none hover:opacity-90 focus-visible:ring-[3px] focus-visible:ring-focus disabled:opacity-50"

type NodeDraft = {
  name: string
  sort: string
  public: boolean
  country: string
  group: string
  public_remark: string
  remark: string
  price: string
  currency: string
  billing_cycle: string
  expires_at: string
  traffic_base: "1000" | "1024"
  traffic_limit_gb: string
  traffic_mode: string
  traffic_reset_day: string
  vpc_binding: string
  provider: "" | "kiwivm"
  provider_veid: string
  provider_api_key: string
  clear_provider_api_key: boolean
}

function emptyDraft(sort: number): NodeDraft {
  return {
    name: "",
    sort: String(sort),
    public: true,
    country: "",
    group: "",
    public_remark: "",
    remark: "",
    price: "0",
    currency: "USD",
    billing_cycle: "monthly",
    expires_at: "",
    traffic_base: "1024",
    traffic_limit_gb: "0",
    traffic_mode: "sum",
    traffic_reset_day: "1",
    vpc_binding: "",
    provider: "",
    provider_veid: "",
    provider_api_key: "",
    clear_provider_api_key: false,
  }
}

function nodeToDraft(n: AdminNode): NodeDraft {
  const base = n.traffic_base || 1024
  return {
    name: n.name,
    sort: String(n.sort),
    public: n.public,
    country: n.country,
    group: n.group,
    public_remark: n.public_remark,
    remark: n.remark,
    price: String(n.price ?? 0),
    currency: n.currency || "USD",
    billing_cycle: n.billing_cycle || "monthly",
    expires_at: n.expires_at ?? "",
    traffic_base: base === 1000 ? "1000" : "1024",
    traffic_limit_gb: n.traffic_limit ? String(Math.round((n.traffic_limit / base ** 3) * 100) / 100) : "0",
    traffic_mode: n.traffic_mode || "sum",
    traffic_reset_day: String(n.traffic_reset_day || 1),
    vpc_binding: n.vpc_binding || "",
    provider: n.provider || "",
    provider_veid: n.provider_veid || "",
    provider_api_key: "",
    clear_provider_api_key: false,
  }
}

function draftToPayload(d: NodeDraft) {
  const base = d.traffic_base === "1000" ? 1000 : 1024
  const limitGb = Number(d.traffic_limit_gb)
  const payload: Record<string, unknown> = {
    name: d.name.trim() || "New Node",
    sort: Number(d.sort) || 0,
    public: d.public,
    country: d.country.trim().toUpperCase().slice(0, 2),
    group: d.group.trim(),
    public_remark: d.public_remark.trim(),
    remark: d.remark.trim(),
    price: Math.max(0, Number(d.price) || 0),
    currency: (d.currency.trim() || "USD").toUpperCase().slice(0, 3),
    billing_cycle: d.billing_cycle,
    expires_at: d.expires_at.trim() || null,
    traffic_base: base,
    vpc_binding: d.vpc_binding,
    provider: d.provider,
    provider_veid: d.provider === "kiwivm" ? d.provider_veid.trim() : "",
  }
  if (d.provider === "kiwivm") {
    if (d.clear_provider_api_key) {
      payload.clear_provider_api_key = true
    } else if (d.provider_api_key.trim()) {
      payload.provider_api_key = d.provider_api_key.trim()
    }
  } else {
    payload.traffic_limit = Number.isFinite(limitGb) && limitGb > 0 ? Math.floor(limitGb * base ** 3) : 0
    payload.traffic_mode = d.traffic_mode
    payload.traffic_reset_day = Math.min(31, Math.max(1, Math.floor(Number(d.traffic_reset_day) || 1)))
  }
  return payload
}

function formatUnix(sec: number): string {
  if (!sec || sec <= 0) return "—"
  const d = new Date(sec * 1000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
}

function formatUnixDate(sec: number): string {
  if (!sec || sec <= 0) return "—"
  const d = new Date(sec * 1000)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`
}

export function AdminPage() {
  const [email, setEmail] = useState("")
  const [nodes, setNodes] = useState<AdminNode[]>([])
  const [settings, setSettings] = useState<AdminSettings | null>(null)
  const [editingId, setEditingId] = useState<number | "new" | null>(null)
  const [draft, setDraft] = useState<NodeDraft | null>(null)
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle")
  const [revealedToken, setRevealedToken] = useState<{ nodeId: number; nodeName: string; token: string } | null>(null)
  const [copied, setCopied] = useState<{ key: "cmd" | "token"; ok: boolean } | null>(null)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSavedRef = useRef<string>("")
  const saveSeqRef = useRef(0)
  const { lang, setLang } = useI18n()
  const a = useMemo(() => adminStrings(lang), [lang])
  const busy = busyAction !== null

  useEffect(() => {
    return () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current)
      if (copyTimer.current) clearTimeout(copyTimer.current)
      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    }
  }, [])

  const settingsSnapshot = (cfg: AdminSettings) =>
    JSON.stringify({
      site_name: cfg.site_name,
      history_days: cfg.history_days,
      theme_config: cfg.theme_config,
      probe_config: cfg.probe_config,
    })

  const reload = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const [me, nodeRes, cfg] = await Promise.all([adminFetchMe(), adminFetchNodes(), adminFetchSettings()])
      setEmail(me.email)
      setNodes(nodeRes.nodes)
      lastSavedRef.current = settingsSnapshot(cfg)
      setSaveState("idle")
      setSettings(cfg)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.all([adminFetchMe(), adminFetchNodes(), adminFetchSettings()])
      .then(([me, nodeRes, cfg]) => {
        if (!active) return
        setEmail(me.email)
        setNodes(nodeRes.nodes)
        lastSavedRef.current = settingsSnapshot(cfg)
        setSaveState("idle")
        setSettings(cfg)
      })
      .catch((e: unknown) => {
        if (!active) return
        setError(e instanceof Error ? e.message : String(e))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const flash = (msg: string) => {
    setNotice(msg)
    if (noticeTimer.current) clearTimeout(noticeTimer.current)
    noticeTimer.current = setTimeout(() => {
      setNotice((cur) => (cur === msg ? "" : cur))
    }, 3500)
  }

  const copyText = async (text: string, key: "cmd" | "token") => {
    let ok = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
        ok = true
      }
    } catch {
      ok = false
    }
    if (!ok) {
      try {
        const ta = document.createElement("textarea")
        ta.value = text
        ta.setAttribute("readonly", "")
        ta.style.position = "fixed"
        ta.style.opacity = "0"
        ta.style.pointerEvents = "none"
        document.body.appendChild(ta)
        ta.select()
        ok = document.execCommand("copy")
        ta.remove()
      } catch {
        ok = false
      }
    }
    setCopied({ key, ok })
    if (copyTimer.current) clearTimeout(copyTimer.current)
    copyTimer.current = setTimeout(() => setCopied(null), 2000)
    flash(ok ? a.copiedOk : a.copiedFail)
  }

  const startNew = () => {
    setEditingId("new")
    setDraft(emptyDraft(nodes.length + 1))
  }

  const startEdit = (n: AdminNode) => {
    if (editingId === n.id) {
      setEditingId(null)
      setDraft(null)
      return
    }
    setEditingId(n.id)
    setDraft(nodeToDraft(n))
  }

  const cancelEdit = () => {
    setEditingId(null)
    setDraft(null)
  }

  const saveNode = async () => {
    if (!draft) return
    setBusyAction(editingId === "new" ? "saving:new" : `saving:${editingId}`)
    setError("")
    try {
      const payload = draftToPayload(draft)
      if (editingId === "new") {
        const res = await adminCreateNode(payload)
        setNodes((cur) => [...cur, res.node].sort((a, b) => a.sort - b.sort || a.id - b.id))
        setCopied(null)
        setRevealedToken({ nodeId: res.node.id, nodeName: res.node.name, token: res.token })
        flash(a.nodeAdded(res.node.name))
      } else if (typeof editingId === "number") {
        const updated = await adminUpdateNode(editingId, payload)
        setNodes((cur) => cur.map((n) => (n.id === updated.id ? updated : n)).sort((a, b) => a.sort - b.sort || a.id - b.id))
        flash(a.nodeSaved(updated.name, updated.provider_traffic?.error))
      }
      setEditingId(null)
      setDraft(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyAction(null)
    }
  }

  const syncProvider = async (n: AdminNode) => {
    setBusyAction(`sync:${n.id}`)
    setError("")
    try {
      const updated = await adminSyncNodeProvider(n.id)
      setNodes((cur) => cur.map((x) => (x.id === updated.id ? updated : x)))
      if (updated.provider_traffic?.error) {
        setError(a.syncFailed(n.name, updated.provider_traffic.error))
      } else {
        flash(a.syncedOk(updated.name))
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyAction(null)
    }
  }

  const removeNode = async (n: AdminNode) => {
    if (!confirm(a.confirmDeleteNode(n.name))) return
    setBusyAction(`delete:${n.id}`)
    setError("")
    try {
      await adminDeleteNode(n.id)
      setNodes((cur) => cur.filter((x) => x.id !== n.id))
      if (editingId === n.id) {
        setEditingId(null)
        setDraft(null)
      }
      if (revealedToken?.nodeId === n.id) {
        setCopied(null)
        setRevealedToken(null)
      }
      flash(a.nodeDeleted(n.name))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyAction(null)
    }
  }

  const rotateToken = async (n: AdminNode) => {
    if (n.has_token && !confirm(a.confirmResetToken(n.name))) return
    setBusyAction(`token:${n.id}`)
    setError("")
    try {
      const res = await adminRegenToken(n.id)
      setNodes((cur) => cur.map((x) => (x.id === res.node.id ? res.node : x)))
      setCopied(null)
      setRevealedToken({ nodeId: res.node.id, nodeName: res.node.name, token: res.token })
      flash(a.tokenDone(res.node.name, n.has_token))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyAction(null)
    }
  }

  useEffect(() => {
    if (!settings || loading) return
    const snap = settingsSnapshot(settings)
    if (snap === lastSavedRef.current) return
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    autoSaveTimer.current = setTimeout(() => {
      const seq = ++saveSeqRef.current
      setSaveState("saving")
      void adminUpdateSettings({
        site_name: settings.site_name,
        history_days: settings.history_days,
        theme_config: settings.theme_config,
        probe_config: settings.probe_config,
      })
        .then((saved) => {
          if (seq !== saveSeqRef.current) return
          lastSavedRef.current = settingsSnapshot(saved)
          setSaveState("saved")
          try {
            localStorage.removeItem("pulsar:config")
            localStorage.removeItem("inkpond:config")
          } catch {
            // Ignore storage errors.
          }
        })
        .catch((e: unknown) => {
          if (seq !== saveSeqRef.current) return
          setSaveState("error")
          setError(e instanceof Error ? e.message : String(e))
        })
    }, 500)
    return () => {
      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    }
  }, [settings, loading])

  const resetAll = async () => {
    if (!confirm(a.confirmResetSettings)) return
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    setBusyAction("resetAll")
    setError("")
    try {
      const saved = await adminResetDefaults()
      lastSavedRef.current = settingsSnapshot(saved)
      setSaveState("idle")
      setSettings(saved)
      try {
        localStorage.removeItem("pulsar:config")
        localStorage.removeItem("inkpond:config")
      } catch {
        // Ignore storage errors.
      }
      await reload()
      flash(a.settingsResetOk)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyAction(null)
    }
  }

  const updateProbeRegion = (idx: number, patch: Partial<ProbeRegionConfig>) => {
    setSettings((cur) => {
      if (!cur) return cur
      const regions = cur.probe_config.regions.map((r, i) => (i === idx ? { ...r, ...patch } : r))
      return { ...cur, probe_config: { ...cur.probe_config, regions } }
    })
  }

  const addProbeRegion = () => {
    setSettings((cur) => {
      if (!cur || cur.probe_config.regions.length >= 24) return cur
      const next: ProbeRegionConfig = {
        region: "",
        ct_tcp: "",
        cu_tcp: "",
        cm_tcp: "",
      }
      return {
        ...cur,
        probe_config: { ...cur.probe_config, regions: [...cur.probe_config.regions, next] },
      }
    })
  }

  const removeProbeRegion = (idx: number) => {
    setSettings((cur) => {
      if (!cur) return cur
      const regions = cur.probe_config.regions.filter((_, i) => i !== idx)
      return { ...cur, probe_config: { ...cur.probe_config, regions } }
    })
  }

  const countConfiguredProbes = (regions: ProbeRegionConfig[]) =>
    regions.reduce(
      (sum, r) => sum + [r.ct_tcp, r.cu_tcp, r.cm_tcp].filter((v) => v.trim().length > 0).length,
      0,
    )

  const origin = typeof location !== "undefined" ? location.origin : ""
  const installCmd = `curl -fsSL ${origin}/install.sh | sudo sh`

  const renderTokenBanner = (inline = false) =>
    revealedToken ? (
      <div
        className={cn(
          "flex w-full max-w-full min-w-0 flex-col gap-2.5 rounded-lg border border-marker/50 p-3",
          inline ? "bg-background/60" : "bg-card p-4 shadow-[0_1px_2px_rgb(0_0_0/0.04)]",
        )}
      >
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <h3 className="min-w-0 flex-1 text-sm font-semibold break-words">
            {a.tokenBannerTitle(revealedToken.nodeName)}
          </h3>
          <button
            type="button"
            className={BTN}
            onClick={() => {
              setCopied(null)
              setRevealedToken(null)
            }}
          >
            {a.close}
          </button>
        </div>
        <p className="text-xs break-words text-muted-foreground">
          {a.tokenBannerDesc}
        </p>
        <pre className="w-full max-w-full min-w-0 overflow-x-auto rounded-lg border bg-background/80 p-3 font-mono text-xs break-all whitespace-pre-wrap sm:break-normal sm:whitespace-pre">
          {installCmd}
        </pre>
        <div className="flex flex-wrap items-center gap-2" aria-live="polite">
          <button
            type="button"
            className={cn(BTN_PRIMARY, copied?.key === "cmd" && !copied.ok && "border border-hot/40 bg-hot/10 text-hot")}
            onClick={() => void copyText(installCmd, "cmd")}
          >
            {copied?.key === "cmd" ? (
              copied.ok ? (
                <>
                  <CheckIcon className="size-3.5" />
                  {a.copiedCmd}
                </>
              ) : (
                a.copyFailShort
              )
            ) : (
              a.copyInstallCmd
            )}
          </button>
          <button
            type="button"
            className={cn(
              BTN,
              copied?.key === "token" && (copied.ok ? "border-online/50 text-online" : "border-hot/50 text-hot"),
            )}
            onClick={() => void copyText(revealedToken.token, "token")}
          >
            {copied?.key === "token" ? (
              copied.ok ? (
                <>
                  <CheckIcon className="size-3.5" />
                  {a.copiedToken}
                </>
              ) : (
                a.copyFailShort
              )
            ) : (
              a.copyToken
            )}
          </button>
        </div>
      </div>
    ) : null

  const renderNodeFields = (node: AdminNode | null) => {
    if (!draft) return null
    const base = draft.traffic_base === "1000" ? 1000 : 1024
    const isKiwi = draft.provider === "kiwivm"
    const pt = node?.provider_traffic
    const hasSavedKey = Boolean(node?.has_provider_api_key) && !draft.clear_provider_api_key
    const providerDirty =
      Boolean(node) &&
      (draft.provider !== (node?.provider || "") ||
        draft.provider_veid.trim() !== (node?.provider_veid || "") ||
        draft.provider_api_key.trim().length > 0 ||
        draft.clear_provider_api_key)
    const canManualSync =
      Boolean(node) &&
      node?.provider === "kiwivm" &&
      Boolean(node.provider_veid) &&
      Boolean(node.has_provider_api_key)

    return (
      <div className="flex w-full min-w-0 flex-col gap-4">
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className={LABEL}>
            <span className="text-muted-foreground">{a.providerLabel}</span>
            <select
              className={SELECT}
              value={draft.provider}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  provider: e.target.value === "kiwivm" ? "kiwivm" : "",
                  clear_provider_api_key: false,
                })
              }
            >
              <option value="">{a.providerNone}</option>
              <option value="kiwivm">{a.providerKiwivm}</option>
            </select>
          </label>
          {isKiwi && (
            <>
              <label className={LABEL}>
                <span className="text-muted-foreground">VEID</span>
                <input
                  className={INPUT}
                  value={draft.provider_veid}
                  onChange={(e) => setDraft({ ...draft, provider_veid: e.target.value })}
                  placeholder={a.veidPlaceholder}
                  autoComplete="off"
                />
              </label>
              <label className={cn(LABEL, "sm:col-span-2")}>
                <span className="text-muted-foreground">{a.apiKeyLabel}</span>
                <div className="flex min-w-0 gap-2">
                  <input
                    className={cn(INPUT, "flex-1")}
                    type="password"
                    value={draft.provider_api_key}
                    disabled={draft.clear_provider_api_key}
                    onChange={(e) => setDraft({ ...draft, provider_api_key: e.target.value })}
                    placeholder={
                      draft.clear_provider_api_key
                        ? a.apiKeyWillClear
                        : hasSavedKey
                          ? a.apiKeySaved
                          : a.apiKeyHint
                    }
                    autoComplete="new-password"
                  />
                  {Boolean(node?.has_provider_api_key) && (
                    <button
                      type="button"
                      className={BTN}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          provider_api_key: "",
                          clear_provider_api_key: !draft.clear_provider_api_key,
                        })
                      }
                    >
                      {draft.clear_provider_api_key ? a.undoClear : a.clear}
                    </button>
                  )}
                </div>
              </label>
            </>
          )}
          <label className={LABEL}>
            <span className="text-muted-foreground">{a.name}</span>
            <input className={INPUT} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder={a.namePlaceholder} />
          </label>
          <label className={LABEL}>
            <span className="text-muted-foreground">{a.countryCode}</span>
            <input className={INPUT} value={draft.country} onChange={(e) => setDraft({ ...draft, country: e.target.value })} placeholder="JP / US / DE" maxLength={2} />
          </label>
          <label className={LABEL}>
            <span className="text-muted-foreground">{a.group}</span>
            <input className={INPUT} value={draft.group} onChange={(e) => setDraft({ ...draft, group: e.target.value })} placeholder={a.groupPlaceholder} />
          </label>
          <label className={LABEL}>
            <span className="text-muted-foreground">{a.sort}</span>
            <input className={INPUT} type="number" value={draft.sort} onChange={(e) => setDraft({ ...draft, sort: e.target.value })} />
          </label>
          <label className={LABEL}>
            <span className="text-muted-foreground">{a.price}</span>
            <input className={INPUT} type="number" step="0.01" min="0" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} />
          </label>
          <label className={LABEL}>
            <span className="text-muted-foreground">{a.currency}</span>
            <input className={INPUT} value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value })} maxLength={3} placeholder="USD / CNY / TWD / JPY / KRW" />
          </label>
          <label className={LABEL}>
            <span className="text-muted-foreground">{a.billingCycle}</span>
            <select className={SELECT} value={draft.billing_cycle} onChange={(e) => setDraft({ ...draft, billing_cycle: e.target.value })}>
              <option value="monthly">{a.cycleMonthly}</option>
              <option value="quarterly">{a.cycleQuarterly}</option>
              <option value="semiannual">{a.cycleSemiannual}</option>
              <option value="yearly">{a.cycleYearly}</option>
              <option value="biennial">{a.cycleBiennial}</option>
              <option value="triennial">{a.cycleTriennial}</option>
              <option value="once">{a.cycleOnce}</option>
            </select>
          </label>
          <label className={LABEL}>
            <span className="text-muted-foreground">{a.expiryDate}</span>
            <input className={INPUT} type="date" value={draft.expires_at} onChange={(e) => setDraft({ ...draft, expires_at: e.target.value })} />
          </label>
          {!isKiwi && (
            <>
              <label className={LABEL}>
                <span className="text-muted-foreground">{a.monthlyQuotaGb}</span>
                <input className={INPUT} type="number" min="0" step="any" value={draft.traffic_limit_gb} onChange={(e) => setDraft({ ...draft, traffic_limit_gb: e.target.value })} />
              </label>
              <label className={LABEL}>
                <span className="text-muted-foreground">{a.trafficMode}</span>
                <select className={SELECT} value={draft.traffic_mode} onChange={(e) => setDraft({ ...draft, traffic_mode: e.target.value })}>
                  <option value="sum">{a.modeSum}</option>
                  <option value="max">{a.modeMax}</option>
                  <option value="up">{a.modeUp}</option>
                  <option value="down">{a.modeDown}</option>
                </select>
              </label>
              <label className={LABEL}>
                <span className="text-muted-foreground">{a.resetDay}</span>
                <input className={INPUT} type="number" min="1" max="31" value={draft.traffic_reset_day} onChange={(e) => setDraft({ ...draft, traffic_reset_day: e.target.value })} />
              </label>
            </>
          )}
          <label className={LABEL}>
            <span className="text-muted-foreground">{a.unitBase}</span>
            <select className={SELECT} value={draft.traffic_base} onChange={(e) => setDraft({ ...draft, traffic_base: e.target.value === "1000" ? "1000" : "1024" })}>
              <option value="1024">1024 (GiB)</option>
              <option value="1000">1000 (GB)</option>
            </select>
          </label>
          <label className={cn(LABEL, "sm:col-span-2")}>
            <span className="text-muted-foreground">{a.publicRemark}</span>
            <input className={INPUT} value={draft.public_remark} onChange={(e) => setDraft({ ...draft, public_remark: e.target.value })} />
          </label>
          <label className={cn(LABEL, "sm:col-span-2")}>
            <span className="text-muted-foreground">{a.privateRemark}</span>
            <input className={INPUT} value={draft.remark} onChange={(e) => setDraft({ ...draft, remark: e.target.value })} />
          </label>
          {settings && settings.vpc_bindings.length > 0 && (
            <label className={cn(LABEL, "sm:col-span-2")}>
              <span className="text-muted-foreground">{a.vpcBinding}</span>
              <select className={SELECT} value={draft.vpc_binding} onChange={(e) => setDraft({ ...draft, vpc_binding: e.target.value })}>
                <option value="">{a.vpcNone}</option>
                {settings.vpc_bindings.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </label>
          )}
          <label className="flex min-h-9 min-w-0 items-center gap-2 text-xs sm:self-end">
            <input type="checkbox" checked={draft.public} onChange={(e) => setDraft({ ...draft, public: e.target.checked })} />
            <span>{a.showPublic}</span>
          </label>
        </div>

        {(isKiwi || (pt && (pt.synced_at > 0 || pt.error))) && (
          <div className="min-w-0 space-y-1 text-xs break-words text-muted-foreground">
            {isKiwi && <p>{a.kiwivmNote}</p>}
            {pt && pt.synced_at > 0 && (
              <p className="tnum text-foreground/80">
                {a.syncedSummary(
                  trafficBytes(pt.used, base),
                  trafficBytes(pt.limit, base),
                  pt.multiplier,
                  pt.next_reset > 0 ? formatUnixDate(pt.next_reset) : "",
                  formatUnix(pt.synced_at),
                )}
              </p>
            )}
            {pt?.error && <p className="text-hot">{a.syncErrorPrefix}{pt.error}</p>}
          </div>
        )}

        {node && revealedToken?.nodeId === node.id && renderTokenBanner(true)}

        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-t pt-3">
          <div className="min-w-0 text-xs text-muted-foreground">
            {node && (node.has_token ? a.tokenConfigured : a.tokenMissing)}
          </div>
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
            {node && canManualSync && (
              <button
                type="button"
                className={BTN}
                onClick={() => void syncProvider(node)}
                disabled={busy || providerDirty}
                title={providerDirty ? a.saveBeforeSyncTip : undefined}
              >
                {busyAction === `sync:${node.id}` ? a.syncing : providerDirty ? a.saveFirst : a.syncNow}
              </button>
            )}
            {node && (
              <button type="button" className={BTN} onClick={cancelEdit} disabled={busy}>
                {a.cancel}
              </button>
            )}
            {node && (
              <button type="button" className={BTN} onClick={() => void rotateToken(node)} disabled={busy}>
                {busyAction === `token:${node.id}`
                  ? node.has_token
                    ? a.resetting
                    : a.generating
                  : node.has_token
                    ? a.resetToken
                    : a.generateToken}
              </button>
            )}
            {!node && (
              <button type="button" className={BTN} onClick={cancelEdit} disabled={busy}>
                {a.cancel}
              </button>
            )}
            <button type="button" className={BTN_PRIMARY} onClick={() => void saveNode()} disabled={busy}>
              {busyAction === (node ? `saving:${node.id}` : "saving:new") ? a.saving : a.saveNode}
            </button>
          </div>
        </div>
      </div>
    )
  }

  const topBannerVisible =
    revealedToken !== null && !(typeof editingId === "number" && revealedToken.nodeId === editingId)

  return (
    <div className="mx-auto flex min-h-svh w-full max-w-[1120px] min-w-0 flex-col gap-6 px-4 py-6 sm:px-6">
      <header className="flex min-w-0 flex-wrap items-center gap-3 border-b pb-4">
        <a href="/" className={BTN}>
          <BackIcon className="size-4" />
          {a.backToStatus}
        </a>
        <h1 className="mr-auto min-w-0 text-lg font-semibold">{a.title}</h1>
        {email && <span className="max-w-full min-w-0 truncate text-xs text-muted-foreground sm:max-w-[260px]">{email}</span>}
        <LangMenu choice={lang} onPick={setLang} />
        <a href="/cdn-cgi/access/logout" className={BTN}>
          {a.signOut}
        </a>
      </header>

      {error && (
        <div role="alert" className="min-w-0 rounded-lg border border-hot/40 bg-hot/10 px-4 py-2.5 text-sm break-words text-hot">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="min-w-0 rounded-lg border border-online/40 bg-online/10 px-4 py-2.5 text-sm break-words text-online">
          {notice}
        </div>
      )}

      {topBannerVisible && renderTokenBanner(false)}

      {loading ? (
        <p className="py-12 text-center text-sm text-muted-foreground">{a.loading}</p>
      ) : (
        <>
          {settings && (
            <section className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-base font-semibold">{a.globalConfig}</h2>
                  {saveState !== "idle" && (
                    <span className={cn("text-xs", saveState === "error" ? "text-hot" : "text-muted-foreground")}>
                      {saveState === "saving" ? a.saving : saveState === "saved" ? a.autoSaved : a.autoSaveFailed}
                    </span>
                  )}
                </div>
                <button type="button" className={BTN} onClick={() => void resetAll()} disabled={busy}>
                  {busyAction === "resetAll" ? a.resettingDefaults : a.resetDefaults}
                </button>
              </div>
              <Card className="w-full min-w-0 flex-col gap-4 bg-card p-4 sm:p-5">
                <div className="space-y-3">
                  <p className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{a.sectionDisplay}</p>
                  <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <label className={LABEL}>
                      <span className="text-muted-foreground">{a.siteName}</span>
                      <input className={INPUT} value={settings.site_name} onChange={(e) => setSettings({ ...settings, site_name: e.target.value })} />
                    </label>
                    <label className={LABEL}>
                      <span className="text-muted-foreground">{a.defaultScene}</span>
                      <select
                        className={SELECT}
                        value={settings.theme_config.scene}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            theme_config: { ...settings.theme_config, scene: e.target.value as AdminSettings["theme_config"]["scene"] },
                          })
                        }
                      >
                        <option value="wraith">{a.sceneWraith}</option>
                        <option value="pond">{a.scenePond}</option>
                        <option value="bamboo">{a.sceneBamboo}</option>
                        <option value="plum">{a.scenePlum}</option>
                        <option value="pine">{a.scenePine}</option>
                      </select>
                    </label>
                    <label className={LABEL}>
                      <span className="text-muted-foreground">{a.primaryCurrency}</span>
                      <select
                        className={SELECT}
                        value={settings.theme_config.primary_currency}
                        onChange={(e) => {
                          const v = e.target.value
                          const next =
                            v === "USD" || v === "TWD" || v === "GBP" || v === "EUR" || v === "JPY" || v === "KRW"
                              ? v
                              : "CNY"
                          setSettings({
                            ...settings,
                            theme_config: { ...settings.theme_config, primary_currency: next },
                          })
                        }}
                      >
                        <option value="CNY">{a.currCNY}</option>
                        <option value="USD">{a.currUSD}</option>
                        <option value="TWD">{a.currTWD}</option>
                        <option value="GBP">{a.currGBP}</option>
                        <option value="EUR">{a.currEUR}</option>
                        <option value="JPY">{a.currJPY}</option>
                        <option value="KRW">{a.currKRW}</option>
                      </select>
                    </label>
                    <label className={LABEL}>
                      <span className="text-muted-foreground">{a.secondaryCurrency}</span>
                      <select
                        className={SELECT}
                        value={settings.theme_config.secondary_currency}
                        onChange={(e) => {
                          const v = e.target.value
                          const next =
                            v === "CNY" || v === "TWD" || v === "GBP" || v === "EUR" || v === "JPY" || v === "KRW"
                              ? v
                              : "USD"
                          setSettings({
                            ...settings,
                            theme_config: { ...settings.theme_config, secondary_currency: next },
                          })
                        }}
                      >
                        <option value="CNY">{a.currCNY}</option>
                        <option value="USD">{a.currUSD}</option>
                        <option value="TWD">{a.currTWD}</option>
                        <option value="GBP">{a.currGBP}</option>
                        <option value="EUR">{a.currEUR}</option>
                        <option value="JPY">{a.currJPY}</option>
                        <option value="KRW">{a.currKRW}</option>
                      </select>
                    </label>
                    <label className={cn(LABEL, "sm:col-span-2 lg:col-span-4")}>
                      <span className="text-muted-foreground">{a.notice}</span>
                      <textarea
                        className={cn(INPUT, "h-16 py-2")}
                        value={settings.theme_config.notice}
                        onChange={(e) => setSettings({ ...settings, theme_config: { ...settings.theme_config, notice: e.target.value } })}
                      />
                    </label>
                    <label className={cn(LABEL, "sm:col-span-2 lg:col-span-4")}>
                      <span className="text-muted-foreground">{a.footer}</span>
                      <input
                        className={INPUT}
                        value={settings.theme_config.footer}
                        onChange={(e) => setSettings({ ...settings, theme_config: { ...settings.theme_config, footer: e.target.value } })}
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs">
                    {(
                      [
                        ["show_summary", a.optShowSummary],
                        ["show_globe", a.optShowRegions],
                        ["show_toolbar", a.optShowToolbar],
                        ["show_price", a.optShowPrice],
                        ["show_cost", a.optShowCost],
                        ["live_rates", a.optLiveRates],
                        ["show_ping", a.optShowPing],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key} className="flex min-h-8 items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={settings.theme_config[key]}
                          onChange={(e) =>
                            setSettings({
                              ...settings,
                              theme_config: { ...settings.theme_config, [key]: e.target.checked },
                            })
                          }
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="space-y-3 border-t pt-4">
                  <p className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{a.sectionScene}</p>
                  <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <label className={LABEL}>
                      <span className="text-muted-foreground">{a.koiCount}</span>
                      <select
                        className={SELECT}
                        value={settings.theme_config.pond_fish}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            theme_config: { ...settings.theme_config, pond_fish: e.target.value as "auto" | "few" | "many" },
                          })
                        }
                      >
                        <option value="auto">{a.koiAuto}</option>
                        <option value="few">{a.koiFew}</option>
                        <option value="many">{a.koiMany}</option>
                      </select>
                    </label>
                    <label className={LABEL}>
                      <span className="text-muted-foreground">{a.bambooDensity}</span>
                      <select
                        className={SELECT}
                        value={settings.theme_config.bamboo_density}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            theme_config: { ...settings.theme_config, bamboo_density: e.target.value as "sparse" | "medium" | "lush" },
                          })
                        }
                      >
                        <option value="sparse">{a.bambooSparse}</option>
                        <option value="medium">{a.bambooMedium}</option>
                        <option value="lush">{a.bambooLush}</option>
                      </select>
                    </label>
                    <div className="flex flex-wrap items-end gap-x-5 gap-y-2 text-xs">
                      {(
                        [
                          ["pond", a.optEnableScene],
                          ["pond_feed", a.optKoiFeed],
                        ] as const
                      ).map(([key, label]) => (
                        <label key={key} className="flex min-h-9 items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={settings.theme_config[key]}
                            onChange={(e) =>
                              setSettings({
                                ...settings,
                                theme_config: { ...settings.theme_config, [key]: e.target.checked },
                              })
                            }
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              </Card>
            </section>
          )}

          <section className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold">{a.serversHeading(nodes.length)}</h2>
              <button type="button" className={BTN_PRIMARY} onClick={startNew} disabled={busy}>
                {a.addNode}
              </button>
            </div>

            {editingId === "new" && draft && (
              <Card className="w-full min-w-0 flex-col gap-4 bg-card p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{a.addNode}</h3>
                  <button type="button" className={BTN} onClick={cancelEdit} disabled={busy}>
                    {a.cancel}
                  </button>
                </div>
                {renderNodeFields(null)}
              </Card>
            )}

            <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
              {nodes.length === 0 ? (
                <Card className="w-full min-w-0 justify-center bg-card p-6 text-center text-sm text-muted-foreground md:col-span-2">
                  {a.noNodesYet}
                </Card>
              ) : (
                nodes.map((n) => {
                  const isEditing = editingId === n.id && draft !== null
                  return (
                    <Card key={n.id} className={cn("w-full min-w-0 flex-col gap-4 bg-card p-4 sm:p-5", isEditing && "md:col-span-2")}>
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={cn("size-2 shrink-0 rounded-full", n.online ? "bg-online" : "bg-offline")} />
                            <span className="font-medium break-words">{n.name}</span>
                            {n.country && <span className="text-xs text-muted-foreground">{n.country}</span>}
                            {n.group && <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px]">{n.group}</span>}
                            {n.provider && (
                              <span className="rounded border border-border/80 px-1.5 py-0.5 text-[11px] text-muted-foreground">
                                {n.provider === "kiwivm" ? a.providerKiwivm : n.provider}
                              </span>
                            )}
                            {!n.public && <span className="rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground">{a.hiddenBadge}</span>}
                            {n.vpc_binding && <span className="rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground">{n.vpc_binding}</span>}
                          </div>
                          <p className="text-xs break-words text-muted-foreground">
                            #{n.id} · {n.price > 0 ? `${n.price} ${n.currency}/${n.billing_cycle}` : a.noPrice}
                            {n.expires_at ? ` · ${a.expiryTag(n.expires_at)}` : ""}
                            {n.has_token ? ` · ${a.hasTokenTag}` : ""}
                            {n.provider_traffic?.error ? ` · ${a.syncFailTag}` : ""}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-2">
                          <button type="button" className={BTN} aria-expanded={isEditing} onClick={() => startEdit(n)} disabled={busy}>
                            {isEditing ? a.collapse : a.edit}
                          </button>
                          <button type="button" className={cn(BTN, "text-hot hover:border-hot/40")} onClick={() => void removeNode(n)} disabled={busy}>
                            {busyAction === `delete:${n.id}` ? a.deleting : a.del}
                          </button>
                        </div>
                      </div>
                      {isEditing && <div className="min-w-0 border-t pt-4">{renderNodeFields(n)}</div>}
                    </Card>
                  )
                })
              )}
            </div>
          </section>

          {settings && (
            <section className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-base font-semibold">
                    {a.probeRegionsHeading(settings.probe_config.regions.length, countConfiguredProbes(settings.probe_config.regions))}
                  </h2>
                  {saveState !== "idle" && (
                    <span className={cn("text-xs", saveState === "error" ? "text-hot" : "text-muted-foreground")}>
                      {saveState === "saving" ? a.saving : saveState === "saved" ? a.autoSaved : a.autoSaveFailed}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className={BTN}
                  onClick={addProbeRegion}
                  disabled={busy || settings.probe_config.regions.length >= 24}
                >
                  {a.addRegion}
                </button>
              </div>
              <Card className="w-full min-w-0 flex-col gap-4 bg-card p-4 sm:p-5">
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <label className={LABEL}>
                    <span className="text-muted-foreground">{a.reportInterval}</span>
                    <input
                      className={INPUT}
                      type="number"
                      min="1"
                      max="300"
                      value={settings.probe_config.report_interval_seconds}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          probe_config: {
                            ...settings.probe_config,
                            report_interval_seconds: Math.max(1, Math.min(300, Number(e.target.value) || 15)),
                          },
                        })
                      }
                    />
                  </label>
                  <label className={LABEL}>
                    <span className="text-muted-foreground">{a.probeInterval}</span>
                    <input
                      className={INPUT}
                      type="number"
                      min="5"
                      max="300"
                      value={settings.probe_config.interval_seconds}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          probe_config: {
                            ...settings.probe_config,
                            interval_seconds: Math.max(5, Math.min(300, Number(e.target.value) || 60)),
                          },
                        })
                      }
                    />
                  </label>
                  <label className={LABEL}>
                    <span className="text-muted-foreground">{a.probeTimeout}</span>
                    <input
                      className={INPUT}
                      type="number"
                      min="200"
                      max="10000"
                      value={settings.probe_config.timeout_ms}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          probe_config: {
                            ...settings.probe_config,
                            timeout_ms: Math.max(200, Math.min(10000, Number(e.target.value) || 2500)),
                          },
                        })
                      }
                    />
                  </label>
                  <label className={LABEL}>
                    <span className="text-muted-foreground">{a.pingRange}</span>
                    <select
                      className={SELECT}
                      value={settings.theme_config.ping_hours}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          theme_config: { ...settings.theme_config, ping_hours: e.target.value as "1" | "6" | "24" },
                        })
                      }
                    >
                      <option value="1">{a.rangeHours(1)}</option>
                      <option value="6">{a.rangeHours(6)}</option>
                      <option value="24">{a.rangeHours(24)}</option>
                    </select>
                  </label>
                </div>
                <p className="min-w-0 text-xs break-words text-muted-foreground">
                  {a.probeRegionsHint}
                </p>

                {settings.probe_config.regions.length === 0 ? (
                  <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                    {a.noProbeRegions}
                  </p>
                ) : (
                  <div className="grid min-w-0 gap-2.5">
                    {settings.probe_config.regions.map((r, idx) => (
                      <div
                        key={idx}
                        className="grid min-w-0 grid-cols-1 items-end gap-2.5 rounded-lg border border-border/70 bg-background/40 p-3 sm:grid-cols-[8.5rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
                      >
                        <label className={LABEL}>
                          <span className="text-muted-foreground">{a.region}</span>
                          <input
                            className={INPUT}
                            value={r.region}
                            onChange={(e) => updateProbeRegion(idx, { region: e.target.value })}
                            placeholder={a.regionPlaceholder}
                            maxLength={16}
                          />
                        </label>
                        <label className={LABEL}>
                          <span className="text-muted-foreground">{a.ctTcp}</span>
                          <input
                            className={INPUT}
                            value={r.ct_tcp}
                            onChange={(e) => updateProbeRegion(idx, { ct_tcp: e.target.value })}
                            placeholder="host:80"
                          />
                        </label>
                        <label className={LABEL}>
                          <span className="text-muted-foreground">{a.cuTcp}</span>
                          <input
                            className={INPUT}
                            value={r.cu_tcp}
                            onChange={(e) => updateProbeRegion(idx, { cu_tcp: e.target.value })}
                            placeholder="host:80"
                          />
                        </label>
                        <label className={LABEL}>
                          <span className="text-muted-foreground">{a.cmTcp}</span>
                          <input
                            className={INPUT}
                            value={r.cm_tcp}
                            onChange={(e) => updateProbeRegion(idx, { cm_tcp: e.target.value })}
                            placeholder="host:80"
                          />
                        </label>
                        <button
                          type="button"
                          className={cn(BTN, "text-hot hover:border-hot/40")}
                          onClick={() => removeProbeRegion(idx)}
                          disabled={busy}
                        >
                          {a.del}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </section>
          )}
        </>
      )}
    </div>
  )
}
