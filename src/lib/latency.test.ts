// The latency strip's colour and depth, and which probes it shows (latency.ts). Run with `npm test`.
import {
  blockTier,
  compareLatencyAsc,
  formatCardProbeLabel,
  parseProbeMeta,
  pickProbes,
  probeProtocol,
  recent,
  stripProbeProtocol,
} from "./latency.ts"

let failed = 0
function eq(got: unknown, want: unknown, what: string) {
  const [a, b] = [JSON.stringify(got), JSON.stringify(want)]
  if (a !== b) {
    failed++
    console.error(`✗ ${what}\n    得到 ${a}\n    期望 ${b}`)
  }
}

// A steady 105 ms line: one amber, at the line's normal depth, end to end.
for (const v of [100, 103, 105, 108, 111]) eq(blockTier(v, 105), { tone: "warn", depth: 0 }, `平稳 105 ms 线上的 ${v} ms`)
// Its slow stretches stand out in the same colour, deeper.
eq(blockTier(118, 105), { tone: "warn", depth: 1 }, "高出常态 12%、13 ms")
eq(blockTier(135, 105), { tone: "warn", depth: 2 }, "高出常态 28%、30 ms")
// Far enough above the usual, a colour up.
eq(blockTier(160, 105), { tone: "hot", depth: 2 }, "高出常态 52%、55 ms")
eq(blockTier(70, 35), { tone: "warn", depth: 2 }, "快线上翻倍的尖峰")
// A fast line's normal is green and faint; a feelable bump is deeper green.
eq(blockTier(40, 40), { tone: "ok", depth: 0 }, "快线常态")
eq(blockTier(46, 40), { tone: "ok", depth: 1 }, "快线小幅变慢")
eq(blockTier(52, 40), { tone: "ok", depth: 2 }, "快线明显变慢")
// Twice the usual on a 1 ms line is still nothing.
eq(blockTier(2, 1), { tone: "ok", depth: 0 }, "1 ms 线上的 2 ms")
// Outright slow, a timeout, no data.
eq(blockTier(260, 255), { tone: "hot", depth: 0 }, "常态就在 250 ms 以上")
eq(blockTier(null, 105), { tone: "timeout", depth: 2 }, "超时")
eq(blockTier(undefined, 105), { tone: "none", depth: 0 }, "无数据")
eq(blockTier(120, null), { tone: "warn", depth: 0 }, "没有常态可比")

// Probes by name: the exact name before one that merely contains it, each probe once.
const probes = { 1: "上海电信", 2: "电信", 3: "北京联通", 4: "广州移动" }
eq(pickProbes(probes, "电信"), [[2, "电信"]], "同名优先于包含")
eq(pickProbes(probes, "上海电信, 电信"), [[1, "上海电信"], [2, "电信"]], "两个名字各取各的")
eq(pickProbes(probes, "电信，电信"), [[2, "电信"]], "重复的名字只显示一次")
eq(pickProbes(probes, "联通,不存在"), [[3, "北京联通"]], "找不到的名字略过")
// No list: one of each carrier, in carrier order, never the same probe twice.
eq(pickProbes({ 5: "CMCC", 6: "CT", 7: "CU" }, ""), [[6, "CT"], [7, "CU"], [5, "CMCC"]], "三网按电信、联通、移动排")
eq(pickProbes({ 1: "电信移动", 2: "移动" }, ""), [[1, "电信移动"], [2, "移动"]], "一个探测点只占一个运营商")
eq(pickProbes({ 1: "a", 2: "b", 3: "c", 4: "d" }, ""), [[1, "a"], [2, "b"], [3, "c"]], "没有三网时取前三个")

// The current reading only while it is recent: an hour's strip has 2-minute
// blocks, so 5 minutes; a day's has 48-minute blocks, so 96.
const end = 1_800_000_000
eq(recent({ ts: end - 120 }, end, 120)?.ts, end - 120, "两分钟前的读数算当前")
eq(recent({ ts: end - 3000 }, end, 120), undefined, "离线 50 分钟不算当前")
eq(recent({ ts: end - 3000 }, end, 2880)?.ts, end - 3000, "一天的窗口里 50 分钟前仍算当前")
eq(recent(undefined, end, 120), undefined, "没有样本")

eq(probeProtocol("电信 TCP"), "tcp", "识别 TCP 探测")
eq(probeProtocol("联通UDP"), "udp", "识别紧贴中文的 UDP 探测")
eq(probeProtocol("香港 ICMP"), "other", "未标注协议归为 other")

eq(stripProbeProtocol("电信 TCP"), "电信", "省去后缀 TCP")
eq(stripProbeProtocol("联通UDP"), "联通", "省去紧贴中文的 UDP")
eq(stripProbeProtocol("移动 - TCP"), "移动", "省去带分隔符的 TCP")
eq(stripProbeProtocol("TCP"), "TCP", "仅含协议名时保留原名")

eq(parseProbeMeta("北京 电信 TCP"), { region: "北京", carrier: "电信", protocol: "tcp" }, "解析北京电信 TCP")
eq(parseProbeMeta("深圳 移动 UDP"), { region: "深圳", carrier: "移动", protocol: "udp" }, "解析深圳移动 UDP")
eq(parseProbeMeta("联通 TCP"), { region: "", carrier: "联通", protocol: "tcp" }, "兼容无地区的旧探测名")
eq(formatCardProbeLabel("上海 联通 TCP"), "联通上海", "首页显示运营商+地区")
eq(formatCardProbeLabel("北京 电信 TCP"), "电信北京", "首页显示运营商+地区（电信）")
eq(formatCardProbeLabel("上海 TCP"), "上海", "无运营商时仅显示地区")
eq(formatCardProbeLabel("深圳 移动 UDP"), "移动深圳", "首页显示运营商+地区（移动）")
eq(formatCardProbeLabel("电信 TCP"), "电信", "无地区时仅显示运营商")
eq(
  formatCardProbeLabel("上海 联通 TCP", {
    carrier: (c) => (c === "联通" ? "CU" : c),
    region: (r) => (r === "上海" ? "Shanghai" : r),
    join: " ",
  }),
  "CU Shanghai",
  "多语言使用运营商简称与本地化地区",
)
eq([undefined, 200, null, 35, 120].sort(compareLatencyAsc), [35, 120, 200, null, undefined], "延迟按低到高排序")

if (failed) {
  console.error(`
${failed} 项不通过`)
  throw new Error("latency 校验未通过")
}
console.log("latency 校验通过")
