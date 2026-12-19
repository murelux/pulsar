# Pulsar

基于 Cloudflare Workers、Durable Objects 与零依赖 Go 采集器的一体化服务器监控与公开状态页项目。融合五个可自由切换的字符与写意水墨主题，支持 Cloudflare Access 单点登录管理后台、双模式采集（开箱即用 HTTPS 推送与可选 Cloudflare Tunnel VPC 私有拉取）、后台统一下发的多地区 TCP 延迟探测，以及搬瓦工（KiwiVM）流量同步。

[English Summary & Quick Start](#english)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/murelux/pulsar)

---

## 快速部署（Cloudflare Workers，推送模式）

仓库内的 `wrangler.jsonc` 已脱敏且开启 `keep_vars`，不包含任何个人域名、通道 ID 或密钥。

也可以点击上方的 **Deploy to Cloudflare**，按页面提示把本仓库克隆到你的 GitHub / GitLab 并自动部署。仓库需保持公开。部署完成后，仍需绑定自定义域名，并配置 Cloudflare Access 与下面两项变量。

本项目用 **Bun** 安装依赖并构建前端与 Worker，用 **Wrangler** 部署到 Cloudflare。Workers Builds 看到仓库里的 `bun.lock` 后，会自动用 Bun 安装依赖，一般不必再手写 `bun install`。

| 设置项 | 填写 | 说明 |
| --- | --- | --- |
| 构建命令 | `bun run build` | 用 Bun 做类型检查并打包。构建环境需要 Bun。 |
| 部署命令 | `npx wrangler deploy` | Workers Builds 的默认部署命令。`npx` 来自 Node.js，用来运行本仓库 `package.json` 中的 Wrangler。 |
| 根目录 | `/` | 在仓库根目录执行上述命令。 |

本地部署时，也可以把部署命令写成 `bunx wrangler deploy`。`bunx` 与 `npx` 都会调用项目内已安装的 Wrangler，效果相同。

1. 手动部署时，Fork 本仓库并在 Cloudflare Workers Builds 中连接该仓库，按上表填写构建命令、部署命令和根目录。
2. 在 Cloudflare Worker 控制台为项目绑定你的自定义域名（Settings -> Domains & Routes）。
3. 配置 Cloudflare Access 登录保护（推荐，用于启用 `/admin` 在线编辑）：
   - 在 Cloudflare Zero Trust -> Access -> Applications 中新建 Self-hosted 应用，保护路径填写你的域名下的 `/admin` 与 `/api/admin`。
   - 启用你的身份源（如 GitHub、Google 或一次性邮件验证码）并绑定 Allow 策略。
   - 在 Worker 控制台环境变量（Settings -> Variables and Secrets）添加两项普通变量：

| 变量 | 含义 |
| --- | --- |
| `ACCESS_TEAM_DOMAIN` | 团队域名，例如 `https://your-team.cloudflareaccess.com` |
| `ACCESS_AUD` | 新建 Access 应用的 Application Audience (AUD) 标签 |

4. 打开 `https://你的域名/admin` 完成登录，点击「新增节点」，复制生成的一键安装命令到目标服务器执行。

## 服务器安装、升级与卸载

安装脚本由 Worker 动态注入当前访问域名，自动检测架构（`linux/amd64` 或 `linux/arm64`）并校验 SHA-256。

推送模式安装（交互式隐藏输入令牌，不进命令历史）：

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh
```

执行后提示 `Enter node token (leave empty for pull mode):` 时粘贴后台「复制令牌」拿到的令牌并回车即可。自动化/非交互环境也可通过 `--token-stdin` 传入：

```bash
curl -fsSL https://status.example.com/install.sh -o /tmp/pulsar-install.sh && printf '%s' '<NODE_TOKEN>' | sudo sh /tmp/pulsar-install.sh --token-stdin; rm -f /tmp/pulsar-install.sh
```

升级已有采集器（自动读取并保留 `/etc/pulsar-agent/agent.env` 中的令牌与现有配置，无需重置）：

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh
```

也可显式传入 `--upgrade`（未检测到已有配置时会报错退出，避免误装成拉取模式）：

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh -s -- --upgrade
```

> 仅在采集器（`agent/`）本身发布新版本时才需执行上述升级命令；升级至 `v1.2.2` 后，在后台修改探测地区、目标地址、上报间隔或探测间隔均会自动热更新，无需登录服务器。

可选参数：

| 参数 | 作用 |
| --- | --- |
| `--upgrade` | 原地升级已有安装并保留原令牌与配置（无参数运行且检测到 `agent.env` 时也会自动触发） |
| `--interval 15` | 设置初始推送间隔秒数（默认 15，最小 1；后台配置下发后以服务端为准） |
| `--token-stdin` | 从标准输入读取令牌，避免令牌进入命令历史或进程参数 |
| `--mode systemd` | 强制使用 systemd 服务模式（默认 Docker 优先） |
| `--url https://status.example.com` | 手动指定站点地址 |
| `--uninstall` | 一键卸载容器、服务、二进制与配置目录 |

离线回退探测文件位于服务器 `/etc/pulsar-agent/probes.json`，推送模式连上服务端后由 `/admin` 中的「探测地区」统一覆盖。推送令牌以 `0600` 权限保存在 `/etc/pulsar-agent/agent.env` 中，服务端仅保存其 SHA-256 哈希。

### Debian / Ubuntu APT 源安装与随系统升级

`pulsar-agent` 支持通过 GitHub Pages 托管的签名 APT 源安装（systemd 模式），配置一次后即可随 `apt update && apt upgrade` 自动升级：

```bash
curl -fsSL https://murelux.github.io/pulsar/pulsar-archive-keyring.gpg | sudo tee /usr/share/keyrings/pulsar-archive-keyring.gpg >/dev/null
echo "deb [signed-by=/usr/share/keyrings/pulsar-archive-keyring.gpg] https://murelux.github.io/pulsar stable main" | sudo tee /etc/apt/sources.list.d/pulsar.list >/dev/null
sudo apt update && sudo apt install -y pulsar-agent
```

首次安装后写入 `/etc/pulsar-agent/agent.env`（权限 `0600`）并启动服务：

```bash
sudo install -m 0600 /dev/null /etc/pulsar-agent/agent.env
sudo tee /etc/pulsar-agent/agent.env >/dev/null <<'EOF'
PULSAR_PUSH_URL=https://status.example.com/api/report
PULSAR_TOKEN=<NODE_TOKEN>
PULSAR_INTERVAL=15
EOF
sudo systemctl enable --now pulsar-agent
```

> 后续执行 `sudo apt update && sudo apt upgrade` 升级 `pulsar-agent` 时会自动重启服务并完整保留 `agent.env` 与 `probes.json`。

## 可选：Cloudflare Tunnel VPC 私有拉取模式

若希望服务器完全不保存上报地址与令牌，可参考 `wrangler.example.jsonc` 在你的私有部署配置中添加任意 `NODE_` 开头的 VPC Service 绑定（例如 `NODE_1`、`NODE_2`），指向各服务器 Tunnel 的 `127.0.0.1:9100`。服务器侧执行不带令牌的安装命令即可启动只读本机 HTTP 监听模式：

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh
```

## 核心特性

- **五主题场景自由切换**：内置幽灵（默认）、锦鲤、墨竹、红梅、苍松与收起共 6 项切换选项，联动专属浅深配色、动态图标与页脚署名（苍松右侧附集群水位弧环、三网晴雨与高负荷列表）。
- **开箱即用双模式采集**：
  - 推送模式（默认）：Fork 仓库即可零改配置部署，在管理后台添加服务器并复制一条安装命令，采集器通过 HTTPS 主动上报实时指标与毫秒延迟（默认 **15 秒**，后台可调），无需开放服务器入站端口，也不需要 Tunnel。
  - 拉取模式（可选）：在私有 Wrangler 配置中声明任意 `NODE_` 开头的 Workers VPC Service 绑定后，Worker 会自动发现并通过 Cloudflare Tunnel 私有拉取本机指标，无人观看时仅依赖 1 分钟 Cron 落盘，有人观看时按秒拉取至内存并推送。
- **极简 Go 静态采集器（`v1.2.2`）**：零外部依赖与零 Python 依赖，支持 Docker 优先（基于 `FROM scratch` 构建，只读文件系统，内存上限 32 MB）与硬化 systemd 回退；仅做高精度 TCP 握手探测（计时外解析 IPv4 并缓存 5 分钟、握手完成即停表、连测 3 次取中位数、限 4 路并发），且仅在产生新一轮探测结果时随上报携带延迟数组。
- **后台集中配置与自动保存**：顺序为「全局配置 → 服务器 → 探测地区」，全局配置与探测地区改动后自动保存；支持多地区（最多 24 个地区 / 48 条 TCP 目标）、上报间隔与探测间隔统一下发，`v1.2.0+` 采集器上报时自动内存热更新（无需重启或重跑脚本）。
- **Cloudflare Access 集成登录后台**：公开首页、节点详情与安装脚本完全免登录；管理后台 `/admin` 与管理接口 `/api/admin/*` 由 Cloudflare Access 边缘拦截叠加 Worker 端 Web Crypto RS256 JWKS 验签双重保护。节点与主题设置持久化在 Durable Object SQLite 中，支持可选搬瓦工 KiwiVM API 真实流量同步。
- **延迟可视化与多币折算**：首页按 `地区 + 协议` 展示延迟色块并按低延迟排序；详情页提供运营商单选、纯地区名图例、削峰开关与 5 列 `ms 排序` 网格；支持 `CNY / USD / GBP / EUR / JPY` 任意组合为主要货币与对比货币实时汇率折算（可在后台关闭外部汇率请求）。
- **精简界面与按需加载**：所有主题引擎、状态面板与管理后台均按需懒加载拆分；首页主数字展示今日上下行流量与累计总量，服务器详情页完整保留资源与延迟历史趋势图。工具链基于 Bun。

## 关于采集间隔与流量消耗

- 历史指标（用于详情页趋势图与延迟色块）按每 1 分钟聚合写入 SQLite，符合 Cloudflare Cron 最小粒度并控制写入量。
- 推送模式默认**每 15 秒上报一次**、**每 60 秒执行一次 TCP 握手探测**（均可在 `/admin`「探测地区」中随时调整并自动热更新），且仅在产生新一轮探测结果时随上报携带延迟数组。
- 以 4 个地区（12 条 TCP 目标）为例，单台 VPS 每月总流量与 Worker 请求数均低于每秒上报、每 30 秒探测的方案，Cloudflare Workers 免费版也能支撑多台节点。

## 作为原版 Monitor 主题使用

本项目的静态前端亦兼容原版 [Monitor](https://github.com/monitor-probe/monitor) 面板，可在面板「主题」页填入本仓库地址安装，或打包生成 `theme.tar.gz`：

```bash
bun run pack
```

## 本地开发（Bun 与 Go）

本地开发需要安装 [Bun](https://bun.sh)。Go 采集器测试还需要本机 Go 环境。

- 安装依赖、本地模拟预览（内置 30 个模拟节点）、静态检查与测试：

```bash
bun install
bun run demo
bun run lint
bun run test
bun run test:agent
```

- 构建与 Cloudflare 干跑校验、生成 Worker 类型：

```bash
bun run cf:dry-run
bun run cf:types
```

## 安全说明

| 路径 | 方法 | 访问控制 | 约束 |
| --- | --- | --- | --- |
| `/api/nodes` | `GET` / `HEAD` | 公开只读 | 非只读方法返回 405；不返回 `hostname`、`remark`、`token_hash`、`vpc_binding` |
| `/api/nodes/{id}/metrics` | `GET` / `HEAD` | 公开只读 | 同上 |
| `/api/themes/inkpond/config` | `GET` / `HEAD` | 公开只读 | 同上 |
| `/api/ws` | WebSocket | 公开只读 | 同上 |
| `/api/report` | `POST` | 节点 Bearer 令牌 | SHA-256 + 常量时间比对；请求体最大 64 KB |
| `/admin`、`/api/admin/*` | 管理操作 | Cloudflare Access JWT | 校验 RS256、`iss`、`aud`、`exp`、`nbf` 与邮箱；未配置 `ACCESS_TEAM_DOMAIN` 或 `ACCESS_AUD` 时拒绝 |
| `/install.sh` | `GET` | 公开 | 动态注入当前访问域名 |

采集器运行时硬化：

- Docker 模式：只读挂载宿主机 `/proc`、`/` 与系统 CA 证书目录，启用 `--read-only`、`--cap-drop ALL`、`no-new-privileges`、32 MB 内存限制与非 root 用户 `65534:65534`。
- systemd 模式：启用 `DynamicUser`、`ProtectSystem=strict` 与 `MemoryMax=32M`。

## 许可与致谢

本项目基于 MIT 协议开源，详见 [LICENSE](LICENSE)，第三方声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

- 原版监控面板：[monitor-probe/monitor](https://github.com/monitor-probe/monitor)
- 上游主题与锦鲤池塘引擎：[monitor-theme-Glyphscape](https://github.com/Ethan2258/monitor-theme-Glyphscape)
- 岁寒三友水墨三境：[monitor-winter-trio](https://github.com/52Lxcloud/monitor-winter-trio)
- 幽灵鬼域引擎：[ascii-ghost](https://github.com/Ethan2258/ascii-ghost)
- 版式与基础架构：[monitor-theme-default](https://github.com/monitor-probe/monitor-theme-default)

---

<a id="english"></a>

## English

Pulsar is an all-in-one server monitor and public status page built on Cloudflare Workers, SQLite Durable Objects, and a zero-dependency Go collector. It ships with five switchable ASCII and Chinese ink-wash themes, Cloudflare Access SSO administration, dual-mode data collection (zero-config HTTPS push by default, plus optional private Cloudflare Tunnel VPC pull), centralized multi-region TCP latency probing, and optional BandwagonHost (KiwiVM) traffic sync.

### Quick Start (Push Mode)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/murelux/pulsar)

You can also click **Deploy to Cloudflare** to clone this public repository into your GitHub / GitLab account and deploy it. After deploy, still attach a custom domain and configure Cloudflare Access plus the two variables below.

This project uses **Bun** to install dependencies and build the frontend and Worker, and **Wrangler** to deploy to Cloudflare. Workers Builds detects `bun.lock` and installs dependencies with Bun automatically.

| Setting | Value | Meaning |
| --- | --- | --- |
| Build command | `bun run build` | Type-check and bundle with Bun. The build environment needs Bun. |
| Deploy command | `npx wrangler deploy` | Default Workers Builds deploy command. `npx` comes from Node.js and runs the Wrangler version in this repository's `package.json`. |
| Root directory | `/` | Run the commands from the repository root. |

For a local deploy you can also use `bunx wrangler deploy`. Both `bunx` and `npx` invoke the Wrangler already installed in the project.

1. For a manual deploy, fork this repository and connect it to Cloudflare Workers Builds. Fill in the build command, deploy command, and root directory from the table above.
2. Attach your custom domain in the Worker dashboard under Settings -> Domains & Routes.
3. Protect `/admin` and `/api/admin` with a self-hosted Cloudflare Access application using your identity provider (GitHub, Google, or OTP), then add two plain environment variables to the Worker:

| Variable | Meaning |
| --- | --- |
| `ACCESS_TEAM_DOMAIN` | Team domain, for example `https://your-team.cloudflareaccess.com` |
| `ACCESS_AUD` | Application Audience (AUD) tag of the Access application |

4. Sign in at `https://your-domain/admin`, add a node, run the short install command, and paste the copied token when prompted (hidden input, stays out of shell history):

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh
```

For non-interactive automation, pass the token with `--token-stdin`.

To upgrade an existing agent in place (automatically preserves token and settings from `/etc/pulsar-agent/agent.env`):

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh -s -- --upgrade
```

Running `curl -fsSL https://status.example.com/install.sh | sudo sh` on an already-installed host also detects `agent.env` and upgrades in place. Re-running the script is only needed when upgrading the `agent/` binary itself; changes to probe regions, targets, report interval, or probe interval in `/admin` hot-reload automatically.

### Highlights

- **Five switchable themes**: Ghost (default), Koi Pond (interactive click-to-feed), Bamboo Scroll, Plum Blossom, and Cliffside Pine (fleet resource gauges and carrier weather), plus a collapse option.
- **Zero-edit fork & deploy**: The repository `wrangler.jsonc` contains no personal domains, Tunnel/VPC IDs, or secrets, and sets `keep_vars` to true so you manage your domain and Cloudflare Access variables directly in the Cloudflare Dashboard.
- **Dual-mode collector (`v1.2.2`)**:
  - Push mode (default): Create a node in `/admin` and run the generated one-line curl installer. The static Go binary pushes metrics outbound over HTTPS (default **15s**, configurable in `/admin`) and runs TCP handshake probes (default **60s**, IPv4 DNS resolved & cached outside timing, 3-sample median, 4-worker concurrency limit, delta-reported only when a new probe round completes).
  - VPC pull mode (optional): Any `NODE_*` Workers VPC Service bindings added to your private Wrangler config are discovered dynamically and pulled over Cloudflare Tunnel.
- **Auto-saved admin & hot-reload probes**: Manage global display settings (including any `CNY / USD / GBP / EUR / JPY` primary & comparison currency pair), servers, and up to 24 probe regions (48 TCP targets) with auto-save in `/admin`. Agents on `v1.2.0+` hot-reload probe targets and intervals automatically without restarting or re-running install scripts.
- **Cloudflare Access SSO**: Public views remain open without login. `/admin` and `/api/admin/*` are protected by Cloudflare Access plus Worker-side Web Crypto RS256 JWKS verification. Node and theme settings persist in Durable Object SQLite (`site.config.ts` is used only as initial seed).
- **Minimal runtime footprint**: Docker-first `FROM scratch` container (read-only rootfs, cap-drop ALL, 32 MB memory cap, non-root user 65534) with automatic fallback to hardened systemd (`DynamicUser`, `ProtectSystem=strict`, `MemoryMax=32M`). Zero Python required.

### Use as an original Monitor theme

The static frontend is also compatible with the original [Monitor](https://github.com/monitor-probe/monitor) panel. Install it from the panel Themes page with this repository URL, or pack a `theme.tar.gz`:

```bash
bun run pack
```

### Local Development

Local development needs [Bun](https://bun.sh). Agent tests also need a local Go toolchain.

```bash
bun install
bun run demo
bun run lint
bun run test
bun run test:agent
bun run cf:dry-run
```

### Security

| Path | Method | Access | Constraint |
| --- | --- | --- | --- |
| `/api/nodes` | `GET` / `HEAD` | Public read-only | Non-read methods return 405; `hostname`, `remark`, `token_hash`, and `vpc_binding` are omitted |
| `/api/nodes/{id}/metrics` | `GET` / `HEAD` | Public read-only | Same as above |
| `/api/themes/inkpond/config` | `GET` / `HEAD` | Public read-only | Same as above |
| `/api/ws` | WebSocket | Public read-only | Same as above |
| `/api/report` | `POST` | Node Bearer token | SHA-256 + constant-time compare; body limited to 64 KB |
| `/admin`, `/api/admin/*` | Admin operations | Cloudflare Access JWT | Verifies RS256, `iss`, `aud`, `exp`, `nbf`, and email; denies access when `ACCESS_TEAM_DOMAIN` or `ACCESS_AUD` is unset |
| `/install.sh` | `GET` | Public | Injects the current request origin |

### License

MIT License. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Original panel: [monitor-probe/monitor](https://github.com/monitor-probe/monitor).
