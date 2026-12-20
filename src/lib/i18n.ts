import { createContext, useContext } from "react"
import type { PrimaryCurrency } from "@/lib/cost"
import { formatCardProbeLabel, type ProbeCarrier } from "@/lib/latency"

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
  // Header & menus
  skipToNodes: string
  admin: string
  login: string
  adminTipAuthed: string
  adminTipGuest: string
  loading: string
  loadError: string
  adminLoadError: string
  adminLoadHint: string
  detailLoadError: string
  detailLoadHint: string
  nodeNotFound: string
  nodeNotFoundHint: string
  backToAllNodes: string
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
  creditKoi: string
  creditTrio: string
  creditGhost: string
  // Hero & Regions
  overviewLabel: string
  onlineUnit: (total: number) => string
  offlineCount: (n: number) => string
  topCpu: string
  viewDetail: (name: string) => string
  todayDown: string
  todayUp: string
  totalPrefix: string
  monthlyCost: string
  remainingValue: string
  nextExpiry: string
  noExpiry: string
  ratePrefix: string
  rateUpdated: (mmdd: string) => string
  rateFallback: string
  rateMissing: (codes: string) => string
  regionFilter: string
  regionTip: (name: string, count: number, online: number) => string
  clearRegionFilter: string
  // Toolbar & Filters
  searchNodes: string
  searchPlaceholder: string
  clearSearch: string
  clearEsc: string
  sortBy: string
  sortTitle: (label: string) => string
  viewMode: string
  viewCards: string
  viewTable: string
  sortDefault: string
  sortName: string
  sortMem: string
  sortDisk: string
  sortTraffic: string
  sortSpeed: string
  sortPing: string
  sortExpiry: string
  sortPrice: string
  statusOffline: string
  statusTraffic: string
  statusExpiring: string
  statusPrivate: string
  // NodeList
  all: string
  ungrouped: string
  nodesHeading: string
  groupLabel: string
  statusLabel: string
  totalNodes: (n: number) => string
  shownNodes: (shown: number, total: number) => string
  noNodes: string
  noNodesHint: string
  noMatchingSearch: (q: string) => string
  noMatchingNodes: string
  clearFilters: string
  clearFiltersHint: (total: number) => string
  // NodeCard & NodeTable
  nodeListAria: string
  colNode: string
  colStatus: string
  colMem: string
  colDisk: string
  colSpeed: string
  colLatency: string
  colPeriodTraffic: string
  colPriceRemain: string
  colExpiry: string
  online: string
  offline: string
  undeployed: string
  uptimeFull: (u: string) => string
  connectedWaiting: string
  offlineFor: (u: string) => string
  waitingFirstReport: string
  notConnectedHint: string
  noExpiryTip: string
  forever: string
  free: string
  billedTip: (v: string) => string
  remaining: string
  remainingTip: (days: number, pair: string) => string
  expiresInDays: (d: number) => string
  expiresInDaysShort: (d: number) => string
  expiredDays: (d: number) => string
  expiresToday: string
  expiresOn: (date: string) => string
  daysLeft: (d: number) => string
  cpuCores: (n: number) => string
  loadLabel: string
  memLabel: string
  diskLabel: string
  trafficLabel: string
  totalShort: string
  cores: (n: number) => string
  procs: (n: number) => string
  // Time units
  dayShort: (d: number) => string
  hourShort: (h: number) => string
  minShort: (m: number) => string
  dayHour: (d: number, h: number) => string
  hourMin: (h: number, m: number) => string
  yearOne: string
  // CardPing & Latency
  timeout: string
  noData: string
  noRecord: string
  typicalLabel: string
  lossLabel: string
  lossShort: string
  recentHours: (h: number) => string
  clickViewLatency: string
  viewLatencyTip: string
  latencyLabel: string
  // NodeDetail
  tabResources: string
  tabLatency: string
  machine: string
  os: string
  memoryDisk: string
  arch: string
  load: string
  swapConns: string
  hostIp: string
  traffic: string
  todayTraffic: string
  monthTraffic: string
  totalTraffic: string
  cost: string
  expiry: string
  renewal: string
  privateRemark: string
  chartsLabel: string
  timeRangeLabel: string
  carrierLabel: string
  carrierCT: string
  carrierCU: string
  carrierCM: string
  despike: string
  despikeTip: string
  historyError: (msg: string) => string
  noLatencyData: string
  noSelectedProbes: string
  noHistoryData: string
  msRanking: string
  probeFallback: (id: number) => string
  trafficSum: string
  trafficUp: string
  trafficDown: string
  trafficMax: string
  // Charts
  resetZoom: string
  resetZoomTip: string
  zoomStart: string
  zoomEnd: string
  down: string
  up: string
  peak: string
  network: string
  connsAndProcs: string
  procsLabel: string
  availability: string
  // PineStatus
  fleetCpu: string
  fleetMem: string
  fleetDisk: string
  coresOnline: (n: number) => string
  nodesReporting: (n: number) => string
  carrierWeather: string
  runtimePulse: string
  onlineRate: string
  topLoad: string
  waitingNodes: string
  pineStatusTitle: string
  nodesSteady: (n: number) => string
  // Billing cycles
  cycleOnce: string
  cycleMonthly: string
  cycleQuarterly: string
  cycleSemiannual: string
  cycleYearly: string
  cycleMonths: (n: number) => string
  cycleYears: (n: number) => string
  unitMonth: string
  unitQuarter: string
  unitSemiannual: string
  unitYear: string
  unitMonths: (n: number) => string
  unitYears: (n: number) => string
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
    adminLoadError: "管理后台加载失败",
    adminLoadHint: "请检查登录状态或刷新后重试。",
    detailLoadError: "节点详情加载失败",
    detailLoadHint: "图表脚本加载失败或发生异常，请检查网络后重试。",
    nodeNotFound: "找不到这个节点",
    nodeNotFoundHint: "它可能已被删除，或没有设为公开。",
    backToAllNodes: "全部节点",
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
    creditKoi: "锦鲤池塘来自 ",
    creditTrio: "岁寒三友来自 ",
    creditGhost: "幽灵来自 ",
    overviewLabel: "概览",
    onlineUnit: (n) => ` / ${n} 台在线`,
    offlineCount: (n) => `${n} 台离线`,
    topCpu: "CPU 最高",
    viewDetail: (name) => `查看 ${name} 详情`,
    todayDown: "今日下行",
    todayUp: "今日上行",
    totalPrefix: "累计",
    monthlyCost: "月均支出",
    remainingValue: "剩余价值",
    nextExpiry: "最近到期",
    noExpiry: "都没有到期日",
    ratePrefix: "汇率",
    rateUpdated: (d) => `${d} 更新`,
    rateFallback: "参考值，未取到当日汇率",
    rateMissing: (c) => `${c} 无汇率，未计入`,
    regionFilter: "地区筛选",
    regionTip: (name, count, online) => `${name} · ${count} 台${online < count ? `，${online} 在线` : ""}`,
    clearRegionFilter: "清除地区筛选",
    searchNodes: "搜索节点",
    searchPlaceholder: "搜索",
    clearSearch: "清除搜索",
    clearEsc: "清除 (Esc)",
    sortBy: "排序方式",
    sortTitle: (l) => `排序：${l}`,
    viewMode: "显示方式",
    viewCards: "卡片",
    viewTable: "列表",
    sortDefault: "默认排序",
    sortName: "名称",
    sortMem: "内存",
    sortDisk: "硬盘",
    sortTraffic: "流量",
    sortSpeed: "网速",
    sortPing: "延迟",
    sortExpiry: "到期",
    sortPrice: "价格",
    statusOffline: "离线",
    statusTraffic: "流量预警",
    statusExpiring: "即将到期",
    statusPrivate: "不公开",
    all: "全部",
    ungrouped: "未分组",
    nodesHeading: "节点",
    groupLabel: "分组",
    statusLabel: "状态",
    totalNodes: (n) => `共 ${n} 台`,
    shownNodes: (s, t) => `显示 ${s} / ${t} 台`,
    noNodes: "还没有节点",
    noNodesHint: "在后台添加节点并安装采集器，节点上报后会出现在这里。",
    noMatchingSearch: (q) => `没有名称或备注含「${q}」的节点`,
    noMatchingNodes: "没有符合条件的节点",
    clearFilters: "清除筛选",
    clearFiltersHint: (n) => `换个关键词或筛选条件，或清除筛选看全部 ${n} 台。`,
    nodeListAria: "节点列表",
    colNode: "节点",
    colStatus: "状态",
    colMem: "内存",
    colDisk: "硬盘",
    colSpeed: "网速",
    colLatency: "延迟",
    colPeriodTraffic: "本期流量",
    colPriceRemain: "价格 · 剩余",
    colExpiry: "到期",
    online: "在线",
    offline: "离线",
    undeployed: "未接入",
    uptimeFull: (u) => `已运行 ${u}`,
    connectedWaiting: "已连上，等待上报",
    offlineFor: (u) => `离线 ${u}`,
    waitingFirstReport: "等待首次上报",
    notConnectedHint: "还没有接入。在后台生成安装命令并执行一次。",
    noExpiryTip: "没有到期日",
    forever: "长期",
    free: "免费",
    billedTip: (v) => `账单 ${v}`,
    remaining: "剩余",
    remainingTip: (d, p) => `剩余 ${d} 天按当前价格折算${p ? `：${p}` : ""}`,
    expiresInDays: (d) => `${d} 天后到期`,
    expiresInDaysShort: (d) => `${d} 天到期`,
    expiredDays: (d) => `已过期 ${d} 天`,
    expiresToday: "今天到期",
    expiresOn: (date) => `${date} 到期`,
    daysLeft: (d) => `剩 ${d} 天`,
    cpuCores: (n) => `CPU ${n} 核`,
    loadLabel: "负载",
    memLabel: "内存",
    diskLabel: "硬盘",
    trafficLabel: "流量",
    totalShort: "累计",
    cores: (n) => `${n} 核`,
    procs: (n) => `${n} 进程`,
    dayShort: (d) => `${d} 天`,
    hourShort: (h) => `${h} 小时`,
    minShort: (m) => `${m} 分`,
    dayHour: (d, h) => `${d} 天 ${h} 小时`,
    hourMin: (h, m) => `${h} 小时 ${m} 分`,
    yearOne: "1 年",
    timeout: "超时",
    noData: "无数据",
    noRecord: "无记录",
    typicalLabel: "常态",
    lossLabel: "丢包",
    lossShort: "丢",
    recentHours: (h) => `最近 ${h} 小时`,
    clickViewLatency: "点击查看延迟图表",
    viewLatencyTip: "查看网络延迟图表",
    latencyLabel: "网络延迟",
    tabResources: "资源",
    tabLatency: "网络延迟",
    machine: "机器",
    os: "系统",
    memoryDisk: "内存 / 硬盘",
    arch: "架构",
    load: "负载",
    swapConns: "Swap / 连接",
    hostIp: "主机名 / 地址",
    traffic: "流量",
    todayTraffic: "今日流量",
    monthTraffic: "本期流量",
    totalTraffic: "累计流量",
    cost: "费用",
    expiry: "到期",
    renewal: "续费",
    privateRemark: "私有备注 · 仅登录后可见",
    chartsLabel: "图表",
    timeRangeLabel: "时间范围",
    carrierLabel: "运营商",
    carrierCT: "电信",
    carrierCU: "联通",
    carrierCM: "移动",
    despike: "削峰",
    despikeTip: "滤掉偶发的单点尖峰",
    historyError: (msg) => `读取历史数据失败：${msg}`,
    noLatencyData: "这段时间没有延迟数据",
    noSelectedProbes: "没有选中任何探测",
    noHistoryData: "这段时间没有历史数据",
    msRanking: "ms 排序",
    probeFallback: (id) => `探测 ${id}`,
    trafficSum: "双向",
    trafficUp: "仅上行",
    trafficDown: "仅下行",
    trafficMax: "上下行取大",
    resetZoom: "重置缩放",
    resetZoomTip: "重置缩放 (Esc)",
    zoomStart: "缩放起点",
    zoomEnd: "缩放终点",
    down: "下行",
    up: "上行",
    peak: "峰值",
    network: "网络",
    connsAndProcs: "连接与进程",
    procsLabel: "进程",
    availability: "在线率",
    fleetCpu: "集群 CPU",
    fleetMem: "集群内存",
    fleetDisk: "集群硬盘",
    coresOnline: (n) => `${n} 核在线`,
    nodesReporting: (n) => `${n} 台上报`,
    carrierWeather: "三网晴雨",
    runtimePulse: "运行脉象",
    onlineRate: "在线率",
    topLoad: "负荷前沿",
    waitingNodes: "静候节点上报",
    pineStatusTitle: "苍松态势",
    nodesSteady: (n) => `${n} 台稳行`,
    cycleOnce: "一次性",
    cycleMonthly: "月付",
    cycleQuarterly: "季付",
    cycleSemiannual: "半年付",
    cycleYearly: "年付",
    cycleMonths: (n) => `${n} 个月付`,
    cycleYears: (n) => `${n} 年付`,
    unitMonth: "月",
    unitQuarter: "季",
    unitSemiannual: "半年",
    unitYear: "年",
    unitMonths: (n) => `${n}月`,
    unitYears: (n) => `${n}年`,
  },
  "zh-TW": {
    skipToNodes: "跳至節點清單",
    admin: "後台",
    login: "登入",
    adminTipAuthed: "開啟管理後台",
    adminTipGuest: "透過 Cloudflare Access 登入",
    loading: "載入中…",
    loadError: "狀態頁載入失敗",
    adminLoadError: "管理後台載入失敗",
    adminLoadHint: "請檢查登入狀態或重新整理後重試。",
    detailLoadError: "節點詳情載入失敗",
    detailLoadHint: "圖表腳本載入失敗或發生異常，請檢查網路後重試。",
    nodeNotFound: "找不到這個節點",
    nodeNotFoundHint: "它可能已被刪除，或未設為公開。",
    backToAllNodes: "全部節點",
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
    creditKoi: "錦鯉池塘來自 ",
    creditTrio: "歲寒三友來自 ",
    creditGhost: "幽靈來自 ",
    overviewLabel: "概覽",
    onlineUnit: (n) => ` / ${n} 台在線`,
    offlineCount: (n) => `${n} 台離線`,
    topCpu: "CPU 最高",
    viewDetail: (name) => `查看 ${name} 詳情`,
    todayDown: "今日下行",
    todayUp: "今日上行",
    totalPrefix: "累計",
    monthlyCost: "月均支出",
    remainingValue: "剩餘價值",
    nextExpiry: "最近到期",
    noExpiry: "皆無到期日",
    ratePrefix: "匯率",
    rateUpdated: (d) => `${d} 更新`,
    rateFallback: "參考值，未取得當日匯率",
    rateMissing: (c) => `${c} 無匯率，未計入`,
    regionFilter: "地區篩選",
    regionTip: (name, count, online) => `${name} · ${count} 台${online < count ? `，${online} 在線` : ""}`,
    clearRegionFilter: "清除地區篩選",
    searchNodes: "搜尋節點",
    searchPlaceholder: "搜尋",
    clearSearch: "清除搜尋",
    clearEsc: "清除 (Esc)",
    sortBy: "排序方式",
    sortTitle: (l) => `排序：${l}`,
    viewMode: "顯示方式",
    viewCards: "卡片",
    viewTable: "列表",
    sortDefault: "預設排序",
    sortName: "名稱",
    sortMem: "記憶體",
    sortDisk: "硬碟",
    sortTraffic: "流量",
    sortSpeed: "網速",
    sortPing: "延遲",
    sortExpiry: "到期",
    sortPrice: "價格",
    statusOffline: "離線",
    statusTraffic: "流量預警",
    statusExpiring: "即將到期",
    statusPrivate: "不公開",
    all: "全部",
    ungrouped: "未分組",
    nodesHeading: "節點",
    groupLabel: "分組",
    statusLabel: "狀態",
    totalNodes: (n) => `共 ${n} 台`,
    shownNodes: (s, t) => `顯示 ${s} / ${t} 台`,
    noNodes: "還沒有節點",
    noNodesHint: "在後台新增節點並安裝採集器，節點上報後會出現在這裡。",
    noMatchingSearch: (q) => `沒有名稱或備註含「${q}」的節點`,
    noMatchingNodes: "沒有符合條件的節點",
    clearFilters: "清除篩選",
    clearFiltersHint: (n) => `換個關鍵字或篩選條件，或清除篩選檢視全部 ${n} 台。`,
    nodeListAria: "節點清單",
    colNode: "節點",
    colStatus: "狀態",
    colMem: "記憶體",
    colDisk: "硬碟",
    colSpeed: "網速",
    colLatency: "延遲",
    colPeriodTraffic: "本期流量",
    colPriceRemain: "價格 · 剩餘",
    colExpiry: "到期",
    online: "在線",
    offline: "離線",
    undeployed: "未接入",
    uptimeFull: (u) => `已運行 ${u}`,
    connectedWaiting: "已連線，等待上報",
    offlineFor: (u) => `離線 ${u}`,
    waitingFirstReport: "等待首次上報",
    notConnectedHint: "尚未接入。請在後台產生安裝指令並執行一次。",
    noExpiryTip: "沒有到期日",
    forever: "長期",
    free: "免費",
    billedTip: (v) => `帳單 ${v}`,
    remaining: "剩餘",
    remainingTip: (d, p) => `剩餘 ${d} 天依目前價格折算${p ? `：${p}` : ""}`,
    expiresInDays: (d) => `${d} 天後到期`,
    expiresInDaysShort: (d) => `${d} 天到期`,
    expiredDays: (d) => `已過期 ${d} 天`,
    expiresToday: "今日到期",
    expiresOn: (date) => `${date} 到期`,
    daysLeft: (d) => `剩 ${d} 天`,
    cpuCores: (n) => `CPU ${n} 核`,
    loadLabel: "負載",
    memLabel: "記憶體",
    diskLabel: "硬碟",
    trafficLabel: "流量",
    totalShort: "累計",
    cores: (n) => `${n} 核心`,
    procs: (n) => `${n} 程序`,
    dayShort: (d) => `${d} 天`,
    hourShort: (h) => `${h} 小時`,
    minShort: (m) => `${m} 分`,
    dayHour: (d, h) => `${d} 天 ${h} 小時`,
    hourMin: (h, m) => `${h} 小時 ${m} 分`,
    yearOne: "1 年",
    timeout: "逾時",
    noData: "無資料",
    noRecord: "無紀錄",
    typicalLabel: "常態",
    lossLabel: "丟包",
    lossShort: "丟",
    recentHours: (h) => `最近 ${h} 小時`,
    clickViewLatency: "點擊查看延遲圖表",
    viewLatencyTip: "查看網路延遲圖表",
    latencyLabel: "網路延遲",
    tabResources: "資源",
    tabLatency: "網路延遲",
    machine: "機器",
    os: "系統",
    memoryDisk: "記憶體 / 硬碟",
    arch: "架構",
    load: "負載",
    swapConns: "Swap / 連線",
    hostIp: "主機名 / 位址",
    traffic: "流量",
    todayTraffic: "今日流量",
    monthTraffic: "本期流量",
    totalTraffic: "累計流量",
    cost: "費用",
    expiry: "到期",
    renewal: "續費",
    privateRemark: "私有備註 · 僅登入後可見",
    chartsLabel: "圖表",
    timeRangeLabel: "時間範圍",
    carrierLabel: "營運商",
    carrierCT: "電信",
    carrierCU: "聯通",
    carrierCM: "移動",
    despike: "削峰",
    despikeTip: "濾除偶發的單點尖峰",
    historyError: (msg) => `讀取歷史資料失敗：${msg}`,
    noLatencyData: "這段時間沒有延遲資料",
    noSelectedProbes: "未選取任何探測",
    noHistoryData: "這段時間沒有歷史資料",
    msRanking: "ms 排序",
    probeFallback: (id) => `探測 ${id}`,
    trafficSum: "雙向",
    trafficUp: "僅上行",
    trafficDown: "僅下行",
    trafficMax: "上下行取大",
    resetZoom: "重設縮放",
    resetZoomTip: "重設縮放 (Esc)",
    zoomStart: "縮放起點",
    zoomEnd: "縮放終點",
    down: "下行",
    up: "上行",
    peak: "峰值",
    network: "網路",
    connsAndProcs: "連線與程序",
    procsLabel: "程序",
    availability: "在線率",
    fleetCpu: "叢集 CPU",
    fleetMem: "叢集記憶體",
    fleetDisk: "叢集硬碟",
    coresOnline: (n) => `${n} 核在線`,
    nodesReporting: (n) => `${n} 台上報`,
    carrierWeather: "三網晴雨",
    runtimePulse: "運行脈象",
    onlineRate: "在線率",
    topLoad: "負荷前沿",
    waitingNodes: "靜候節點上報",
    pineStatusTitle: "蒼松態勢",
    nodesSteady: (n) => `${n} 台穩行`,
    cycleOnce: "一次性",
    cycleMonthly: "月付",
    cycleQuarterly: "季付",
    cycleSemiannual: "半年付",
    cycleYearly: "年付",
    cycleMonths: (n) => `${n} 個月付`,
    cycleYears: (n) => `${n} 年付`,
    unitMonth: "月",
    unitQuarter: "季",
    unitSemiannual: "半年",
    unitYear: "年",
    unitMonths: (n) => `${n}月`,
    unitYears: (n) => `${n}年`,
  },
  en: {
    skipToNodes: "Skip to nodes",
    admin: "Admin",
    login: "Sign in",
    adminTipAuthed: "Open admin console",
    adminTipGuest: "Sign in with Cloudflare Access",
    loading: "Loading…",
    loadError: "Failed to load status page",
    adminLoadError: "Failed to load admin console",
    adminLoadHint: "Check your session or refresh and try again.",
    detailLoadError: "Failed to load node details",
    detailLoadHint: "Chart assets failed to load. Check your network and retry.",
    nodeNotFound: "Node not found",
    nodeNotFoundHint: "It may have been removed or set to private.",
    backToAllNodes: "All nodes",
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
    creditKoi: "Koi pond by ",
    creditTrio: "Winter Trio by ",
    creditGhost: "Ghost by ",
    overviewLabel: "Overview",
    onlineUnit: (n) => ` / ${n} online`,
    offlineCount: (n) => `${n} offline`,
    topCpu: "Top CPU",
    viewDetail: (name) => `View ${name} details`,
    todayDown: "Today down",
    todayUp: "Today up",
    totalPrefix: "Total",
    monthlyCost: "Monthly cost",
    remainingValue: "Remaining value",
    nextExpiry: "Next expiry",
    noExpiry: "No expiry dates",
    ratePrefix: "Rate",
    rateUpdated: (d) => `updated ${d}`,
    rateFallback: "built-in reference rates",
    rateMissing: (c) => `${c} unavailable`,
    regionFilter: "Filter by region",
    regionTip: (name, count, online) => `${name} · ${count}${online < count ? `, ${online} online` : ""}`,
    clearRegionFilter: "Clear region filter",
    searchNodes: "Search nodes",
    searchPlaceholder: "Search",
    clearSearch: "Clear search",
    clearEsc: "Clear (Esc)",
    sortBy: "Sort by",
    sortTitle: (l) => `Sort: ${l}`,
    viewMode: "View mode",
    viewCards: "Cards",
    viewTable: "Table",
    sortDefault: "Default",
    sortName: "Name",
    sortMem: "Memory",
    sortDisk: "Disk",
    sortTraffic: "Traffic",
    sortSpeed: "Speed",
    sortPing: "Latency",
    sortExpiry: "Expiry",
    sortPrice: "Price",
    statusOffline: "Offline",
    statusTraffic: "Traffic alert",
    statusExpiring: "Expiring soon",
    statusPrivate: "Private",
    all: "All",
    ungrouped: "Ungrouped",
    nodesHeading: "Nodes",
    groupLabel: "Group",
    statusLabel: "Status",
    totalNodes: (n) => `${n} nodes`,
    shownNodes: (s, t) => `Showing ${s} / ${t}`,
    noNodes: "No nodes yet",
    noNodesHint: "Add a node in /admin and install the collector to see live metrics here.",
    noMatchingSearch: (q) => `No nodes matching "${q}"`,
    noMatchingNodes: "No matching nodes",
    clearFilters: "Clear filters",
    clearFiltersHint: (n) => `Try another search or clear filters to see all ${n} nodes.`,
    nodeListAria: "Node list",
    colNode: "Node",
    colStatus: "Status",
    colMem: "Memory",
    colDisk: "Disk",
    colSpeed: "Speed",
    colLatency: "Latency",
    colPeriodTraffic: "Period traffic",
    colPriceRemain: "Price · Left",
    colExpiry: "Expiry",
    online: "Online",
    offline: "Offline",
    undeployed: "Unlinked",
    uptimeFull: (u) => `Up ${u}`,
    connectedWaiting: "Connected, waiting for report",
    offlineFor: (u) => `Offline ${u}`,
    waitingFirstReport: "Waiting for first report",
    notConnectedHint: "Not connected yet. Generate an install command in /admin and run it once.",
    noExpiryTip: "No expiry date",
    forever: "Lifetime",
    free: "Free",
    billedTip: (v) => `Billed ${v}`,
    remaining: "Left",
    remainingTip: (d, p) => `${d}d prorated value${p ? `: ${p}` : ""}`,
    expiresInDays: (d) => `${d}d left`,
    expiresInDaysShort: (d) => `${d}d left`,
    expiredDays: (d) => `Expired ${d}d ago`,
    expiresToday: "Expires today",
    expiresOn: (date) => `Expires ${date}`,
    daysLeft: (d) => `${d}d left`,
    cpuCores: (n) => `CPU ${n} vCPU`,
    loadLabel: "Load",
    memLabel: "Mem",
    diskLabel: "Disk",
    trafficLabel: "Traffic",
    totalShort: "Total",
    cores: (n) => `${n} vCPU`,
    procs: (n) => `${n} procs`,
    dayShort: (d) => `${d}d`,
    hourShort: (h) => `${h}h`,
    minShort: (m) => `${m}m`,
    dayHour: (d, h) => `${d}d ${h}h`,
    hourMin: (h, m) => `${h}h ${m}m`,
    yearOne: "1y",
    timeout: "Timeout",
    noData: "No data",
    noRecord: "No record",
    typicalLabel: "Median",
    lossLabel: "Loss",
    lossShort: "loss",
    recentHours: (h) => `Last ${h}h`,
    clickViewLatency: "Click to view latency chart",
    viewLatencyTip: "View latency chart",
    latencyLabel: "Latency",
    tabResources: "Resources",
    tabLatency: "Latency",
    machine: "System",
    os: "OS",
    memoryDisk: "Memory / Disk",
    arch: "Arch",
    load: "Load",
    swapConns: "Swap / Sockets",
    hostIp: "Host / Address",
    traffic: "Traffic",
    todayTraffic: "Today",
    monthTraffic: "This period",
    totalTraffic: "Total",
    cost: "Billing",
    expiry: "Expiry",
    renewal: "Renewal",
    privateRemark: "Private note · signed-in only",
    chartsLabel: "Charts",
    timeRangeLabel: "Time range",
    carrierLabel: "Carrier",
    carrierCT: "CT",
    carrierCU: "CU",
    carrierCM: "CM",
    despike: "Smooth",
    despikeTip: "Filter isolated single-point spikes",
    historyError: (msg) => `Failed to load history: ${msg}`,
    noLatencyData: "No latency data in this range",
    noSelectedProbes: "No probes selected",
    noHistoryData: "No historical data in this range",
    msRanking: "Latency rank",
    probeFallback: (id) => `Probe ${id}`,
    trafficSum: "Both",
    trafficUp: "Up only",
    trafficDown: "Down only",
    trafficMax: "Max(up/down)",
    resetZoom: "Reset zoom",
    resetZoomTip: "Reset zoom (Esc)",
    zoomStart: "Zoom start",
    zoomEnd: "Zoom end",
    down: "Down",
    up: "Up",
    peak: "Peak",
    network: "Network",
    connsAndProcs: "Sockets & Processes",
    procsLabel: "Procs",
    availability: "Uptime",
    fleetCpu: "Fleet CPU",
    fleetMem: "Fleet Mem",
    fleetDisk: "Fleet Disk",
    coresOnline: (n) => `${n} cores online`,
    nodesReporting: (n) => `${n} reporting`,
    carrierWeather: "Carrier latency",
    runtimePulse: "Runtime",
    onlineRate: "Online",
    topLoad: "Top load",
    waitingNodes: "Waiting for reports",
    pineStatusTitle: "Fleet status",
    nodesSteady: (n) => `${n} healthy`,
    cycleOnce: "One-time",
    cycleMonthly: "Monthly",
    cycleQuarterly: "Quarterly",
    cycleSemiannual: "Semi-annual",
    cycleYearly: "Yearly",
    cycleMonths: (n) => `${n}mo`,
    cycleYears: (n) => `${n}yr`,
    unitMonth: "mo",
    unitQuarter: "qtr",
    unitSemiannual: "6mo",
    unitYear: "yr",
    unitMonths: (n) => `${n}mo`,
    unitYears: (n) => `${n}yr`,
  },
  ja: {
    skipToNodes: "ノード一覧へ",
    admin: "管理",
    login: "ログイン",
    adminTipAuthed: "管理画面を開く",
    adminTipGuest: "Cloudflare Access でログイン",
    loading: "読み込み中…",
    loadError: "ステータスページの読み込みに失敗しました",
    adminLoadError: "管理画面の読み込みに失敗しました",
    adminLoadHint: "ログイン状態を確認して再試行してください。",
    detailLoadError: "ノード詳細の読み込みに失敗しました",
    detailLoadHint: "チャートスクリプトの読み込みに失敗しました。",
    nodeNotFound: "ノードが見つかりません",
    nodeNotFoundHint: "削除されたか、非公開に設定されています。",
    backToAllNodes: "全ノード",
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
    creditKoi: "錦鯉の池：",
    creditTrio: "歳寒三友：",
    creditGhost: "幽霊：",
    overviewLabel: "概要",
    onlineUnit: (n) => ` / ${n} 台稼働中`,
    offlineCount: (n) => `${n} 台オフライン`,
    topCpu: "最大 CPU",
    viewDetail: (name) => `${name} の詳細を見る`,
    todayDown: "本日の受信",
    todayUp: "本日の送信",
    totalPrefix: "累計",
    monthlyCost: "月間コスト",
    remainingValue: "残存価値",
    nextExpiry: "直近の期限",
    noExpiry: "期限設定なし",
    ratePrefix: "レート",
    rateUpdated: (d) => `${d} 更新`,
    rateFallback: "参考レート（当日分未取得）",
    rateMissing: (c) => `${c} レート未取得`,
    regionFilter: "リージョン絞り込み",
    regionTip: (name, count, online) => `${name} · ${count} 台${online < count ? `（${online} 稼働）` : ""}`,
    clearRegionFilter: "リージョン絞り込みを解除",
    searchNodes: "ノード検索",
    searchPlaceholder: "検索",
    clearSearch: "検索をクリア",
    clearEsc: "クリア (Esc)",
    sortBy: "並び替え",
    sortTitle: (l) => `並び替え：${l}`,
    viewMode: "表示形式",
    viewCards: "カード",
    viewTable: "リスト",
    sortDefault: "デフォルト",
    sortName: "名前",
    sortMem: "メモリ",
    sortDisk: "ディスク",
    sortTraffic: "通信量",
    sortSpeed: "速度",
    sortPing: "遅延",
    sortExpiry: "期限",
    sortPrice: "料金",
    statusOffline: "オフライン",
    statusTraffic: "通信量警告",
    statusExpiring: "期限間近",
    statusPrivate: "非公開",
    all: "すべて",
    ungrouped: "未分類",
    nodesHeading: "ノード",
    groupLabel: "グループ",
    statusLabel: "状態",
    totalNodes: (n) => `計 ${n} 台`,
    shownNodes: (s, t) => `${s} / ${t} 台表示`,
    noNodes: "ノードがありません",
    noNodesHint: "管理画面でノードを追加し、エージェントをインストールしてください。",
    noMatchingSearch: (q) => `「${q}」に一致するノードはありません`,
    noMatchingNodes: "条件に一致するノードがありません",
    clearFilters: "絞り込み解除",
    clearFiltersHint: (n) => `条件を変えるか、絞り込みを解除して全 ${n} 台を表示します。`,
    nodeListAria: "ノード一覧",
    colNode: "ノード",
    colStatus: "状態",
    colMem: "メモリ",
    colDisk: "ディスク",
    colSpeed: "速度",
    colLatency: "遅延",
    colPeriodTraffic: "今期通信量",
    colPriceRemain: "料金 · 残存",
    colExpiry: "期限",
    online: "オンライン",
    offline: "オフライン",
    undeployed: "未接続",
    uptimeFull: (u) => `稼働 ${u}`,
    connectedWaiting: "接続済み・送信待ち",
    offlineFor: (u) => `オフライン ${u}`,
    waitingFirstReport: "初回送信待ち",
    notConnectedHint: "未接続です。管理画面でインストールコマンドを生成して実行してください。",
    noExpiryTip: "期限なし",
    forever: "無期限",
    free: "無料",
    billedTip: (v) => `請求 ${v}`,
    remaining: "残存",
    remainingTip: (d, p) => `残り ${d} 日分換算${p ? `：${p}` : ""}`,
    expiresInDays: (d) => `あと ${d} 日`,
    expiresInDaysShort: (d) => `残 ${d} 日`,
    expiredDays: (d) => `${d} 日前に期限切れ`,
    expiresToday: "本日期限",
    expiresOn: (date) => `${date} 期限`,
    daysLeft: (d) => `残り ${d} 日`,
    cpuCores: (n) => `CPU ${n} コア`,
    loadLabel: "負荷",
    memLabel: "メモリ",
    diskLabel: "ディスク",
    trafficLabel: "通信量",
    totalShort: "累計",
    cores: (n) => `${n} コア`,
    procs: (n) => `${n} プロセス`,
    dayShort: (d) => `${d} 日`,
    hourShort: (h) => `${h} 時間`,
    minShort: (m) => `${m} 分`,
    dayHour: (d, h) => `${d} 日 ${h} 時間`,
    hourMin: (h, m) => `${h} 時間 ${m} 分`,
    yearOne: "1 年",
    timeout: "タイムアウト",
    noData: "データなし",
    noRecord: "記録なし",
    typicalLabel: "通常",
    lossLabel: "ロス",
    lossShort: "ロス",
    recentHours: (h) => `直近 ${h} 時間`,
    clickViewLatency: "クリックで遅延チャートを表示",
    viewLatencyTip: "遅延チャートを見る",
    latencyLabel: "遅延",
    tabResources: "リソース",
    tabLatency: "遅延",
    machine: "マシン",
    os: "OS",
    memoryDisk: "メモリ / ディスク",
    arch: "アーキテクチャ",
    load: "負荷",
    swapConns: "Swap / 接続数",
    hostIp: "ホスト / アドレス",
    traffic: "トラフィック",
    todayTraffic: "本日の通信量",
    monthTraffic: "今期の通信量",
    totalTraffic: "累計通信量",
    cost: "料金",
    expiry: "期限",
    renewal: "更新",
    privateRemark: "非公開メモ · ログイン時のみ表示",
    chartsLabel: "チャート",
    timeRangeLabel: "期間",
    carrierLabel: "回線",
    carrierCT: "電信",
    carrierCU: "聯通",
    carrierCM: "移動",
    despike: "平滑化",
    despikeTip: "単発スパイクを除外",
    historyError: (msg) => `履歴の読み込みに失敗：${msg}`,
    noLatencyData: "この期間の遅延データはありません",
    noSelectedProbes: "計測対象が選択されていません",
    noHistoryData: "この期間の履歴データはありません",
    msRanking: "ms 順",
    probeFallback: (id) => `計測 ${id}`,
    trafficSum: "双方向",
    trafficUp: "送信のみ",
    trafficDown: "受信のみ",
    trafficMax: "送受信の最大",
    resetZoom: "ズーム解除",
    resetZoomTip: "ズーム解除 (Esc)",
    zoomStart: "開始位置",
    zoomEnd: "終了位置",
    down: "受信",
    up: "送信",
    peak: "ピーク",
    network: "ネットワーク",
    connsAndProcs: "接続数・プロセス",
    procsLabel: "プロセス",
    availability: "稼働率",
    fleetCpu: "全体 CPU",
    fleetMem: "全体メモリ",
    fleetDisk: "全体ディスク",
    coresOnline: (n) => `${n} コア稼働`,
    nodesReporting: (n) => `${n} 台送信中`,
    carrierWeather: "回線遅延",
    runtimePulse: "稼働状況",
    onlineRate: "稼働率",
    topLoad: "高負荷ノード",
    waitingNodes: "レポート待機中",
    pineStatusTitle: "クラスタ状況",
    nodesSteady: (n) => `${n} 台安定`,
    cycleOnce: "買い切り",
    cycleMonthly: "月額",
    cycleQuarterly: "四半期",
    cycleSemiannual: "半年",
    cycleYearly: "年額",
    cycleMonths: (n) => `${n} ヶ月`,
    cycleYears: (n) => `${n} 年`,
    unitMonth: "月",
    unitQuarter: "四半期",
    unitSemiannual: "半年",
    unitYear: "年",
    unitMonths: (n) => `${n}ヶ月`,
    unitYears: (n) => `${n}年`,
  },
  ko: {
    skipToNodes: "노드 목록으로",
    admin: "관리",
    login: "로그인",
    adminTipAuthed: "관리 콘솔 열기",
    adminTipGuest: "Cloudflare Access로 로그인",
    loading: "불러오는 중…",
    loadError: "상태 페이지를 불러오지 못했습니다",
    adminLoadError: "관리 콘솔을 불러오지 못했습니다",
    adminLoadHint: "로그인 상태를 확인하거나 새로고침 후 다시 시도하세요.",
    detailLoadError: "노드 상세 정보를 불러오지 못했습니다",
    detailLoadHint: "차트 스크립트 로드에 실패했습니다. 네트워크를 확인하세요.",
    nodeNotFound: "노드를 찾을 수 없습니다",
    nodeNotFoundHint: "삭제되었거나 비공개로 설정되었을 수 있습니다.",
    backToAllNodes: "전체 노드",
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
    creditKoi: "비단잉어 연못: ",
    creditTrio: "세한삼우: ",
    creditGhost: "유령: ",
    overviewLabel: "개요",
    onlineUnit: (n) => ` / ${n} 온라인`,
    offlineCount: (n) => `${n} 오프라인`,
    topCpu: "최고 CPU",
    viewDetail: (name) => `${name} 상세 보기`,
    todayDown: "오늘 수신",
    todayUp: "오늘 송신",
    totalPrefix: "누적",
    monthlyCost: "월간 비용",
    remainingValue: "잔여 가치",
    nextExpiry: "다음 만료",
    noExpiry: "만료일 없음",
    ratePrefix: "환율",
    rateUpdated: (d) => `${d} 갱신`,
    rateFallback: "내장 참고 환율",
    rateMissing: (c) => `${c} 환율 없음`,
    regionFilter: "지역 필터",
    regionTip: (name, count, online) => `${name} · ${count}대${online < count ? ` (${online} 온라인)` : ""}`,
    clearRegionFilter: "지역 필터 해제",
    searchNodes: "노드 검색",
    searchPlaceholder: "검색",
    clearSearch: "검색 지우기",
    clearEsc: "지우기 (Esc)",
    sortBy: "정렬",
    sortTitle: (l) => `정렬: ${l}`,
    viewMode: "보기",
    viewCards: "카드",
    viewTable: "목록",
    sortDefault: "기본 정렬",
    sortName: "이름",
    sortMem: "메모리",
    sortDisk: "디스크",
    sortTraffic: "트래픽",
    sortSpeed: "속도",
    sortPing: "지연",
    sortExpiry: "만료",
    sortPrice: "가격",
    statusOffline: "오프라인",
    statusTraffic: "트래픽 경고",
    statusExpiring: "만료 임박",
    statusPrivate: "비공개",
    all: "전체",
    ungrouped: "미분류",
    nodesHeading: "노드",
    groupLabel: "그룹",
    statusLabel: "상태",
    totalNodes: (n) => `총 ${n}대`,
    shownNodes: (s, t) => `${s} / ${t}대 표시`,
    noNodes: "등록된 노드가 없습니다",
    noNodesHint: "/admin에서 노드를 추가하고 수집기를 설치하면 여기에 표시됩니다.",
    noMatchingSearch: (q) => `"${q}"와 일치하는 노드가 없습니다`,
    noMatchingNodes: "조건에 맞는 노드가 없습니다",
    clearFilters: "필터 해제",
    clearFiltersHint: (n) => `검색어를 바꾸거나 필터를 해제해 전체 ${n}대를 확인하세요.`,
    nodeListAria: "노드 목록",
    colNode: "노드",
    colStatus: "상태",
    colMem: "메모리",
    colDisk: "디스크",
    colSpeed: "속도",
    colLatency: "지연",
    colPeriodTraffic: "기간 트래픽",
    colPriceRemain: "가격 · 잔여",
    colExpiry: "만료",
    online: "온라인",
    offline: "오프라인",
    undeployed: "미연결",
    uptimeFull: (u) => `가동 ${u}`,
    connectedWaiting: "연결됨, 보고 대기 중",
    offlineFor: (u) => `오프라인 ${u}`,
    waitingFirstReport: "첫 보고 대기 중",
    notConnectedHint: "아직 연결되지 않았습니다. /admin에서 설치 명령을 생성해 실행하세요.",
    noExpiryTip: "만료일 없음",
    forever: "무기한",
    free: "무료",
    billedTip: (v) => `청구 ${v}`,
    remaining: "잔여",
    remainingTip: (d, p) => `잔여 ${d}일 일할 가치${p ? `: ${p}` : ""}`,
    expiresInDays: (d) => `${d}일 후 만료`,
    expiresInDaysShort: (d) => `${d}일 남음`,
    expiredDays: (d) => `${d}일 전 만료`,
    expiresToday: "오늘 만료",
    expiresOn: (date) => `${date} 만료`,
    daysLeft: (d) => `${d}일 남음`,
    cpuCores: (n) => `CPU ${n}코어`,
    loadLabel: "부하",
    memLabel: "메모리",
    diskLabel: "디스크",
    trafficLabel: "트래픽",
    totalShort: "누적",
    cores: (n) => `${n}코어`,
    procs: (n) => `${n} 프로세스`,
    dayShort: (d) => `${d}일`,
    hourShort: (h) => `${h}시간`,
    minShort: (m) => `${m}분`,
    dayHour: (d, h) => `${d}일 ${h}시간`,
    hourMin: (h, m) => `${h}시간 ${m}분`,
    yearOne: "1년",
    timeout: "시간 초과",
    noData: "데이터 없음",
    noRecord: "기록 없음",
    typicalLabel: "평균",
    lossLabel: "손실",
    lossShort: "손실",
    recentHours: (h) => `최근 ${h}시간`,
    clickViewLatency: "클릭하여 지연 차트 보기",
    viewLatencyTip: "지연 차트 보기",
    latencyLabel: "지연",
    tabResources: "리소스",
    tabLatency: "네트워크 지연",
    machine: "시스템",
    os: "OS",
    memoryDisk: "메모리 / 디스크",
    arch: "아키텍처",
    load: "부하",
    swapConns: "Swap / 연결",
    hostIp: "호스트 / 주소",
    traffic: "트래픽",
    todayTraffic: "오늘 트래픽",
    monthTraffic: "기간 트래픽",
    totalTraffic: "누적 트래픽",
    cost: "비용",
    expiry: "만료",
    renewal: "갱신",
    privateRemark: "비공개 메모 · 로그인 전용",
    chartsLabel: "차트",
    timeRangeLabel: "기간",
    carrierLabel: "통신사",
    carrierCT: "텔레콤",
    carrierCU: "유니콤",
    carrierCM: "모바일",
    despike: "평활화",
    despikeTip: "단발 스파이크 제거",
    historyError: (msg) => `히스토리 로드 실패: ${msg}`,
    noLatencyData: "이 기간의 지연 데이터가 없습니다",
    noSelectedProbes: "선택된 프로브가 없습니다",
    noHistoryData: "이 기간의 기록이 없습니다",
    msRanking: "ms 정렬",
    probeFallback: (id) => `프로브 ${id}`,
    trafficSum: "양방향",
    trafficUp: "송신만",
    trafficDown: "수신만",
    trafficMax: "송수신 최대",
    resetZoom: "확대 초기화",
    resetZoomTip: "확대 초기화 (Esc)",
    zoomStart: "시작",
    zoomEnd: "끝",
    down: "수신",
    up: "송신",
    peak: "최고",
    network: "네트워크",
    connsAndProcs: "연결 및 프로세스",
    procsLabel: "프로세스",
    availability: "가동률",
    fleetCpu: "전체 CPU",
    fleetMem: "전체 메모리",
    fleetDisk: "전체 디스크",
    coresOnline: (n) => `${n}코어 온라인`,
    nodesReporting: (n) => `${n}대 보고 중`,
    carrierWeather: "회선 지연",
    runtimePulse: "실행 현황",
    onlineRate: "가동률",
    topLoad: "고부하 노드",
    waitingNodes: "보고 대기 중",
    pineStatusTitle: "클러스터 현황",
    nodesSteady: (n) => `${n}대 정상`,
    cycleOnce: "일회성",
    cycleMonthly: "월간",
    cycleQuarterly: "분기",
    cycleSemiannual: "반기",
    cycleYearly: "연간",
    cycleMonths: (n) => `${n}개월`,
    cycleYears: (n) => `${n}년`,
    unitMonth: "월",
    unitQuarter: "분기",
    unitSemiannual: "반기",
    unitYear: "년",
    unitMonths: (n) => `${n}개월`,
    unitYears: (n) => `${n}년`,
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

export function cycleUnit(billing: string, t: Strings): string {
  if (billing === "once") return ""
  const months = NAMED_CYCLES[billing] ?? Number(/^(\d+)m$/.exec(billing)?.[1])
  if (!months) return ""
  if (months === 1) return t.unitMonth
  if (months === 3) return t.unitQuarter
  if (months === 6) return t.unitSemiannual
  if (months === 12) return t.unitYear
  return months % 12 ? t.unitMonths(months) : t.unitYears(months / 12)
}

export function uptimeText(seconds: number, t: Strings): string {
  const s = Math.max(0, Math.floor(seconds))
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  return d > 0 ? t.dayHour(d, h) : h > 0 ? t.hourMin(h, m) : t.minShort(m)
}

export function uptimeShort(seconds: number, t: Strings): string {
  const s = Math.max(0, Math.floor(seconds))
  if (s >= 86400) return t.dayShort(Math.floor(s / 86400))
  if (s >= 3600) return t.hourShort(Math.floor(s / 3600))
  return t.minShort(Math.floor(s / 60))
}

export function windowLabel(hours: number, t: Strings): string {
  if (hours < 24) return t.hourShort(hours)
  if (hours === 8760) return t.yearOne
  return t.dayShort(hours / 24)
}

export function sortLabel(key: string, t: Strings): string {
  switch (key) {
    case "name": return t.sortName
    case "cpu": return "CPU"
    case "mem": return t.sortMem
    case "disk": return t.sortDisk
    case "traffic": return t.sortTraffic
    case "speed": return t.sortSpeed
    case "ping": return t.sortPing
    case "expiry": return t.sortExpiry
    case "price": return t.sortPrice
    default: return t.sortDefault
  }
}

export function statusLabel(key: string, t: Strings): string {
  switch (key) {
    case "offline": return t.statusOffline
    case "traffic": return t.statusTraffic
    case "expiring": return t.statusExpiring
    case "private": return t.statusPrivate
    default: return key
  }
}

export function trafficModeLabel(mode: string, t: Strings): string {
  switch (mode) {
    case "sum": return t.trafficSum
    case "up": return t.trafficUp
    case "down": return t.trafficDown
    case "max": return t.trafficMax
    default: return ""
  }
}

export function carrierText(c: string, t: Strings): string {
  if (c === "电信") return t.carrierCT
  if (c === "联通") return t.carrierCU
  if (c === "移动") return t.carrierCM
  return c
}

const PROBE_CITY_NAMES: Record<string, Record<Lang, string>> = {
  北京: { "zh-CN": "北京", "zh-TW": "北京", en: "Beijing", ja: "北京", ko: "베이징" },
  上海: { "zh-CN": "上海", "zh-TW": "上海", en: "Shanghai", ja: "上海", ko: "상하이" },
  广州: { "zh-CN": "广州", "zh-TW": "廣州", en: "Guangzhou", ja: "広州", ko: "광저우" },
  深圳: { "zh-CN": "深圳", "zh-TW": "深圳", en: "Shenzhen", ja: "深セン", ko: "선전" },
  成都: { "zh-CN": "成都", "zh-TW": "成都", en: "Chengdu", ja: "成都", ko: "청두" },
  杭州: { "zh-CN": "杭州", "zh-TW": "杭州", en: "Hangzhou", ja: "杭州", ko: "항저우" },
  南京: { "zh-CN": "南京", "zh-TW": "南京", en: "Nanjing", ja: "南京", ko: "난징" },
  武汉: { "zh-CN": "武汉", "zh-TW": "武漢", en: "Wuhan", ja: "武漢", ko: "우한" },
  西安: { "zh-CN": "西安", "zh-TW": "西安", en: "Xi'an", ja: "西安", ko: "시안" },
  重庆: { "zh-CN": "重庆", "zh-TW": "重慶", en: "Chongqing", ja: "重慶", ko: "충칭" },
  天津: { "zh-CN": "天津", "zh-TW": "天津", en: "Tianjin", ja: "天津", ko: "톈진" },
  香港: { "zh-CN": "香港", "zh-TW": "香港", en: "Hong Kong", ja: "香港", ko: "홍콩" },
  台北: { "zh-CN": "台北", "zh-TW": "台北", en: "Taipei", ja: "台北", ko: "타이베이" },
  东京: { "zh-CN": "东京", "zh-TW": "東京", en: "Tokyo", ja: "東京", ko: "도쿄" },
  新加坡: { "zh-CN": "新加坡", "zh-TW": "新加坡", en: "Singapore", ja: "シンガポール", ko: "싱가포르" },
}

const CARRIER_SHORT: Record<Lang, Record<Exclude<ProbeCarrier, "other">, string>> = {
  "zh-CN": { 电信: "电信", 联通: "联通", 移动: "移动" },
  "zh-TW": { 电信: "電信", 联通: "聯通", 移动: "移動" },
  en: { 电信: "CT", 联通: "CU", 移动: "CM" },
  ja: { 电信: "CT", 联通: "CU", 移动: "CM" },
  ko: { 电信: "CT", 联通: "CU", 移动: "CM" },
}

/** Homepage compact probe label: e.g. "联通上海" / "聯通上海" / "CU Shanghai" / "CU 上海" / "CU 상하이". */
export function cardProbeLabel(name: string, lang: Lang): string {
  const short = CARRIER_SHORT[lang]
  const join = lang === "zh-CN" || lang === "zh-TW" ? "" : " "
  return formatCardProbeLabel(name, {
    carrier: (c) => (c === "other" ? "" : short[c]),
    region: (r) => PROBE_CITY_NAMES[r]?.[lang] ?? r,
    join,
  })
}

export type I18nCtx = { lang: Lang; setLang: (lang: Lang) => void; t: Strings; currency: PrimaryCurrency }
const Ctx = createContext<I18nCtx>({ lang: "zh-CN", setLang: () => {}, t: DICT["zh-CN"], currency: "CNY" })

export function stringsFor(lang: Lang): Strings {
  return DICT[lang]
}

export const I18nProvider = Ctx.Provider
export function useI18n(): I18nCtx {
  return useContext(Ctx)
}
