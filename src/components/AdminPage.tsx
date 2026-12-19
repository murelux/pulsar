import { useCallback, useEffect, useRef, useState } from "react"

import { BackIcon, CheckIcon } from "@/components/icons"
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
import { trafficBytes } from "@/lib/format"
import { cn } from "@/lib/utils"

const INPUT =
  "h-9 w-full min-w-0 rounded-lg border bg-background/70 px-3 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-focus"
const SELECT = cn(INPUT, "pulsar-select")
const LABEL = "flex min-w-0 flex-col gap-1 text-xs"
const BTN =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors outline-none hover:bg-secondary focus-visible:ring-[3px] focus-visible:ring-focus disabled:opacity-50"
const BTN_PRIMARY =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-medium whitespace-nowrap text-primary-foreground transition-opacity outline-none hover:opacity-90 focus-visible:ring-[3px] focus-visible:ring-focus disabled:opacity-50"

const PROVIDER_LABELS: Record<"" | "kiwivm", string> = {
  "": "不启用",
  kiwivm: "搬瓦工 (KiwiVM)",
}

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
    flash(ok ? "已复制到剪贴板" : "复制失败，请手动选择复制")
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
        flash(`已添加节点「${res.node.name}」`)
      } else if (typeof editingId === "number") {
        const updated = await adminUpdateNode(editingId, payload)
        setNodes((cur) => cur.map((n) => (n.id === updated.id ? updated : n)).sort((a, b) => a.sort - b.sort || a.id - b.id))
        flash(`已保存「${updated.name}」${updated.provider_traffic?.error ? `（同步失败：${updated.provider_traffic.error}）` : ""}`)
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
        setError(`「${n.name}」流量同步失败：${updated.provider_traffic.error}`)
      } else {
        flash(`已同步「${updated.name}」账单流量`)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyAction(null)
    }
  }

  const removeNode = async (n: AdminNode) => {
    if (!confirm(`确定删除节点「${n.name}」及其全部历史数据吗？`)) return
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
      flash(`已删除「${n.name}」`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyAction(null)
    }
  }

  const rotateToken = async (n: AdminNode) => {
    if (n.has_token && !confirm(`重新生成「${n.name}」的推送令牌后，旧令牌将立即失效，确定继续吗？`)) return
    setBusyAction(`token:${n.id}`)
    setError("")
    try {
      const res = await adminRegenToken(n.id)
      setNodes((cur) => cur.map((x) => (x.id === res.node.id ? res.node : x)))
      setCopied(null)
      setRevealedToken({ nodeId: res.node.id, nodeName: res.node.name, token: res.token })
      flash(`已${n.has_token ? "重置" : "生成"}「${res.node.name}」推送令牌`)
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
    if (!confirm("将站点设置恢复为默认配置吗？节点实时数据与历史记录会完整保留。")) return
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current)
    setBusyAction("resetAll")
    setError("")
    try {
      const saved = await adminResetDefaults()
      lastSavedRef.current = settingsSnapshot(saved)
      setSaveState("idle")
      setSettings(saved)
      try {
        localStorage.removeItem("inkpond:config")
      } catch {
        // Ignore storage errors.
      }
      await reload()
      flash("已恢复默认配置")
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
            「{revealedToken.nodeName}」安装与令牌（令牌仅显示一次）
          </h3>
          <button
            type="button"
            className={BTN}
            onClick={() => {
              setCopied(null)
              setRevealedToken(null)
            }}
          >
            关闭
          </button>
        </div>
        <p className="text-xs break-words text-muted-foreground">
          服务器仅保存 SHA-256 哈希，关闭后无法再次查看明文令牌。先复制安装命令在服务器执行，提示输入令牌时点击「复制令牌」粘贴回车即可（隐藏输入，不进命令历史）；已安装节点直接运行同一条命令即可原地升级并保留原令牌。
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
                  已复制命令
                </>
              ) : (
                "复制失败"
              )
            ) : (
              "复制安装命令"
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
                  已复制令牌
                </>
              ) : (
                "复制失败"
              )
            ) : (
              "复制令牌"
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
            <span className="text-muted-foreground">服务商（流量同步）</span>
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
              <option value="">不启用（仅采集器统计）</option>
              <option value="kiwivm">搬瓦工 (KiwiVM)</option>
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
                  placeholder="例如 1991554"
                  autoComplete="off"
                />
              </label>
              <label className={cn(LABEL, "sm:col-span-2")}>
                <span className="text-muted-foreground">API Key（仅保存在服务端）</span>
                <div className="flex min-w-0 gap-2">
                  <input
                    className={cn(INPUT, "flex-1")}
                    type="password"
                    value={draft.provider_api_key}
                    disabled={draft.clear_provider_api_key}
                    onChange={(e) => setDraft({ ...draft, provider_api_key: e.target.value })}
                    placeholder={
                      draft.clear_provider_api_key
                        ? "保存后将清除已存 Key"
                        : hasSavedKey
                          ? "已保存（留空保持不变）"
                          : "在 KiwiVM Extras → API 查看"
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
                      {draft.clear_provider_api_key ? "撤销清除" : "清除"}
                    </button>
                  )}
                </div>
              </label>
            </>
          )}
          <label className={LABEL}>
            <span className="text-muted-foreground">名称</span>
            <input className={INPUT} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="例如 Tokyo-1" />
          </label>
          <label className={LABEL}>
            <span className="text-muted-foreground">国家代码（ISO-2）</span>
            <input className={INPUT} value={draft.country} onChange={(e) => setDraft({ ...draft, country: e.target.value })} placeholder="JP / US / DE" maxLength={2} />
          </label>
          <label className={LABEL}>
            <span className="text-muted-foreground">分组</span>
            <input className={INPUT} value={draft.group} onChange={(e) => setDraft({ ...draft, group: e.target.value })} placeholder="亚太 / 欧洲" />
          </label>
          <label className={LABEL}>
            <span className="text-muted-foreground">排序</span>
            <input className={INPUT} type="number" value={draft.sort} onChange={(e) => setDraft({ ...draft, sort: e.target.value })} />
          </label>
          <label className={LABEL}>
            <span className="text-muted-foreground">价格</span>
            <input className={INPUT} type="number" step="0.01" min="0" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} />
          </label>
          <label className={LABEL}>
            <span className="text-muted-foreground">币种</span>
            <input className={INPUT} value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value })} maxLength={3} placeholder="USD / CNY / GBP / EUR / JPY" />
          </label>
          <label className={LABEL}>
            <span className="text-muted-foreground">计费周期</span>
            <select className={SELECT} value={draft.billing_cycle} onChange={(e) => setDraft({ ...draft, billing_cycle: e.target.value })}>
              <option value="monthly">月付</option>
              <option value="quarterly">季付</option>
              <option value="semiannual">半年付</option>
              <option value="yearly">年付</option>
              <option value="biennial">两年付</option>
              <option value="triennial">三年付</option>
              <option value="once">一次性</option>
            </select>
          </label>
          <label className={LABEL}>
            <span className="text-muted-foreground">到期日期</span>
            <input className={INPUT} type="date" value={draft.expires_at} onChange={(e) => setDraft({ ...draft, expires_at: e.target.value })} />
          </label>
          {!isKiwi && (
            <>
              <label className={LABEL}>
                <span className="text-muted-foreground">月流量限额（GB，0 不限）</span>
                <input className={INPUT} type="number" min="0" step="any" value={draft.traffic_limit_gb} onChange={(e) => setDraft({ ...draft, traffic_limit_gb: e.target.value })} />
              </label>
              <label className={LABEL}>
                <span className="text-muted-foreground">流量统计方式</span>
                <select className={SELECT} value={draft.traffic_mode} onChange={(e) => setDraft({ ...draft, traffic_mode: e.target.value })}>
                  <option value="sum">双向合计</option>
                  <option value="max">取大值</option>
                  <option value="up">仅上行</option>
                  <option value="down">仅下行</option>
                </select>
              </label>
              <label className={LABEL}>
                <span className="text-muted-foreground">重置日（1-31）</span>
                <input className={INPUT} type="number" min="1" max="31" value={draft.traffic_reset_day} onChange={(e) => setDraft({ ...draft, traffic_reset_day: e.target.value })} />
              </label>
            </>
          )}
          <label className={LABEL}>
            <span className="text-muted-foreground">单位进制</span>
            <select className={SELECT} value={draft.traffic_base} onChange={(e) => setDraft({ ...draft, traffic_base: e.target.value === "1000" ? "1000" : "1024" })}>
              <option value="1024">1024 (GiB)</option>
              <option value="1000">1000 (GB)</option>
            </select>
          </label>
          <label className={cn(LABEL, "sm:col-span-2")}>
            <span className="text-muted-foreground">公开备注</span>
            <input className={INPUT} value={draft.public_remark} onChange={(e) => setDraft({ ...draft, public_remark: e.target.value })} />
          </label>
          <label className={cn(LABEL, "sm:col-span-2")}>
            <span className="text-muted-foreground">私有备注（仅后台可见）</span>
            <input className={INPUT} value={draft.remark} onChange={(e) => setDraft({ ...draft, remark: e.target.value })} />
          </label>
          {settings && settings.vpc_bindings.length > 0 && (
            <label className={cn(LABEL, "sm:col-span-2")}>
              <span className="text-muted-foreground">可选 VPC 拉取绑定</span>
              <select className={SELECT} value={draft.vpc_binding} onChange={(e) => setDraft({ ...draft, vpc_binding: e.target.value })}>
                <option value="">不使用（仅推送模式）</option>
                {settings.vpc_bindings.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </label>
          )}
          <label className="flex min-h-9 min-w-0 items-center gap-2 text-xs sm:self-end">
            <input type="checkbox" checked={draft.public} onChange={(e) => setDraft({ ...draft, public: e.target.checked })} />
            <span>公开显示在状态页</span>
          </label>
        </div>

        {isKiwi && (
          <div className="min-w-0 space-y-1 text-xs break-words text-muted-foreground">
            <p>已启用搬瓦工 API 同步：月流量限额、统计方式与重置日由服务端 POST getServiceInfo 每 10 分钟自动覆盖，并乘以计费倍率。</p>
            {pt && pt.synced_at > 0 && (
              <p className="tnum text-foreground/80">
                已同步：{trafficBytes(pt.used, base)} / {trafficBytes(pt.limit, base)}
                {pt.multiplier !== 1 ? ` · 倍率 ${pt.multiplier}x` : ""}
                {pt.next_reset > 0 ? ` · 下次重置 ${formatUnixDate(pt.next_reset)}` : ""}
                {` · 更新于 ${formatUnix(pt.synced_at)}`}
              </p>
            )}
            {pt?.error && <p className="text-hot">同步错误：{pt.error}</p>}
          </div>
        )}

        {node && revealedToken?.nodeId === node.id && renderTokenBanner(true)}

        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-t pt-3">
          <div className="min-w-0 text-xs text-muted-foreground">
            {node && (node.has_token ? "已配置推送令牌（仅存 SHA-256 哈希）" : "尚未生成推送令牌")}
          </div>
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
            {node && canManualSync && (
              <button
                type="button"
                className={BTN}
                onClick={() => void syncProvider(node)}
                disabled={busy || providerDirty}
                title={providerDirty ? "凭据已修改，请先保存节点后再同步" : undefined}
              >
                {busyAction === `sync:${node.id}` ? "同步中…" : providerDirty ? "请先保存" : "立即同步"}
              </button>
            )}
            {node && (
              <button type="button" className={BTN} onClick={cancelEdit} disabled={busy}>
                取消
              </button>
            )}
            {node && (
              <button type="button" className={BTN} onClick={() => void rotateToken(node)} disabled={busy}>
                {busyAction === `token:${node.id}`
                  ? node.has_token
                    ? "重置中…"
                    : "生成中…"
                  : node.has_token
                    ? "重置令牌"
                    : "生成令牌"}
              </button>
            )}
            {!node && (
              <button type="button" className={BTN} onClick={cancelEdit} disabled={busy}>
                取消
              </button>
            )}
            <button type="button" className={BTN_PRIMARY} onClick={() => void saveNode()} disabled={busy}>
              {busyAction === (node ? `saving:${node.id}` : "saving:new") ? "保存中…" : "保存节点"}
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
          返回状态页
        </a>
        <h1 className="mr-auto min-w-0 text-lg font-semibold">Pulsar 管理后台</h1>
        {email && <span className="max-w-full min-w-0 truncate text-xs text-muted-foreground sm:max-w-[260px]">{email}</span>}
        <a href="/cdn-cgi/access/logout" className={BTN}>
          退出登录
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
        <p className="py-12 text-center text-sm text-muted-foreground">加载中…</p>
      ) : (
        <>
          {settings && (
            <section className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-base font-semibold">全局配置</h2>
                  {saveState !== "idle" && (
                    <span className={cn("text-xs", saveState === "error" ? "text-hot" : "text-muted-foreground")}>
                      {saveState === "saving" ? "保存中…" : saveState === "saved" ? "已自动保存" : "自动保存失败"}
                    </span>
                  )}
                </div>
                <button type="button" className={BTN} onClick={() => void resetAll()} disabled={busy}>
                  {busyAction === "resetAll" ? "恢复中…" : "恢复默认"}
                </button>
              </div>
              <Card className="w-full min-w-0 flex-col gap-4 bg-card p-4 sm:p-5">
                <div className="space-y-3">
                  <p className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">站点与页面显示</p>
                  <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <label className={LABEL}>
                      <span className="text-muted-foreground">站点名称</span>
                      <input className={INPUT} value={settings.site_name} onChange={(e) => setSettings({ ...settings, site_name: e.target.value })} />
                    </label>
                    <label className={LABEL}>
                      <span className="text-muted-foreground">默认场景</span>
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
                        <option value="wraith">幽灵</option>
                        <option value="pond">锦鲤</option>
                        <option value="bamboo">墨竹</option>
                        <option value="plum">红梅</option>
                        <option value="pine">苍松</option>
                      </select>
                    </label>
                    <label className={LABEL}>
                      <span className="text-muted-foreground">主要货币</span>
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
                        <option value="CNY">CNY 人民币</option>
                        <option value="USD">USD 美元</option>
                        <option value="TWD">TWD 新台币</option>
                        <option value="GBP">GBP 英镑</option>
                        <option value="EUR">EUR 欧元</option>
                        <option value="JPY">JPY 日元</option>
                        <option value="KRW">KRW 韩元</option>
                      </select>
                    </label>
                    <label className={LABEL}>
                      <span className="text-muted-foreground">对比货币</span>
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
                        <option value="CNY">CNY 人民币</option>
                        <option value="USD">USD 美元</option>
                        <option value="TWD">TWD 新台币</option>
                        <option value="GBP">GBP 英镑</option>
                        <option value="EUR">EUR 欧元</option>
                        <option value="JPY">JPY 日元</option>
                        <option value="KRW">KRW 韩元</option>
                      </select>
                    </label>
                    <label className={cn(LABEL, "sm:col-span-2 lg:col-span-4")}>
                      <span className="text-muted-foreground">页首公告</span>
                      <textarea
                        className={cn(INPUT, "h-16 py-2")}
                        value={settings.theme_config.notice}
                        onChange={(e) => setSettings({ ...settings, theme_config: { ...settings.theme_config, notice: e.target.value } })}
                      />
                    </label>
                    <label className={cn(LABEL, "sm:col-span-2 lg:col-span-4")}>
                      <span className="text-muted-foreground">页脚文字</span>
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
                        ["show_summary", "显示总览"],
                        ["show_globe", "显示地区筛选"],
                        ["show_toolbar", "显示搜索排序"],
                        ["show_price", "显示价格"],
                        ["show_cost", "显示支出统计"],
                        ["live_rates", "实时汇率"],
                        ["show_ping", "显示网络延迟"],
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
                  <p className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">场景与外观</p>
                  <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <label className={LABEL}>
                      <span className="text-muted-foreground">锦鲤数量</span>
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
                        <option value="auto">自动</option>
                        <option value="few">稀疏</option>
                        <option value="many">繁密</option>
                      </select>
                    </label>
                    <label className={LABEL}>
                      <span className="text-muted-foreground">竹影疏密</span>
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
                        <option value="sparse">疏朗</option>
                        <option value="medium">适中</option>
                        <option value="lush">繁茂</option>
                      </select>
                    </label>
                    <div className="flex flex-wrap items-end gap-x-5 gap-y-2 text-xs">
                      {(
                        [
                          ["pond", "启用背景场景"],
                          ["pond_feed", "锦鲤点击投喂"],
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
              <h2 className="text-base font-semibold">服务器（{nodes.length}）</h2>
              <button type="button" className={BTN_PRIMARY} onClick={startNew} disabled={busy}>
                新增节点
              </button>
            </div>

            {editingId === "new" && draft && (
              <Card className="w-full min-w-0 flex-col gap-4 bg-card p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">新增节点</h3>
                  <button type="button" className={BTN} onClick={cancelEdit} disabled={busy}>
                    取消
                  </button>
                </div>
                {renderNodeFields(null)}
              </Card>
            )}

            <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
              {nodes.length === 0 ? (
                <Card className="w-full min-w-0 justify-center bg-card p-6 text-center text-sm text-muted-foreground md:col-span-2">
                  暂无节点。点击右上角「新增节点」生成专属安装命令。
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
                                {PROVIDER_LABELS[n.provider] ?? n.provider}
                              </span>
                            )}
                            {!n.public && <span className="rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground">隐藏</span>}
                            {n.vpc_binding && <span className="rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground">{n.vpc_binding}</span>}
                          </div>
                          <p className="text-xs break-words text-muted-foreground">
                            #{n.id} · {n.price > 0 ? `${n.price} ${n.currency}/${n.billing_cycle}` : "未填价格"}
                            {n.expires_at ? ` · 到期 ${n.expires_at}` : ""}
                            {n.has_token ? " · 已配置推送令牌" : ""}
                            {n.provider_traffic?.error ? " · 流量同步失败" : ""}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-2">
                          <button type="button" className={BTN} aria-expanded={isEditing} onClick={() => startEdit(n)} disabled={busy}>
                            {isEditing ? "收起" : "编辑"}
                          </button>
                          <button type="button" className={cn(BTN, "text-hot hover:border-hot/40")} onClick={() => void removeNode(n)} disabled={busy}>
                            {busyAction === `delete:${n.id}` ? "删除中…" : "删除"}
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
                    探测地区（{settings.probe_config.regions.length} 个 · {countConfiguredProbes(settings.probe_config.regions)} / 48 条 TCP）
                  </h2>
                  {saveState !== "idle" && (
                    <span className={cn("text-xs", saveState === "error" ? "text-hot" : "text-muted-foreground")}>
                      {saveState === "saving" ? "保存中…" : saveState === "saved" ? "已自动保存" : "自动保存失败"}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className={BTN}
                  onClick={addProbeRegion}
                  disabled={busy || settings.probe_config.regions.length >= 24}
                >
                  新增地区
                </button>
              </div>
              <Card className="w-full min-w-0 flex-col gap-4 bg-card p-4 sm:p-5">
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <label className={LABEL}>
                    <span className="text-muted-foreground">上报间隔（秒，1-300）</span>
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
                    <span className="text-muted-foreground">探测间隔（秒，5-300）</span>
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
                    <span className="text-muted-foreground">探测超时（毫秒，200-10000）</span>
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
                    <span className="text-muted-foreground">延迟色块范围</span>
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
                      <option value="1">最近 1 小时</option>
                      <option value="6">最近 6 小时</option>
                      <option value="24">最近 24 小时</option>
                    </select>
                  </label>
                </div>
                <p className="min-w-0 text-xs break-words text-muted-foreground">
                  修改后自动保存；仅 TCP 握手探测（采集器 v1.2.2+ 自动热更新上报与探测间隔，留空自动跳过）。
                </p>

                {settings.probe_config.regions.length === 0 ? (
                  <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                    暂无探测地区，点击「新增地区」添加。
                  </p>
                ) : (
                  <div className="grid min-w-0 gap-2.5">
                    {settings.probe_config.regions.map((r, idx) => (
                      <div
                        key={idx}
                        className="grid min-w-0 grid-cols-1 items-end gap-2.5 rounded-lg border border-border/70 bg-background/40 p-3 sm:grid-cols-[8.5rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
                      >
                        <label className={LABEL}>
                          <span className="text-muted-foreground">地区</span>
                          <input
                            className={INPUT}
                            value={r.region}
                            onChange={(e) => updateProbeRegion(idx, { region: e.target.value })}
                            placeholder="北京"
                            maxLength={16}
                          />
                        </label>
                        <label className={LABEL}>
                          <span className="text-muted-foreground">电信 TCP</span>
                          <input
                            className={INPUT}
                            value={r.ct_tcp}
                            onChange={(e) => updateProbeRegion(idx, { ct_tcp: e.target.value })}
                            placeholder="host:80"
                          />
                        </label>
                        <label className={LABEL}>
                          <span className="text-muted-foreground">联通 TCP</span>
                          <input
                            className={INPUT}
                            value={r.cu_tcp}
                            onChange={(e) => updateProbeRegion(idx, { cu_tcp: e.target.value })}
                            placeholder="host:80"
                          />
                        </label>
                        <label className={LABEL}>
                          <span className="text-muted-foreground">移动 TCP</span>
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
                          删除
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
