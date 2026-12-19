# Pulsar

基於 **Cloudflare Workers**、**Durable Objects（SQLite）** 與 **零依賴 Go 採集器（`v1.2.2`）** 的一體化伺服器監控與公開狀態頁。內建五個可切換的字元與寫意水墨主題，支援 Cloudflare Access 單一登入後台、自動儲存的全域設定、多地區 TCP 延遲探測下發與熱更新、GPG 簽章 Debian/Ubuntu APT 來源隨系統升級，以及選用的搬瓦工（KiwiVM）流量同步。

> 前端主題視覺與部分基礎元件沿用 MIT 開源上游（詳見 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）；後端、資料儲存、Go 採集器與管理後台皆為本專案獨立實作。

[English](README.md) | [简体中文](README.zh-CN.md) | **繁體中文** | [日本語](README.ja.md) | [한국어](README.ko.md)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/murelux/pulsar)

---

## 核心特色

- **五主題自由切換**：幽靈（預設）、錦鯉（點擊水面投餵）、墨竹、紅梅、蒼松（右側含叢集水位弧環、三網晴雨與高負載清單），以及收合背景選項。
- **開箱即用雙模式採集**：
  - **推送模式（預設）**：在後台新增節點後執行一行短指令，透過互動式隱藏輸入權杖即可經由 HTTPS 主動上報（預設 **15 秒**），無須開放連入埠或設定 Tunnel。
  - **VPC 拉取模式（選用）**：於私有 Wrangler 設定中加入任意 `NODE_*` Workers VPC Service 綁定，Worker 會自動偵測並透過 Cloudflare Tunnel 私有拉取。
- **輕量高精度 Go 採集器（`v1.2.2`）**：零外部相依與零 Python 相依，支援 **Docker 優先**（`FROM scratch`、唯讀根檔案系統、`cap-drop ALL`、32 MB 記憶體上限、非 root `65534:65534`）、**強化版 systemd 備援**與 **簽章 APT 來源**。
  - 僅執行 TCP 交握探測：先於計時外解析 IPv4 並快取 5 分鐘，交握完成即停錶、連測 3 次取中位數、限制 4 路並行。
  - 僅於產生新一輪探測結果時隨上報夾帶延遲陣列，降低流量與請求成本。
- **集中式後台與自動儲存**：管理頁順序為 **全域設定 → 伺服器 → 探測地區**。全域設定與探測地區變更後 500 ms 自動儲存；支援最多 **24 個地區 / 48 條 TCP 目標**、上報間隔（預設 **15 秒**）與探測間隔（預設 **60 秒**）統一下發，`v1.2.0+` 採集器會自動記憶體熱更新。
- **多幣別與搬瓦工流量同步**：主要貨幣與對比貨幣皆支援 `CNY / USD / GBP / EUR / JPY` 任意組合（瀏覽器端每日取得 3 個公開匯率來源，可關閉）；支援透過搬瓦工 KiwiVM API 定期同步真實帳單流量與計費倍率。
- **延遲視覺化**：首頁顯示 `地區 + 協定` 延遲色塊並依低延遲排序；詳情頁提供 `電信 / 聯通 / 移動` 單選、純地區名稱圖例、`削峰` 勾選與 5 欄 `ms 排序` 網格。

---

## 快速部署（Cloudflare Workers）

專案內的 `wrangler.jsonc` 已去識別化並開啟 `keep_vars`，不含任何個人網域、通道 ID 或金鑰。

點擊上方 **Deploy to Cloudflare**（專案須保持公開），或 Fork 後連接 **Cloudflare Workers Builds**：

| 設定項目 | 填寫內容 | 說明 |
| --- | --- | --- |
| Build command | `bun run build` | 型別檢查並打包前端與 Worker（需要 Bun） |
| Deploy command | `npx wrangler deploy` | 部署至 Cloudflare（本機亦可使用 `bunx wrangler deploy`） |
| Root directory | `/` | 於專案根目錄執行 |

