# Pulsar

**Cloudflare Workers**、**Durable Objects（SQLite）**、および**依存ゼロの Go コレクター（`v1.2.2`）**で構築されたサーバー監視・公開ステータスページです。切り替え可能な 5 つの ASCII／水墨画テーマ、Cloudflare Access SSO 管理画面、自動保存・集中配信されるマルチリージョン TCP レイテンシ計測、GPG 署名付き Debian/Ubuntu APT リポジトリ、および任意の BandwagonHost（KiwiVM）トラフィック同期に対応しています。

> フロントエンドのテーマ表現と一部基本コンポーネントは MIT ライセンスの上流プロジェクトに基づいています（[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 参照）。Worker バックエンド、Durable Object ストレージ、Go エージェント、管理画面は本リポジトリの独自実装です。

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | **日本語** | [한국어](README.ko.md)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/murelux/pulsar)

---

## 主な機能

- **5 つのテーマ切り替え**：幽霊（既定）、錦鯉（水面クリックで給餌）、墨竹、紅梅、蒼松（右側にクラスタ使用率リング・回線状況・高負荷一覧を表示）、および背景非表示。
- **デュアルモード収集**：
  - **プッシュモード（既定）**：管理画面でノードを追加し、サーバー上で短いコマンドを 1 行実行して非表示プロンプトにトークンを入力するだけで HTTPS 送信（既定 **15 秒**）。インバウンドポートや Tunnel は不要です。
  - **VPC プルモード（任意）**：プライベートな Wrangler 設定に `NODE_*` の Workers VPC Service バインディングを追加すると、Worker が自動検出し Cloudflare Tunnel 経由で取得します。
- **軽量・高精度 Go コレクター（`v1.2.2`）**：外部依存ゼロ・Python 不要。**Docker 優先**（`FROM scratch`、読み取り専用 rootfs、`cap-drop ALL`、メモリ上限 32 MB、非 root `65534:65534`）、**systemd フォールバック**、および **署名付き APT リポジトリ**に対応。
  - TCP ハンドシェイクのみ計測：計測外で IPv4 を事前解決し 5 分間キャッシュ、`close()` 前に計測停止、3 回計測の中央値を採用、同時実行数を 4 に制限。
  - 新しい計測ラウンド完了時のみレイテンシ配列を同梱し、通信量とリクエスト数を削減。
- **自動保存の集中管理画面（`/admin`）**：構成順は **全体設定 → サーバー → 計測リージョン**。全体設定と計測リージョンは変更後 500 ms で自動保存。最大 **24 リージョン / 48 TCP ターゲット**、送信間隔（既定 **15 秒**）、計測間隔（既定 **60 秒**）を一元配信し、`v1.2.0+` エージェントは再起動不要でメモリ上にホットリロードします。
- **複数通貨 & KiwiVM 同期**：主通貨・比較通貨とも `CNY / USD / GBP / EUR / JPY` から自由に組み合わせ可能（ブラウザから 3 つの公開レート API を日次取得、無効化可）。BandwagonHost KiwiVM API による実請求トラフィックと倍率の同期にも対応。
- **レイテンシ表示**：トップカードは `リージョン + プロトコル` 形式で低遅延順に並べ替え、詳細ページではキャリア単一選択、リージョン名のみの凡例、スパイク平滑化チェックボックス、5 列の `ms` ランキンググリッドを提供します。

---

## クイックデプロイ（Cloudflare Workers）

`wrangler.jsonc` は `keep_vars: true` で匿名化されており、個人ドメイン・Tunnel ID・シークレットは含まれていません。

上の **Deploy to Cloudflare** をクリックするか（リポジトリを公開状態にしてください）、Fork して **Cloudflare Workers Builds** に接続します：

