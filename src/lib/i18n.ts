import { createContext, useContext } from "react"

import type { PrimaryCurrency } from "@/lib/cost"

export type Lang = "zh-CN" | "zh-TW" | "en" | "ja" | "ko"

export const LANGS: { value: Lang; label: string }[] = [
  { value: "zh-CN", label: "简体中文" },
  { value: "zh-TW", label: "繁體中文" },
  { value: "en", label: "English" },
  { value: "ja", label: "日本語" },
  { value: "ko", label: "한국어" },
]

export function isLang(v: unknown): v is Lang {
  return v === "zh-CN" || v === "zh-TW" || v === "en" || v === "ja" || v === "ko"
}

/** Picks an initial language from the browser locale, falling back to English. */
export function detectLang(locale?: string): Lang {
  const raw = (locale ?? (typeof navigator !== "undefined" ? navigator.language : "")).toLowerCase()
  if (raw.startsWith("zh-tw") || raw.startsWith("zh-hk") || raw.startsWith("zh-mo") || raw.startsWith("zh-hant")) {
    return "zh-TW"
  }
  if (raw.startsWith("zh")) return "zh-CN"
  if (raw.startsWith("ja")) return "ja"
  if (raw.startsWith("ko")) return "ko"
  return "en"
}

/** Maps each UI language to its native display currency; others default to USD. */
export function currencyForLang(lang: Lang): PrimaryCurrency {
  switch (lang) {
    case "zh-CN":
      return "CNY"
    case "zh-TW":
      return "TWD"
    case "ja":
      return "JPY"
    case "ko":
      return "KRW"
    default:
      return "USD"
  }
}

export type Strings = {
  skipToNodes: string
  admin: string
  login: string
  adminTipAuthed: string
  adminTipGuest: string
  loading: string
  loadError: string
  retry: string
  sceneMenu: string
  langMenu: string
  themeMenu: string
  themeLight: string
  themeDark: string
  themeAuto: string
  sceneWraith: string
  scenePond: string
  sceneBamboo: string
  scenePlum: string
  scenePine: string
  sceneOff: string
  // Detail & cost labels
  free: string
  forever: string
  expiredDays: (d: number) => string
  expiresToday: string
  expiresOn: (date: string) => string
  daysLeft: (d: number) => string
  machine: string
  os: string
  memoryDisk: string
  arch: string
  load: string
  swapConns: string
  traffic: string
  monthTraffic: string
  totalTraffic: string
  cost: string
  expiry: string
  renewal: string
  remainingValue: string
  privateRemark: string
  procs: (n: number) => string
  cores: (n: number) => string
  cycleOnce: string
  cycleMonthly: string
  cycleQuarterly: string
  cycleSemiannual: string
  cycleYearly: string
  cycleMonths: (n: number) => string
  cycleYears: (n: number) => string
  carrierCT: string
  carrierCU: string
  carrierCM: string
  despike: string
  back: string
  // Hero summary
  online: string
  liveSpeed: string
  todayTraffic: string
  monthlyCost: string
  nextExpiry: string
  noExpiry: string
}