1. 在 Cloudflare Worker 主控台綁定自訂網域（`Settings -> Domains & Routes`）。
2. 在 **Cloudflare Zero Trust -> Access -> Applications** 建立 Self-hosted 應用程式保護 `/admin` 與 `/api/admin`，並在 Worker `Settings -> Variables and Secrets` 新增：

| 變數 | 說明 |
| --- | --- |
| `ACCESS_TEAM_DOMAIN` | 團隊網域，例如 `https://your-team.cloudflareaccess.com` |
| `ACCESS_AUD` | 該 Access 應用程式的 Application Audience (AUD) 標籤 |

3. 開啟 `https://你的網域/admin` 登入，在「伺服器」區塊點選「新增節點」，儲存後即可取得安裝指令與一次性權杖。

---

## 伺服器安裝、升級與移除

### 方式一：一行腳本（推薦，Docker 優先 / systemd 備援）

腳本由 Worker 動態注入目前網域，自動偵測 `linux/amd64` 或 `linux/arm64` 並驗證 SHA-256。**安裝與升級使用同一行短指令**：

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh
```

- **首次安裝**：提示 `Enter node token (leave empty for pull mode):` 時，貼上後台「複製權杖」取得的權杖並按 Enter（經 `/dev/tty` 隱藏輸入，不寫入指令歷史或 `ps` 參數）。留空按 Enter 則為拉取模式。
- **原地升級**：若偵測到 `/etc/pulsar-agent/agent.env`，會自動保留原權杖與設定並原地升級（亦可明確加上 `-s -- --upgrade`，找不到舊設定時會直接報錯結束）。
- **日常修改設定無須重跑腳本**：升級至 `v1.2.2` 後，後台調整探測地區、目標位址、上報間隔與探測間隔皆會自動熱更新。

常用參數：

| 參數 | 作用 |
| --- | --- |
| `--upgrade` | 強制原地升級，保留原權杖與設定 |
| `--token-stdin` | 自標準輸入讀取權杖，適合自動化部署 |
| `--interval 15` | 初始上報間隔秒數（預設 15，下發後以後台設定為準） |
| `--mode systemd` | 強制使用 systemd 服務模式 |
| `--url https://status.example.com` | 手動指定站點位址 |
| `--uninstall` | 移除容器/服務、執行檔與 `/etc/pulsar-agent` |

### 方式二：Debian / Ubuntu 簽章 APT 來源（隨 `apt upgrade` 自動升級）

託管於 GitHub Pages（`https://murelux.github.io/pulsar/`），由 GitHub Actions 於 `agent/` 變更或建立 `v*` 標籤時自動建置並以 GPG 簽章（`4096-bit RSA`，公鑰指紋 `6A81 9355 AB20 13A2 4E00 3BD8 7189 B21D 8EAE 2A4C`）。

```bash
curl -fsSL https://murelux.github.io/pulsar/pulsar-archive-keyring.gpg | sudo tee /usr/share/keyrings/pulsar-archive-keyring.gpg >/dev/null
echo "deb [signed-by=/usr/share/keyrings/pulsar-archive-keyring.gpg] https://murelux.github.io/pulsar stable main" | sudo tee /etc/apt/sources.list.d/pulsar.list >/dev/null
sudo apt update && sudo apt install -y pulsar-agent
```

首次安裝後建立 `/etc/pulsar-agent/agent.env`（`0600` 權限）並啟動服務：

```bash
sudo install -m 0600 /dev/null /etc/pulsar-agent/agent.env
sudo tee /etc/pulsar-agent/agent.env >/dev/null <<'EOF'
PULSAR_PUSH_URL=https://status.example.com/api/report
PULSAR_TOKEN=<NODE_TOKEN>
PULSAR_INTERVAL=15
EOF
sudo systemctl enable --now pulsar-agent
```