| 項目 | 値 | 説明 |
| --- | --- | --- |
| Build command | `bun run build` | 型チェックとフロントエンド／Worker のビルド（Bun 必須） |
| Deploy command | `npx wrangler deploy` | Cloudflare へデプロイ（ローカルでは `bunx wrangler deploy` も可） |
| Root directory | `/` | リポジトリルートで実行 |

1. Worker の `Settings -> Domains & Routes` でカスタムドメインを割り当てます。
2. **Cloudflare Zero Trust -> Access -> Applications** で `/admin` と `/api/admin` を保護する Self-hosted アプリを作成し、Worker の `Settings -> Variables and Secrets` に以下を追加します：

| 変数 | 説明 |
| --- | --- |
| `ACCESS_TEAM_DOMAIN` | チームドメイン（例: `https://your-team.cloudflareaccess.com`） |
| `ACCESS_AUD` | 作成した Access アプリの Application Audience (AUD) タグ |

3. `https://your-domain/admin` にログインし、ノードを追加してインストールコマンドとワンタイムトークンを取得します。

---

## コレクターのインストール・更新・削除

### 方法 1：ワンライナースクリプト（推奨、Docker 優先 / systemd フォールバック）

Worker が現在のドメインを動的に注入し、`linux/amd64` または `linux/arm64` を自動判定して SHA-256 を検証します。**新規インストールも更新も同じ 1 行コマンドです**：

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh
```

- **初回インストール**：`Enter node token (leave empty for pull mode):` が表示されたら、管理画面の「トークンをコピー」で取得したトークンを貼り付けて Enter を押します（`/dev/tty` 経由の非表示入力のため履歴や `ps` に残りません）。空のまま Enter でプルモードになります。
- **インプレース更新**：`/etc/pulsar-agent/agent.env` が存在する場合は既存トークンと設定を保持して更新します（`-s -- --upgrade` の明示指定も可能）。
- **設定変更時の再実行は不要**：`v1.2.2` へ更新後は、管理画面でのリージョン・ターゲット・送信間隔・計測間隔の変更が自動でホットリロードされます。

主なオプション：

| オプション | 内容 |
| --- | --- |
| `--upgrade` | 既存トークンと設定を保持したまま明示的に更新 |
| `--token-stdin` | 非対話オートメーション向けに標準入力からトークンを受信 |
| `--interval 15` | 初期送信間隔（秒、既定 15、配信後はサーバー設定を優先） |
| `--mode systemd` | systemd サービスモードを強制 |
| `--url https://status.example.com` | 接続先ドメインを手動指定 |
| `--uninstall` | コンテナ／サービス、バイナリ、`/etc/pulsar-agent` を削除 |

### 方法 2：署名付き Debian / Ubuntu APT リポジトリ（`apt upgrade` 連動）

GitHub Pages（`https://murelux.github.io/pulsar/`）でホストされ、GitHub Actions が `agent/` の変更または `v*` タグ時に自動ビルド・GPG 署名します（`4096-bit RSA`、フィンガープリント `6A81 9355 AB20 13A2 4E00 3BD8 7189 B21D 8EAE 2A4C`）。

```bash
curl -fsSL https://murelux.github.io/pulsar/pulsar-archive-keyring.gpg | sudo tee /usr/share/keyrings/pulsar-archive-keyring.gpg >/dev/null
echo "deb [signed-by=/usr/share/keyrings/pulsar-archive-keyring.gpg] https://murelux.github.io/pulsar stable main" | sudo tee /etc/apt/sources.list.d/pulsar.list >/dev/null
sudo apt update && sudo apt install -y pulsar-agent
```

初回インストール後に `/etc/pulsar-agent/agent.env`（権限 `0600`）を作成して起動します：

```bash
sudo install -m 0600 /dev/null /etc/pulsar-agent/agent.env
sudo tee /etc/pulsar-agent/agent.env >/dev/null <<'EOF'
PULSAR_PUSH_URL=https://status.example.com/api/report
PULSAR_TOKEN=<NODE_TOKEN>
PULSAR_INTERVAL=15
EOF
sudo systemctl enable --now pulsar-agent
```

