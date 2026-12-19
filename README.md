# Pulsar

基于 Cloudflare Workers、Durable Objects（SQLite）与零依赖 Go 采集器的一体化服务器监控与公开状态页。内置五个可切换的字符与写意水墨主题，支持 Cloudflare Access 单点登录后台、自动保存的全局配置、多地区 TCP 延迟探测下发与热更新、签名 APT 源随系统升级，以及可选搬瓦工（KiwiVM）流量同步。

> 前端主题视觉与部分基础组件沿用 MIT 开源上游（详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）；服务端、数据存储、Go 采集器与管理后台为本仓库独立实现。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/murelux/pulsar) · [English](#english)

---

## 核心特性

- **五主题自由切换**：幽灵（默认）、锦鲤（点击水面投喂）、墨竹、红梅、苍松（右侧含集群水位、三网晴雨与高负荷列表），以及收起背景选项。
- **开箱即用双模式采集**：
  - **推送模式（默认）**：添加节点后在服务器运行一条短命令，交互式隐藏输入令牌即可通过 HTTPS 主动上报（默认 **15 秒**），无需开放入站端口或配置 Tunnel。
  - **VPC 拉取模式（可选）**：在私有 Wrangler 配置中添加任意 `NODE_` 开头的 Workers VPC Service 绑定，Worker 自动发现并通过 Cloudflare Tunnel 私有拉取。
- **轻量高精度 Go 采集器（`v1.2.2`）**：零外部依赖与零 Python 依赖，支持 **Docker 优先**（`FROM scratch`、只读根文件系统、32 MB 内存上限、非 root `65534:65534`）、**systemd 回退**与 **Debian/Ubuntu 签名 APT 源**。
  - 仅执行 TCP 握手探测：先在计时外解析 IPv4 并缓存 5 分钟，握手完成即停表、连测 3 次取中位数、限制 4 路并发。
  - 仅在产生新一轮探测结果时随上报携带延迟数组，降低流量与请求开销。
- **集中式后台与自动保存**：管理页顺序为 **全局配置 → 服务器 → 探测地区**。全局配置与探测地区改动后 500 ms 自动保存；支持最多 **24 个地区 / 48 条 TCP 目标**、上报间隔（默认 15s）与探测间隔（默认 60s）统一下发，`v1.2.0+` 采集器上报时自动内存热更新。
- **多币种与搬瓦工流量同步**：主要货币与对比货币均支持 `CNY / USD / GBP / EUR / JPY` 任意组合（浏览器端每日拉取 3 个公开汇率源，可关闭）；支持通过搬瓦工 KiwiVM API 定期同步真实账单流量与计费倍率。
- **延迟可视化**：首页展示 `地区 + 协议` 延迟色块并按低延迟排序；详情页提供 `电信 / 联通 / 移动` 单选、纯地区名图例、`削峰` 开关与 5 列 `ms 排序` 网格。

---

## 快速部署（Cloudflare Workers）

仓库内的 `wrangler.jsonc` 已脱敏并开启 `keep_vars`，不含任何个人域名、通道 ID 或密钥。

点击上方 **Deploy to Cloudflare**（仓库需保持公开），或 Fork 后连接 **Cloudflare Workers Builds**，按以下参数配置：

| 设置项 | 填写 | 说明 |
| --- | --- | --- |
| 构建命令 | `bun run build` | 类型检查并打包前端与 Worker（需要 Bun） |
| 部署命令 | `npx wrangler deploy` | 部署到 Cloudflare（本地也可使用 `bunx wrangler deploy`） |
| 根目录 | `/` | 在仓库根目录执行 |

1. 在 Cloudflare Worker 控制台绑定自定义域名（`Settings -> Domains & Routes`）。
2. 在 Cloudflare Zero Trust -> Access -> Applications 中新建 Self-hosted 应用，保护 `/admin` 与 `/api/admin`，并在 Worker 变量（`Settings -> Variables and Secrets`）中添加：

| 变量 | 含义 |
| --- | --- |
| `ACCESS_TEAM_DOMAIN` | 团队域名，例如 `https://your-team.cloudflareaccess.com` |
| `ACCESS_AUD` | 该 Access 应用的 Application Audience (AUD) 标签 |

3. 打开 `https://你的域名/admin` 登录，在「服务器」区块点击「新增节点」，保存后即可看到安装命令与一次性令牌。

---

## 服务器安装、升级与卸载

### 方式一：一键脚本（推荐，Docker 优先 / systemd 回退）

脚本由 Worker 动态注入当前访问域名，自动识别 `linux/amd64` 或 `linux/arm64` 并校验 SHA-256。**安装与升级是同一条短命令**：

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh
```

- **首次安装**：提示 `Enter node token (leave empty for pull mode):` 时，点击后台「复制令牌」粘贴回车（隐藏输入，不进入命令历史与进程参数）。留空回车则安装为拉取模式。
- **原地升级**：检测到已有 `/etc/pulsar-agent/agent.env` 时自动保留原令牌与配置并原地升级（也可显式传 `-s -- --upgrade`，未找到旧配置会直接报错退出）。
- **日常改配置无需重跑脚本**：升级到 `v1.2.2` 后，后台修改探测地区、目标地址、上报间隔与探测间隔均会自动热更新。

常用参数：

| 参数 | 作用 |
| --- | --- |
| `--upgrade` | 强制执行原地升级，保留原令牌与配置 |
| `--token-stdin` | 从标准输入读取令牌，适合非交互式自动化部署 |
| `--interval 15` | 初始上报间隔秒数（默认 15，下发后以后台配置为准） |
| `--mode systemd` | 强制使用 systemd 服务模式 |
| `--url https://status.example.com` | 手动指定站点地址 |
| `--uninstall` | 卸载容器/服务、二进制与 `/etc/pulsar-agent` |

### 方式二：Debian / Ubuntu 签名 APT 源（随 `apt upgrade` 自动升级）

APT 源托管在 GitHub Pages（`https://murelux.github.io/pulsar/`），由 GitHub Actions 在 `agent/` 变更或打 `v*` 标签时自动构建并使用 GPG 签名（`4096-bit RSA`，公钥指纹 `6A81 9355 AB20 13A2 4E00 3BD8 7189 B21D 8EAE 2A4C`）。

```bash
curl -fsSL https://murelux.github.io/pulsar/pulsar-archive-keyring.gpg | sudo tee /usr/share/keyrings/pulsar-archive-keyring.gpg >/dev/null
echo "deb [signed-by=/usr/share/keyrings/pulsar-archive-keyring.gpg] https://murelux.github.io/pulsar stable main" | sudo tee /etc/apt/sources.list.d/pulsar.list >/dev/null
sudo apt update && sudo apt install -y pulsar-agent
```

首次安装后写入 `/etc/pulsar-agent/agent.env`（`0600` 权限）并启动服务：

```bash
sudo install -m 0600 /dev/null /etc/pulsar-agent/agent.env
sudo tee /etc/pulsar-agent/agent.env >/dev/null <<'EOF'
PULSAR_PUSH_URL=https://status.example.com/api/report
PULSAR_TOKEN=<NODE_TOKEN>
PULSAR_INTERVAL=15
EOF
sudo systemctl enable --now pulsar-agent
```

后续执行 `sudo apt update && sudo apt upgrade` 时会自动校验签名、更新二进制并重启 `pulsar-agent.service`，完整保留 `agent.env` 与 `probes.json`。

### 可选：Cloudflare Tunnel VPC 私有拉取模式

参考 `wrangler.example.jsonc` 在私有配置中添加任意 `NODE_` 开头的 VPC Service 绑定（指向各节点 Tunnel 的 `127.0.0.1:9100`），服务器侧执行安装脚本时令牌留空（或传 `-s -- --listen 127.0.0.1:9100`）即可启动只读本机 HTTP 监听。

---

## 采集间隔与开销

- 历史趋势按 **1 分钟**聚合写入 Durable Object SQLite，符合 Cloudflare Cron 最小粒度。
- 推送模式默认 **15 秒上报一次**、**60 秒探测一次**，且新探测结果仅随上报发送一次；相比每秒上报与 30 秒探测，可大幅降低请求数与流量消耗，Cloudflare Workers 免费版也能支撑多台节点。

---

## 作为原版 Monitor 主题使用

前端构建产物也兼容原版 [Monitor](https://github.com/monitor-probe/monitor) 面板，可在「主题」页填入仓库地址安装，或本地打包 `theme.tar.gz`：

```bash
bun run pack
```

---

## 本地开发

需要 [Bun](https://bun.sh)；运行采集器测试需本地 Go 环境。

```bash
bun install
bun run demo         # 启动内置 30 个模拟节点的本地预览
bun run lint         # oxlint
bun run test         # 前端与 Worker 单元测试
bun run test:agent   # Go 采集器测试
bun run cf:dry-run   # Worker 构建与干跑校验
bun run cf:types     # 生成 Worker 类型
```

---

## 安全与隔离

| 路径 | 方法 | 访问控制 | 说明 |
| --- | --- | --- | --- |
| `/api/nodes` | `GET` / `HEAD` | 公开只读 | 非只读返回 405；剥离 `hostname`、`remark`、`token_hash`、`vpc_binding`、`provider*` |
| `/api/nodes/{id}/metrics` | `GET` / `HEAD` | 公开只读 | 同上；仅返回 TCP 延迟数据 |
| `/api/themes/inkpond/config` | `GET` / `HEAD` | 公开只读 | 公开主题配置 |
| `/api/ws` | WebSocket | 公开只读 | 实时指标广播 |
| `/api/report` | `POST` | 节点 Bearer 令牌 | SHA-256 + 常量时间比对；请求体上限 64 KB；仅在 `x-probes-version` 变化时下发配置 |
| `/admin`、`/api/admin/*` | 管理操作 | Cloudflare Access JWT | RS256、`iss`、`aud`、`exp`、`nbf` 与邮箱校验；KiwiVM `api_key` 不回显明文 |
| `/install.sh` | `GET` | 公开 | 动态注入当前访问域名 |

采集器硬化：
- **Docker 模式**：`FROM scratch`、`--read-only`、`--cap-drop ALL`、`no-new-privileges`、32 MB 内存限制、非 root `65534:65534`，不挂载 Docker socket。
- **systemd 模式**：`DynamicUser=yes`、`ProtectSystem=strict`、`ProtectHome=yes`、`PrivateTmp=yes`、`MemoryMax=32M`、`TasksMax=32`。

---

## 许可与致谢

MIT License，详见 [LICENSE](LICENSE)；第三方署名见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

- [monitor-probe/monitor](https://github.com/monitor-probe/monitor) / [monitor-theme-default](https://github.com/monitor-probe/monitor-theme-default)
- [monitor-theme-Glyphscape](https://github.com/Ethan2258/monitor-theme-Glyphscape)
- [monitor-winter-trio](https://github.com/52Lxcloud/monitor-winter-trio)
- [ascii-ghost](https://github.com/Ethan2258/ascii-ghost)

---

<a id="english"></a>

## English

**Pulsar** is a self-hosted server monitor and public status page built on **Cloudflare Workers**, **SQLite Durable Objects**, and a **zero-dependency Go collector (`v1.2.2`)**. It combines five switchable ASCII and Chinese ink-wash themes with Cloudflare Access SSO administration, auto-saved centralized multi-region TCP latency probing, a GPG-signed Debian/Ubuntu APT repository, and optional BandwagonHost (KiwiVM) traffic sync.

> The frontend themes draw visual assets and base UI components from MIT-licensed upstream projects listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md); the Worker backend, Durable Object storage, Go agent, and admin dashboard are independent implementations.

### Highlights

- **Five switchable themes**: Ghost (default), Koi Pond (interactive click-to-feed), Bamboo Scroll, Plum Blossom, and Cliffside Pine (fleet overview gauges and carrier status), plus a collapse option.
- **Dual-mode Go collector (`v1.2.2`)**: Docker-first (`FROM scratch`, read-only rootfs, `cap-drop ALL`, 32 MB cap, UID `65534`), hardened systemd fallback, and a signed APT repo. Measures TCP handshake RTT only (IPv4 resolved & 5-minute cached outside timing, timer stops before `close()`, 3-sample median, 4-worker concurrency limit) and delta-reports probe samples only when a new round completes.
- **Auto-saved `/admin` & hot-reload**: Organized as **Global Config -> Servers -> Probe Regions**. Changes auto-save after 500 ms. Up to **24 regions / 48 TCP targets**, report interval (default **15s**), and probe interval (default **60s**) hot-reload automatically on `v1.2.0+` agents without restarting or re-running scripts.
- **Flexible currencies & KiwiVM sync**: Any `CNY / USD / GBP / EUR / JPY` pair for primary and comparison currencies (daily client-side rates from 3 public sources, toggleable off), plus optional KiwiVM API traffic sync with billing multipliers.

### Deploy to Cloudflare Workers

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/murelux/pulsar)

`wrangler.jsonc` is sanitized with `keep_vars: true`. Connect your fork to Cloudflare Workers Builds with build command `bun run build`, deploy command `npx wrangler deploy`, and root directory `/`. Then attach a custom domain, protect `/admin` and `/api/admin` with Cloudflare Access, and set `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` in Worker variables.

### Install & Upgrade Collector

**One-line script (install & in-place upgrade):**

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh
```

- First install: prompts for the node token on `/dev/tty` with hidden input (leave blank for VPC pull mode). Use `--token-stdin` for non-interactive automation.
- Upgrade: automatically detects `/etc/pulsar-agent/agent.env` and upgrades in place while preserving your token and settings (or pass `-s -- --upgrade`).

**Signed APT repository (Debian / Ubuntu):**

```bash
curl -fsSL https://murelux.github.io/pulsar/pulsar-archive-keyring.gpg | sudo tee /usr/share/keyrings/pulsar-archive-keyring.gpg >/dev/null
echo "deb [signed-by=/usr/share/keyrings/pulsar-archive-keyring.gpg] https://murelux.github.io/pulsar stable main" | sudo tee /etc/apt/sources.list.d/pulsar.list >/dev/null
sudo apt update && sudo apt install -y pulsar-agent
```

After initial install, create `/etc/pulsar-agent/agent.env` (`0600`) with `PULSAR_PUSH_URL`, `PULSAR_TOKEN`, and `PULSAR_INTERVAL=15`, then run `sudo systemctl enable --now pulsar-agent`. Subsequent `sudo apt update && sudo apt upgrade` runs verify the GPG signature, upgrade the binary, and restart the service while keeping your config intact.

### Local Development

```bash
bun install
bun run demo
bun run lint
bun run test
bun run test:agent
bun run cf:dry-run
```

### License

MIT License. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