後續執行 `sudo apt update && sudo apt upgrade` 時會自動驗證簽章、更新執行檔並重啟 `pulsar-agent.service`，完整保留 `agent.env` 與 `probes.json`。

### 選用：Cloudflare Tunnel VPC 私有拉取模式

參考 `wrangler.example.jsonc` 於私有設定加入任意 `NODE_*` VPC Service 綁定（指向各節點 Tunnel 的 `127.0.0.1:9100`），安裝時權杖留空（或加上 `-s -- --listen 127.0.0.1:9100`）即可啟動唯讀本機 HTTP 監聽。

---

## 採集間隔與開銷

- 歷史趨勢以 **1 分鐘**聚合寫入 Durable Object SQLite，符合 Cloudflare Cron 最小粒度。
- 推送模式預設 **15 秒上報一次**、**60 秒探測一次**，新探測結果僅隨上報傳送一次；相較每秒上報與 30 秒探測可大幅節省請求數與流量，Cloudflare Workers 免費方案亦可支撐多台節點。

---

## 作為原版 Monitor 主題使用

前端建置產物亦相容原版 [Monitor](https://github.com/monitor-probe/monitor) 面板，可於「主題」頁填入專案網址安裝，或打包產生 `theme.tar.gz`：

```bash
bun run pack
```

---

## 本機開發

需要 [Bun](https://bun.sh)；執行採集器測試需安裝 Go。

```bash
bun install
bun run demo         # 啟動內建 30 個模擬節點的本機預覽
bun run lint         # oxlint
bun run test         # 前端與 Worker 單元測試
bun run test:agent   # Go 採集器測試
bun run cf:dry-run   # Worker 建置與乾跑驗證
bun run cf:types     # 產生 Worker 型別
```

---

## 安全與隔離

| 路徑 | 方法 | 存取控制 | 說明 |
| --- | --- | --- | --- |
| `/api/nodes` | `GET` / `HEAD` | 公開唯讀 | 非唯讀回傳 405；移除 `hostname`、`remark`、`token_hash`、`vpc_binding`、`provider*` |
| `/api/nodes/{id}/metrics` | `GET` / `HEAD` | 公開唯讀 | 同上；僅回傳 TCP 延遲資料 |
| `/api/themes/inkpond/config` | `GET` / `HEAD` | 公開唯讀 | 公開主題設定 |
| `/api/ws` | WebSocket | 公開唯讀 | 即時指標廣播 |
| `/api/report` | `POST` | 節點 Bearer 權杖 | SHA-256 + 常數時間比對；上限 64 KB；僅於 `x-probes-version` 變更時下發設定 |
| `/admin`、`/api/admin/*` | 管理操作 | Cloudflare Access JWT | 驗證 RS256、`iss`、`aud`、`exp`、`nbf` 與電子郵件；KiwiVM `api_key` 不回傳明文 |
| `/install.sh` | `GET` | 公開 | 動態注入目前網域 |

採集器強化：
- **Docker 模式**：`FROM scratch`、`--read-only`、`--cap-drop ALL`、`no-new-privileges`、32 MB 記憶體上限、UID/GID `65534:65534`，不掛載 Docker socket。
- **systemd 模式**：`DynamicUser=yes`、`ProtectSystem=strict`、`ProtectHome=yes`、`PrivateTmp=yes`、`MemoryMax=32M`、`TasksMax=32`。

---

## 授權與致謝

MIT License，詳見 [LICENSE](LICENSE)；第三方聲明見 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

- [monitor-probe/monitor](https://github.com/monitor-probe/monitor) / [monitor-theme-default](https://github.com/monitor-probe/monitor-theme-default)
- [monitor-theme-Glyphscape](https://github.com/Ethan2258/monitor-theme-Glyphscape)
- [monitor-winter-trio](https://github.com/52Lxcloud/monitor-winter-trio)
- [ascii-ghost](https://github.com/Ethan2258/ascii-ghost)