以降は `sudo apt update && sudo apt upgrade` のたびに署名検証・更新・`pulsar-agent.service` の再起動が自動で行われ、`agent.env` と `probes.json` は保持されます。

### 任意：Cloudflare Tunnel VPC プルモード

`wrangler.example.jsonc` を参考に、各ホスト Tunnel の `127.0.0.1:9100` を指す `NODE_*` バインディングを追加し、インストール時にトークンを空にするか `-s -- --listen 127.0.0.1:9100` を指定します。

---

## 計測間隔とリソース消費

- 履歴指標は **1 分**単位で Durable Object SQLite に集約されます（Cloudflare Cron の最小粒度に適合）。
- 既定は **15 秒送信 / 60 秒計測** で、新しい計測ラウンド時のみ遅延データを送信します。毎秒送信・30 秒計測に比べてリクエスト数と転送量を大幅に削減できます。

---

## 元版 Monitor のテーマとして利用

フロントエンドのビルド成果物は [Monitor](https://github.com/monitor-probe/monitor) パネルにも対応しています。`theme.tar.gz` を生成するには次を実行します：

```bash
bun run pack
```

---

## ローカル開発

[Bun](https://bun.sh) が必要です（エージェントテストには Go が必要）。

```bash
bun install
bun run demo         # モックノード 30 台のローカルプレビュー
bun run lint         # oxlint
bun run test         # フロントエンド & Worker テスト
bun run test:agent   # Go コレクターテスト
bun run cf:dry-run   # Worker ビルド & dry-run
bun run cf:types     # Worker 型定義生成
```

---

## セキュリティとハードニング

| パス | メソッド | アクセス制御 | 備考 |
| --- | --- | --- | --- |
| `/api/nodes` | `GET` / `HEAD` | 公開読み取り専用 | その他は 405；`hostname`, `remark`, `token_hash`, `vpc_binding`, `provider*` を除外 |
| `/api/nodes/{id}/metrics` | `GET` / `HEAD` | 公開読み取り専用 | 同上；TCP レイテンシのみ返却 |
| `/api/themes/inkpond/config` | `GET` / `HEAD` | 公開読み取り専用 | 公開テーマ設定 |
| `/api/ws` | WebSocket | 公開読み取り専用 | リアルタイム配信 |
| `/api/report` | `POST` | ノード Bearer トークン | SHA-256 + 定数時間比較；上限 64 KB；`x-probes-version` 変更時のみ設定返却 |
| `/admin`, `/api/admin/*` | 管理 | Cloudflare Access JWT | RS256, `iss`, `aud`, `exp`, `nbf`, メール検証；KiwiVM `api_key` の平文は非返却 |
| `/install.sh` | `GET` | 公開 | 現在のオリジンを動的注入 |

コレクター実行時ハードニング：
- **Docker**: `FROM scratch`、`--read-only`、`--cap-drop ALL`、`no-new-privileges`、メモリ上限 32 MB、UID/GID `65534:65534`、Docker ソケット非マウント。
- **systemd**: `DynamicUser=yes`、`ProtectSystem=strict`、`ProtectHome=yes`、`PrivateTmp=yes`、`MemoryMax=32M`、`TasksMax=32`。

---

## ライセンスと謝辞

MIT License — [LICENSE](LICENSE) および [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) を参照してください。

- [monitor-probe/monitor](https://github.com/monitor-probe/monitor) / [monitor-theme-default](https://github.com/monitor-probe/monitor-theme-default)
- [monitor-theme-Glyphscape](https://github.com/Ethan2258/monitor-theme-Glyphscape)
- [monitor-winter-trio](https://github.com/52Lxcloud/monitor-winter-trio)
- [ascii-ghost](https://github.com/Ethan2258/ascii-ghost)
