# Pulsar

A lightweight server monitor and public status page built on **Cloudflare Workers**, **Durable Objects (SQLite)**, and a **zero-dependency Go collector (`v0.1.1`)**. It includes five switchable themes, full 5-language localization (public page & admin), multi-currency conversion, multi-region TCP latency probes, a signed Debian/Ubuntu APT repository, and local agent-side KiwiVM billing traffic sync.

> Frontend themes reuse MIT-licensed upstream assets (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)). The Worker, Durable Object store, Go collector, and admin console are implemented in this repository.

**English** | [简体中文](docs/简体中文.md) | [繁體中文](docs/繁體中文.md) | [日本語](docs/日本語.md) | [한국어](docs/한국어.md)

---

## Quick Deploy (Cloudflare Workers)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/murelux/pulsar)

Click the button to deploy (the repository must be public), or connect a fork to **Cloudflare Workers Builds**:

| Setting | Value | Notes |
| --- | --- | --- |
| Build command | `bun run build` | Build frontend with Bun |
| Deploy command | `npx wrangler deploy` | Deploy Worker & assets (`bunx wrangler deploy` locally) |
| Root directory | `/` | Repository root |

Workers Builds detects `bun.lock` and runs Bun automatically. `wrangler.jsonc` contains no personal domains or secrets, and `keep_vars: true` preserves dashboard variables across deploys.

1. Bind a custom domain under `Settings -> Domains & Routes`.
2. Protect `/admin` and `/api/admin` with a Cloudflare Access self-hosted app, then configure these variables under Worker `Settings -> Variables and Secrets`:

| Variable | Description |
| --- | --- |
| `ACCESS_TEAM_DOMAIN` | Team domain, e.g. `https://your-team.cloudflareaccess.com` |
| `ACCESS_AUD` | Access application Audience (AUD) tag |

3. Open `https://your-domain/admin`, add a node under **Servers**, and copy the install command and token.

---

## Install, Upgrade & Uninstall Collector

### Option 1: One-line script (recommended)

`/install.sh` injects the current panel origin, detects `linux/amd64` or `linux/arm64`, verifies SHA-256 checksums, and restarts the service. **Install and upgrade use the same command:**

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh
```

- **First install**: paste the token from **Copy Token** in `/admin` at the hidden prompt (not stored in shell history). Leave it empty for pull mode.
- **Upgrade**: when `/etc/pulsar-agent/agent.env` exists, the script upgrades in place, preserves your token, interval, and optional KiwiVM credentials, and restarts `pulsar-agent`. To force an upgrade, pass `--upgrade`.
- **Hot reload**: probe targets, report interval, and probe interval edits in `/admin` sync to running collectors automatically.

| Option | Effect |
| --- | --- |
| `--upgrade` | Upgrade in place while preserving token & env config |
| `--token-stdin` | Read the node token from stdin |
| `--interval 15` | Initial push interval in seconds (default `15`) |
| `--mode systemd` | Force systemd mode |
| `--url https://status.example.com` | Override panel origin |
| `--uninstall` | Remove container/service, binary, and `/etc/pulsar-agent` |

### Option 2: Signed Debian / Ubuntu APT repository

Hosted at `https://murelux.github.io/pulsar/`. GitHub Actions builds and GPG-signs `.deb` packages on `main` pushes touching `agent/` (`4096-bit RSA`, fingerprint `6A81 9355 AB20 13A2 4E00 3BD8 7189 B21D 8EAE 2A4C`).

```bash
curl -fsSL https://murelux.github.io/pulsar/pulsar-archive-keyring.gpg | sudo tee /usr/share/keyrings/pulsar-archive-keyring.gpg >/dev/null
echo "deb [signed-by=/usr/share/keyrings/pulsar-archive-keyring.gpg] https://murelux.github.io/pulsar stable main" | sudo tee /etc/apt/sources.list.d/pulsar.list >/dev/null
sudo apt update && sudo apt install -y pulsar-agent
```

Then create `/etc/pulsar-agent/agent.env` (`0600`) and enable the service:

```bash
sudo install -m 0600 /dev/null /etc/pulsar-agent/agent.env
sudo tee /etc/pulsar-agent/agent.env >/dev/null <<'EOF'
PULSAR_PUSH_URL=https://status.example.com/api/report
PULSAR_TOKEN=<NODE_TOKEN>
PULSAR_INTERVAL=15
EOF
sudo systemctl enable --now pulsar-agent
```

Subsequent `sudo apt update && sudo apt upgrade` runs verify the GPG signature, upgrade the binary, and restart `pulsar-agent.service` while keeping `agent.env` and `probes.json`.

### Optional: BandwagonHost (KiwiVM) local traffic sync

