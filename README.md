# Pulsar

基于 Cloudflare Workers、Durable Objects 与零依赖 Go 采集器的一体化服务器监控与公开状态页项目。融合五个可自由切换的字符与写意水墨主题，支持 Cloudflare Access 单点登录管理后台、双模式采集（开箱即用 HTTPS 推送与可选 Cloudflare Tunnel VPC 私有拉取），以及三网 TCP 与 UDP DNS 延迟探测。

[English Summary & Quick Start](#english)

---

## 核心特性

- **五主题场景自由切换**：内置幽灵（默认）、锦鲤、墨竹、红梅、苍松与收起共 6 项切换选项。联动专属浅深配色、动态图标、页脚署名与 Hero 右侧组件：
  - 幽灵：灰绿阴天与无月长夜配色，ASCII 幽灵鬼域场景与 3D 点阵地球仪。
  - 锦鲤：米白宣纸与暖炭墨配色，ASCII 游鱼池塘（支持点击水面投喂）与 3D 点阵地球仪。
  - 墨竹：宣纸松烟墨与朱砂角标，写意墨竹手卷与可选竖排题跋。
  - 红梅：宣纸松烟墨与朱砂角标，红梅寒江画景与全球平铺水墨舆图（支持点击地区印章筛选）。
  - 苍松：宣纸松烟墨与朱砂角标，绝壁迎客松画景与集群水位弧环、三网晴雨及高负荷列表。
- **开箱即用双模式采集**：
  - 推送模式（默认）：Fork 仓库即可零改配置部署，在管理后台添加服务器并复制一条安装命令，采集器通过 HTTPS 主动每秒上报实时速率与毫秒延迟，无需开放服务器入站端口，也不需要 Tunnel。
  - 拉取模式（可选）：在私有 Wrangler 配置中声明任意 `NODE_` 开头的 Workers VPC Service 绑定后，Worker 会自动发现并通过 Cloudflare Tunnel 私有拉取本机指标，无人观看时仅依赖 1 分钟 Cron 落盘，有人观看时按秒拉取至内存并推送。
- **极简 Go 静态采集器**：零外部依赖与零 Python 依赖，支持 Docker 优先（基于 `FROM scratch` 构建，只读文件系统，内存上限 32 MB）与硬化 systemd 回退，内含电信、联通、移动 TCP 与 UDP 53 DNS 延迟探测（后台缓存默认 30 秒，最低 5 秒）。
- **Cloudflare Access 集成登录后台**：公开首页、节点详情与安装脚本完全免登录；管理后台 `/admin` 与管理接口 `/api/admin/*` 由 Cloudflare Access 边缘拦截叠加 Worker 端 Web Crypto RS256 JWKS 验签双重保护。节点与主题设置持久化在 Durable Object SQLite 中。
- **三网延迟与双币折算**：支持卡片与表格双视图展示延迟色块、丢包率与按延迟排序；支持 CNY 与 USD 实时汇率折算月均支出与剩余价值（可在后台关闭外部汇率请求）。
- **精简界面与按需加载**：所有主题引擎、右侧可视化组件与管理后台均按需懒加载拆分；首页主数字展示今日上下行流量与累计总量，服务器详情页完整保留资源与延迟历史趋势图。工具链基于 Bun。

## 快速部署（Cloudflare Workers，推送模式）

仓库内的 `wrangler.jsonc` 已脱敏且开启 `keep_vars`，不包含任何个人域名、通道 ID 或密钥。

1. Fork 本仓库并在 Cloudflare Workers Builds 中连接该仓库。构建与部署命令：

```bash
bun run build
npx wrangler deploy
```

根目录填 `/`。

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

## 服务器安装与卸载

安装脚本由 Worker 动态注入当前访问域名，自动检测架构（`linux/amd64` 或 `linux/arm64`）并校验 SHA-256。

推送模式安装（令牌由管理后台生成，仅显示一次）：

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh -s -- --token <NODE_TOKEN>
```

可选参数：

| 参数 | 作用 |
| --- | --- |
| `--interval 1` | 设置推送间隔秒数（默认 1，最小 1） |
| `--mode systemd` | 强制使用 systemd 服务模式（默认 Docker 优先） |
| `--url https://status.example.com` | 手动指定站点地址 |
| `--uninstall` | 一键卸载容器、服务、二进制与配置目录 |

三网探测目标配置文件位于服务器 `/etc/pulsar-agent/probes.json`，修改后重启容器，或执行：

```bash
systemctl restart pulsar-agent
```

推送令牌以 `0600` 权限保存在 `/etc/pulsar-agent/agent.env` 中。安装完成后，运行中的采集器从该环境文件读取令牌；服务端仅保存其 SHA-256 哈希。

## 可选：Cloudflare Tunnel VPC 私有拉取模式

若希望服务器完全不保存上报地址与令牌，可参考 `wrangler.example.jsonc` 在你的私有部署配置中添加任意 `NODE_` 开头的 VPC Service 绑定（例如 `NODE_1`、`NODE_2`），指向各服务器 Tunnel 的 `127.0.0.1:9100`。服务器侧执行不带 `--token` 的安装命令即可启动只读本机 HTTP 监听模式：

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh
```

## 关于每秒实时采集与流量消耗

- 历史指标（用于详情页趋势图与延迟色块）始终按每 1 分钟写入一次 SQLite，符合 Cloudflare Cron 最小粒度并避免行写入费用激增。
- 推送模式下，采集器每秒读取本机 `/proc` 并通过 HTTPS 上报一次；服务端实时态仅更新在内存并广播给已连接浏览器，同一分钟内只落盘一次历史记录。若希望进一步节省服务器出站流量或 Cloudflare 请求数，可在安装命令中传入 `--interval 5` 或 `--interval 15`。
- 三网 TCP 与 UDP DNS 探测在采集器后台独立缓存执行（默认 30 秒，最低 5 秒），高频上报不会向运营商探测目标发送高频探测包。

## 作为原版 Monitor 主题使用

本项目的静态前端亦兼容原版 [Monitor](https://github.com/monitor-probe/monitor) 面板（[monitor-probe/monitor](https://github.com/monitor-probe/monitor)），可在面板「主题」页填入本仓库地址安装，或打包生成 `theme.tar.gz`：

```bash
bun run pack
```

## 本地开发（Bun 与 Go）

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

Pulsar is an all-in-one server monitor and public status page built on Cloudflare Workers, SQLite Durable Objects, and a zero-dependency Go collector. It ships with five switchable ASCII and Chinese ink-wash themes, Cloudflare Access SSO administration, dual-mode data collection (zero-config HTTPS push by default, plus optional private Cloudflare Tunnel VPC pull), and 3-carrier TCP / UDP DNS latency probing.

### Highlights

- **Five switchable themes**: Ghost (default), Koi Pond (interactive click-to-feed), Bamboo Scroll, Plum Ink Map (interactive region filtering), and Cliffside Pine (fleet resource gauges and carrier weather), plus a collapse option.
- **Zero-edit fork & deploy**: The repository `wrangler.jsonc` contains no personal domains, Tunnel/VPC IDs, or secrets, and sets `keep_vars` to true so you manage your domain and Cloudflare Access variables directly in the Cloudflare Dashboard.
- **Dual-mode collector**:
  - Push mode (default): Create a node in `/admin` and run the generated one-line curl installer. The static Go binary pushes live metrics outbound over HTTPS every second (configurable with `--interval`) with no inbound ports and no Tunnel required.
  - VPC pull mode (optional): Any `NODE_*` Workers VPC Service bindings added to your private Wrangler config are discovered dynamically and pulled over Cloudflare Tunnel.
- **Cloudflare Access SSO**: Public views remain open without login. `/admin` and `/api/admin/*` are protected by Cloudflare Access plus Worker-side Web Crypto RS256 JWKS verification. Node and theme settings persist in Durable Object SQLite (`site.config.ts` is used only as initial seed).
- **Minimal runtime footprint**: Docker-first `FROM scratch` container (read-only rootfs, cap-drop ALL, 32 MB memory cap, non-root user 65534) with automatic fallback to hardened systemd (`DynamicUser`, `ProtectSystem=strict`, `MemoryMax=32M`). Zero Python required.

### Quick Start (Push Mode)

1. Fork this repository and connect it to Cloudflare Workers Builds. Build and deploy with:

```bash
bun run build
npx wrangler deploy
```

2. Attach your custom domain in the Worker dashboard under Settings -> Domains & Routes.
3. Protect `/admin` and `/api/admin` with a self-hosted Cloudflare Access application using your identity provider (GitHub, Google, or OTP), then add two plain environment variables to the Worker:

| Variable | Meaning |
| --- | --- |
| `ACCESS_TEAM_DOMAIN` | Team domain, for example `https://your-team.cloudflareaccess.com` |
| `ACCESS_AUD` | Application Audience (AUD) tag of the Access application |

4. Sign in at `https://your-domain/admin`, add a node, and run the displayed one-line install command on your server:

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh -s -- --token <NODE_TOKEN>
```

### Use as an original Monitor theme

The static frontend is also compatible with the original [Monitor](https://github.com/monitor-probe/monitor) panel ([monitor-probe/monitor](https://github.com/monitor-probe/monitor)). Install it from the panel Themes page with this repository URL, or pack a `theme.tar.gz`:

```bash
bun run pack
```

### Local Development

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