const DICT: Record<Lang, Strings> = {
  "zh-CN": {
    skipToNodes: "跳到节点列表",
    admin: "后台",
    login: "登录",
    adminTipAuthed: "打开管理后台",
    adminTipGuest: "通过 Cloudflare Access 登录",
    loading: "加载中…",
    loadError: "状态页加载失败",
    retry: "重试",
    sceneMenu: "场景",
    langMenu: "语言",
    themeMenu: "配色",
    themeLight: "浅色",
    themeDark: "深色",
    themeAuto: "跟随系统",
    sceneWraith: "幽灵",
    scenePond: "锦鲤",
    sceneBamboo: "墨竹",
    scenePlum: "红梅",
    scenePine: "苍松",
    sceneOff: "收起",
    free: "免费",
    forever: "长期",
    expiredDays: (d) => `已过期 ${d} 天`,
    expiresToday: "今天到期",
    expiresOn: (date) => `${date} 到期`,
    daysLeft: (d) => `剩 ${d} 天`,
    machine: "机器",
    os: "系统",
    memoryDisk: "内存 / 硬盘",
    arch: "架构",
    load: "负载",
    swapConns: "Swap / 连接",
    traffic: "流量",
    monthTraffic: "本月流量",
    totalTraffic: "累计流量",
    cost: "费用",
    expiry: "到期",
    renewal: "续费",
    remainingValue: "剩余价值",
    privateRemark: "私有备注 · 仅登录后可见",
    procs: (n) => `${n} 进程`,
    cores: (n) => `${n} 核`,
    cycleOnce: "一次性",
    cycleMonthly: "月付",
    cycleQuarterly: "季付",
    cycleSemiannual: "半年付",
    cycleYearly: "年付",
    cycleMonths: (n) => `${n} 个月付`,
    cycleYears: (n) => `${n} 年付`,
    carrierCT: "电信",
    carrierCU: "联通",
    carrierCM: "移动",
    despike: "削峰",
    back: "返回",
    online: "在线",
    liveSpeed: "实时网速",
    todayTraffic: "今日流量",
    monthlyCost: "月均支出",
    nextExpiry: "最近到期",
    noExpiry: "都没有到期日",
  },
  "zh-TW": {
    skipToNodes: "跳至節點清單",
    admin: "後台",
    login: "登入",
    adminTipAuthed: "開啟管理後台",
    adminTipGuest: "透過 Cloudflare Access 登入",
    loading: "載入中…",
    loadError: "狀態頁載入失敗",
    retry: "重試",
    sceneMenu: "場景",
    langMenu: "語言",
    themeMenu: "配色",
    themeLight: "淺色",
    themeDark: "深色",
    themeAuto: "跟隨系統",
    sceneWraith: "幽靈",
    scenePond: "錦鯉",
    sceneBamboo: "墨竹",
    scenePlum: "紅梅",
    scenePine: "蒼松",
    sceneOff: "收合",
    free: "免費",
    forever: "長期",
    expiredDays: (d) => `已過期 ${d} 天`,
    expiresToday: "今日到期",
    expiresOn: (date) => `${date} 到期`,
    daysLeft: (d) => `剩 ${d} 天`,
    machine: "機器",
    os: "系統",
    memoryDisk: "記憶體 / 硬碟",
    arch: "架構",
    load: "負載",
    swapConns: "Swap / 連線",
    traffic: "流量",
    monthTraffic: "本月流量",
    totalTraffic: "累計流量",
    cost: "費用",
    expiry: "到期",
    renewal: "續費",
    remainingValue: "剩餘價值",
    privateRemark: "私有備註 · 僅登入後可見",
    procs: (n) => `${n} 程序`,
    cores: (n) => `${n} 核心`,
    cycleOnce: "一次性",
    cycleMonthly: "月付",
    cycleQuarterly: "季付",
    cycleSemiannual: "半年付",
    cycleYearly: "年付",
    cycleMonths: (n) => `${n} 個月付`,
    cycleYears: (n) => `${n} 年付`,
    carrierCT: "電信",
    carrierCU: "聯通",
    carrierCM: "移動",
    despike: "削峰",
    back: "返回",
    online: "在線",
    liveSpeed: "即時網速",
    todayTraffic: "今日流量",
    monthlyCost: "月均支出",
    nextExpiry: "最近到期",
    noExpiry: "皆無到期日",
  },
  en: {
    skipToNodes: "Skip to nodes",
    admin: "Admin",
    login: "Sign in",
    adminTipAuthed: "Open admin console",
    adminTipGuest: "Sign in with Cloudflare Access",
    loading: "Loading…",
    loadError: "Failed to load status page",
    retry: "Retry",
    sceneMenu: "Scene",
    langMenu: "Language",
    themeMenu: "Theme",
    themeLight: "Light",
    themeDark: "Dark",
    themeAuto: "System",
    sceneWraith: "Ghost",
    scenePond: "Koi",
    sceneBamboo: "Bamboo",
    scenePlum: "Plum",
    scenePine: "Pine",
    sceneOff: "Hidden",
    free: "Free",
    forever: "Lifetime",
    expiredDays: (d) => `Expired ${d}d ago`,
    expiresToday: "Expires today",
    expiresOn: (date) => `Expires ${date}`,
    daysLeft: (d) => `${d}d left`,
    machine: "System",
    os: "OS",
    memoryDisk: "Memory / Disk",
    arch: "Arch",
    load: "Load",
    swapConns: "Swap / Sockets",
    traffic: "Traffic",
    monthTraffic: "This month",
    totalTraffic: "Total",
    cost: "Billing",
    expiry: "Expiry",
    renewal: "Renewal",
    remainingValue: "Remaining value",
    privateRemark: "Private note · signed-in only",
    procs: (n) => `${n} procs`,
    cores: (n) => `${n} vCPU`,
    cycleOnce: "One-time",
    cycleMonthly: "Monthly",
    cycleQuarterly: "Quarterly",
    cycleSemiannual: "Semi-annual",
    cycleYearly: "Yearly",
    cycleMonths: (n) => `${n}mo`,
    cycleYears: (n) => `${n}yr`,
    carrierCT: "CT",
    carrierCU: "CU",
    carrierCM: "CM",
    despike: "Smooth",
    back: "Back",
    online: "Online",
    liveSpeed: "Live speed",
    todayTraffic: "Today",
    monthlyCost: "Monthly cost",
    nextExpiry: "Next expiry",
    noExpiry: "No expiry dates",
  },
  ja: {
    skipToNodes: "ノード一覧へ",
    admin: "管理",
    login: "ログイン",
    adminTipAuthed: "管理画面を開く",
    adminTipGuest: "Cloudflare Access でログイン",
    loading: "読み込み中…",
    loadError: "ステータスページの読み込みに失敗しました",
    retry: "再試行",
    sceneMenu: "背景",
    langMenu: "言語",
    themeMenu: "配色",
    themeLight: "ライト",
    themeDark: "ダーク",
    themeAuto: "システム",
    sceneWraith: "幽霊",
    scenePond: "錦鯉",
    sceneBamboo: "墨竹",
    scenePlum: "紅梅",
    scenePine: "蒼松",
    sceneOff: "非表示",
    free: "無料",
    forever: "無期限",
    expiredDays: (d) => `${d} 日前に期限切れ`,
    expiresToday: "本日期限",
    expiresOn: (date) => `${date} 期限`,
    daysLeft: (d) => `残り ${d} 日`,
    machine: "マシン",
    os: "OS",
    memoryDisk: "メモリ / ディスク",
    arch: "アーキテクチャ",
    load: "負荷",
    swapConns: "Swap / 接続数",
    traffic: "トラフィック",
    monthTraffic: "今月の通信量",
    totalTraffic: "累計通信量",
    cost: "料金",
    expiry: "期限",
    renewal: "更新",
    remainingValue: "残存価値",
    privateRemark: "非公開メモ · ログイン時のみ表示",
    procs: (n) => `${n} プロセス`,
    cores: (n) => `${n} コア`,
    cycleOnce: "買い切り",
    cycleMonthly: "月額",
    cycleQuarterly: "四半期",
    cycleSemiannual: "半年",
    cycleYearly: "年額",
    cycleMonths: (n) => `${n} ヶ月`,
    cycleYears: (n) => `${n} 年`,
    carrierCT: "電信",
    carrierCU: "聯通",
    carrierCM: "移動",
    despike: "平滑化",
    back: "戻る",
    online: "オンライン",
    liveSpeed: "リアルタイム速度",
    todayTraffic: "本日",
    monthlyCost: "月間コスト",
    nextExpiry: "直近の期限",
    noExpiry: "期限設定なし",
  },
  ko: {
    skipToNodes: "노드 목록으로",
    admin: "관리",
    login: "로그인",
    adminTipAuthed: "관리 콘솔 열기",
    adminTipGuest: "Cloudflare Access로 로그인",
    loading: "불러오는 중…",
    loadError: "상태 페이지를 불러오지 못했습니다",
    retry: "다시 시도",
    sceneMenu: "배경",
    langMenu: "언어",
    themeMenu: "테마",
    themeLight: "라이트",
    themeDark: "다크",
    themeAuto: "시스템",
    sceneWraith: "유령",
    scenePond: "비단잉어",
    sceneBamboo: "묵죽",
    scenePlum: "홍매",
    scenePine: "창송",
    sceneOff: "숨김",
    free: "무료",
    forever: "무기한",
    expiredDays: (d) => `${d}일 전 만료`,
    expiresToday: "오늘 만료",
    expiresOn: (date) => `${date} 만료`,
    daysLeft: (d) => `${d}일 남음`,
    machine: "시스템",
    os: "OS",
    memoryDisk: "메모리 / 디스크",
    arch: "아키텍처",
    load: "부하",
    swapConns: "Swap / 연결",
    traffic: "트래픽",
    monthTraffic: "이번 달",
    totalTraffic: "누적",
    cost: "비용",
    expiry: "만료",
    renewal: "갱신",
    remainingValue: "잔여 가치",
    privateRemark: "비공개 메모 · 로그인 전용",
    procs: (n) => `${n} 프로세스`,
    cores: (n) => `${n} 코어`,
    cycleOnce: "일회성",
    cycleMonthly: "월간",
    cycleQuarterly: "분기",
    cycleSemiannual: "반기",
    cycleYearly: "연간",
    cycleMonths: (n) => `${n}개월`,
    cycleYears: (n) => `${n}년`,
    carrierCT: "텔레콤",
    carrierCU: "유니콤",
    carrierCM: "모바일",
    despike: "평활화",
    back: "뒤로",
    online: "온라인",
    liveSpeed: "실시간 속도",
    todayTraffic: "오늘",
    monthlyCost: "월간 비용",
    nextExpiry: "다음 만료",
    noExpiry: "만료일 없음",
  },
}

const NAMED_CYCLES: Record<string, number> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  yearly: 12,
  biennial: 24,
  triennial: 36,
}

export function cycleLabel(billing: string, t: Strings): string {
  if (billing === "once") return t.cycleOnce
  const months = NAMED_CYCLES[billing] ?? Number(/^(\d+)m$/.exec(billing)?.[1])
  if (!months) return billing
  if (months === 1) return t.cycleMonthly
  if (months === 3) return t.cycleQuarterly
  if (months === 6) return t.cycleSemiannual
  if (months === 12) return t.cycleYearly
  return months % 12 ? t.cycleMonths(months) : t.cycleYears(months / 12)
}

export type I18nCtx = { lang: Lang; t: Strings; currency: PrimaryCurrency }
const Ctx = createContext<I18nCtx>({ lang: "zh-CN", t: DICT["zh-CN"], currency: "CNY" })

export function stringsFor(lang: Lang): Strings {
  return DICT[lang]
}

export const I18nProvider = Ctx.Provider
export function useI18n(): I18nCtx {
  return useContext(Ctx)
}