Because `api.64clouds.com` sits behind Cloudflare WAF and may reject Cloudflare Workers egress with HTTP `403`, `pulsar-agent` (`v0.1.1+`) can query KiwiVM directly from the VPS every 10 minutes and include billing traffic in `/api/report`. Append two lines to `/etc/pulsar-agent/agent.env` (`0600`) and restart (no API key needed in `/admin`):

```bash
sudo tee -a /etc/pulsar-agent/agent.env >/dev/null <<'EOF'
PULSAR_KIWIVM_VEID=<VEID>
PULSAR_KIWIVM_API_KEY=<API_KEY>
EOF
sudo chmod 600 /etc/pulsar-agent/agent.env
sudo systemctl restart pulsar-agent
```

### Optional: Cloudflare Tunnel VPC pull mode

Bind `NODE_*` Workers VPC Services in `wrangler.example.jsonc` pointing to each host Tunnel at `127.0.0.1:9100`. Leave the token empty during install, or run `curl -fsSL https://status.example.com/install.sh | sudo sh -s -- --listen 127.0.0.1:9100`.

---

## Features

- **Five themes**: Ghost (default), Koi Pond, Bamboo Scroll, Plum Blossom, and Cliffside Pine, plus a collapsed minimal mode.
- **5-language i18n & native currencies**: Simplified Chinese, Traditional Chinese, English, Japanese, and Korean across both the public status page and `/admin`, with browser language auto-detection and automatic currency mapping (`CNY / TWD / USD / JPY / KRW`, plus `GBP / EUR`).
- **Go collector (`v0.1.1`)**: zero-dependency static binary (`Docker FROM scratch` 32 MB / UID `65534` by default, with hardened `systemd` fallback) supporting HTTPS push mode, hot-reloaded probe configs, and local KiwiVM sync.
- **Admin console (`/admin`)**: **Global Config → Servers → Probe Regions**, with debounced auto-save, one-time token display with split copy buttons, and up to **24 regions / 48 TCP targets**.
- **Latency & renewal views**: homepage strips display carrier + region (`CU Shanghai` / `联通上海`) sorted by lowest ms; detail pages provide carrier tabs, peak-smoothing toggle, `ms` ranking grid with hover target tooltips, and compact `YYYY-MM-DD Renewal ...` billing lines.
- **Free-tier friendly SQLite storage**: zero-write DO cold start, 1-minute metric buckets, deduplicated 60s probe writes, 10-minute node metadata persistence, 6-hour pruning, and graceful write-quota backoff keep multi-node setups reliable within Cloudflare's free tier.
- **Standalone Monitor theme**: the built frontend can also be packaged for [Monitor](https://github.com/monitor-probe/monitor) via `bun run pack`.

---

## Local Development

Requires [Bun](https://bun.sh). Agent tests and cross-compilation also require Go.

```bash
bun install
bun run demo         # Local preview with 30 mock nodes
bun run lint         # oxlint
bun run test         # Frontend & Worker unit tests
bun run test:agent   # Go collector tests
bun run cf:dry-run   # Worker build & dry-run check
bun run cf:types     # Generate Worker types
```

---

## Security & Hardening

| Path | Method | Access | Notes |
| --- | --- | --- | --- |
| `/api/nodes` | `GET` / `HEAD` | Public read-only | Other methods return 405; strips `hostname`, `remark`, `token_hash`, `vpc_binding`, `provider*` |
| `/api/nodes/{id}/metrics` | `GET` / `HEAD` | Public read-only | TCP latency & resource history |
| `/api/config` | `GET` / `HEAD` | Public read-only | Public theme config (legacy `/api/themes/inkpond/config` alias kept) |
| `/api/ws` | WebSocket | Public read-only | Live node metrics stream |
| `/api/report` | `POST` | Node Bearer token | SHA-256 + constant-time compare; 64 KB body cap |
| `/admin`, `/api/admin/*` | Admin | Cloudflare Access JWT | Verifies RS256, `iss`, `aud`, `exp`, `nbf`, email; API keys are never returned |
| `/install.sh` | `GET` | Public | Injects current origin dynamically |

- **Docker**: `FROM scratch`, `--read-only`, `--cap-drop ALL`, `no-new-privileges`, 32 MB limit, UID/GID `65534:65534`.
- **systemd**: `DynamicUser=yes`, `ProtectSystem=strict`, `ProtectHome=yes`, `PrivateTmp=yes`, `MemoryMax=32M`, `TasksMax=32`.

---

## License & Credits

MIT License — see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

- [monitor-probe/monitor](https://github.com/monitor-probe/monitor) / [monitor-theme-default](https://github.com/monitor-probe/monitor-theme-default)
- [monitor-theme-Glyphscape](https://github.com/Ethan2258/monitor-theme-Glyphscape)
- [monitor-winter-trio](https://github.com/52Lxcloud/monitor-winter-trio)
- [ascii-ghost](https://github.com/Ethan2258/ascii-ghost)
