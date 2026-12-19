# Pulsar

An all-in-one server monitor and public status page built on **Cloudflare Workers**, **Durable Objects (SQLite)**, and a **zero-dependency Go collector (`v1.2.2`)**. Combines five switchable ASCII and Chinese ink-wash themes with Cloudflare Access SSO administration, auto-saved centralized multi-region TCP latency probing, a GPG-signed Debian/Ubuntu APT repository, and optional BandwagonHost (KiwiVM) traffic sync.

> The frontend themes draw visual assets and base UI components from MIT-licensed upstream projects (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)); the Worker backend, Durable Object storage, Go agent, and admin dashboard are independent implementations.

**English** | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/murelux/pulsar)

---

## Features

- **Five switchable themes**: Ghost (default), Koi Pond (interactive click-to-feed), Bamboo Scroll, Plum Blossom, and Cliffside Pine (fleet resource rings, carrier weather, and top load list), plus a collapse option.
- **Zero-config dual-mode collection**:
  - **Push mode (default)**: Add a node in `/admin`, run one short command on the server, and paste the token at the hidden prompt to push over HTTPS (default **15s**). No inbound ports or Tunnel required.
  - **VPC pull mode (optional)**: Add any `NODE_*` Workers VPC Service bindings to your private Wrangler config; the Worker discovers them automatically and pulls over Cloudflare Tunnel.
- **Minimal high-accuracy Go collector (`v1.2.2`)**: Zero external dependencies and zero Python required. Supports **Docker-first** (`FROM scratch`, read-only rootfs, `cap-drop ALL`, 32 MB memory cap, non-root `65534:65534`), **hardened systemd fallback**, and a **signed Debian/Ubuntu APT repository**.
  - TCP handshake probing only: resolves IPv4 outside the timer with a 5-minute cache, stops the timer before `close()`, takes the median of 3 samples, and caps concurrency at 4 workers.
  - Delta-reports probe arrays only when a new round completes, reducing outbound traffic and Worker request overhead.
- **Centralized auto-saved `/admin`**: Organized as **Global Config → Servers → Probe Regions**. Global settings and probe regions auto-save after 500 ms. Configure up to **24 regions / 48 TCP targets**, report interval (default **15s**), and probe interval (default **60s**); `v1.2.0+` agents hot-reload automatically without restarting or re-running scripts.
- **Multi-currency & KiwiVM traffic sync**: Choose any `CNY / USD / GBP / EUR / JPY` pair for primary and comparison currencies (daily client-side rates from 3 public sources, toggleable off), plus optional BandwagonHost KiwiVM API sync with billing multipliers.
- **Latency views**: Homepage cards display `<region> <PROTO>` latency strips sorted lowest-ms first; node detail pages offer single-select `电信 / 联通 / 移动` carrier tabs, region-only legend chips, a peak-smoothing checkbox, and a 5-column `ms` ranking grid.

---

## Quick Deploy (Cloudflare Workers)

`wrangler.jsonc` is sanitized with `keep_vars: true` and contains no personal domains, Tunnel IDs, or secrets.

Click **Deploy to Cloudflare** above (repository must be public), or fork and connect to **Cloudflare Workers Builds**:

| Setting | Value | Notes |
| --- | --- | --- |
| Build command | `bun run build` | Type-check and bundle frontend + Worker (requires Bun) |
| Deploy command | `npx wrangler deploy` | Deploy to Cloudflare (`bunx wrangler deploy` also works locally) |
| Root directory | `/` | Run from repository root |

1. Attach your custom domain under `Settings -> Domains & Routes`.
2. In **Cloudflare Zero Trust -> Access -> Applications**, create a self-hosted app protecting `/admin` and `/api/admin`, then add these variables under Worker `Settings -> Variables and Secrets`:

| Variable | Description |
| --- | --- |
| `ACCESS_TEAM_DOMAIN` | Team domain, e.g. `https://your-team.cloudflareaccess.com` |
| `ACCESS_AUD` | Application Audience (AUD) tag of the Access application |

3. Visit `https://your-domain/admin`, sign in, add a node under **Servers**, and save to reveal the install command and one-time token.

---

## Install, Upgrade & Uninstall Collector

### Option 1: One-line script (recommended, Docker-first / systemd fallback)

The Worker dynamically injects your origin into `/install.sh`, detects `linux/amd64` or `linux/arm64`, and verifies SHA-256 checksums. **Install and upgrade use the exact same command:**

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh
```

- **First install**: When prompted `Enter node token (leave empty for pull mode):`, paste the token from **Copy Token** in `/admin` (hidden input via `/dev/tty`, never stored in shell history or `ps` argv). Press Enter with an empty line for pull mode.
- **In-place upgrade**: If `/etc/pulsar-agent/agent.env` exists, the script preserves your token and settings and upgrades in place. You can also pass `-s -- --upgrade` explicitly (exits with an error if no existing config is found).
- **No re-run for config edits**: Once on `v1.2.2`, changes to probe regions, targets, report interval, or probe interval in `/admin` hot-reload automatically.

Common options:

| Option | Effect |
| --- | --- |
| `--upgrade` | Explicitly upgrade an existing installation while keeping token & config |
| `--token-stdin` | Read token from stdin for non-interactive automation |
| `--interval 15` | Initial push interval in seconds (default 15; overridden by server config) |
| `--mode systemd` | Force systemd service mode |
| `--url https://status.example.com` | Override panel origin manually |
| `--uninstall` | Remove container/service, binary, and `/etc/pulsar-agent` |

### Option 2: Signed Debian / Ubuntu APT repository (`apt upgrade`)

Hosted on GitHub Pages (`https://murelux.github.io/pulsar/`), built and GPG-signed automatically via GitHub Actions on `agent/` changes or `v*` tags (`4096-bit RSA`, fingerprint `6A81 9355 AB20 13A2 4E00 3BD8 7189 B21D 8EAE 2A4C`).

```bash
curl -fsSL https://murelux.github.io/pulsar/pulsar-archive-keyring.gpg | sudo tee /usr/share/keyrings/pulsar-archive-keyring.gpg >/dev/null
echo "deb [signed-by=/usr/share/keyrings/pulsar-archive-keyring.gpg] https://murelux.github.io/pulsar stable main" | sudo tee /etc/apt/sources.list.d/pulsar.list >/dev/null
sudo apt update && sudo apt install -y pulsar-agent
```

After initial install, create `/etc/pulsar-agent/agent.env` (`0600`) and enable the service:

```bash
sudo install -m 0600 /dev/null /etc/pulsar-agent/agent.env
sudo tee /etc/pulsar-agent/agent.env >/dev/null <<'EOF'
PULSAR_PUSH_URL=https://status.example.com/api/report
PULSAR_TOKEN=<NODE_TOKEN>
PULSAR_INTERVAL=15
EOF
sudo systemctl enable --now pulsar-agent
```

Subsequent `sudo apt update && sudo apt upgrade` runs verify the GPG signature, upgrade the binary, and restart `pulsar-agent.service` while preserving `agent.env` and `probes.json`.

### Optional: Cloudflare Tunnel VPC Pull Mode

Refer to `wrangler.example.jsonc` to bind `NODE_*` Workers VPC Services pointing to each host Tunnel's `127.0.0.1:9100`. Leave the token blank during install (or pass `-s -- --listen 127.0.0.1:9100`) to run the collector in read-only loopback HTTP mode.

---

## Intervals & Overhead

- Historical metrics are aggregated at **1-minute** intervals into Durable Object SQLite, matching Cloudflare Cron granularity.
- Defaults are **15s report interval** and **60s probe interval**, with probe payloads sent only when a new round completes. With 4 regions (12 TCP targets), request count and bandwidth stay well within Cloudflare Workers free-tier limits for multiple VPSs.

---

## Use as an Original Monitor Theme

The built frontend also works as a theme for the original [Monitor](https://github.com/monitor-probe/monitor) panel. Install by repository URL in the panel Themes page, or pack `theme.tar.gz`:

```bash
bun run pack
```

---

## Local Development

Requires [Bun](https://bun.sh); Go is required for agent tests.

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
| `/api/nodes` | `GET` / `HEAD` | Public read-only | Non-read returns 405; strips `hostname`, `remark`, `token_hash`, `vpc_binding`, `provider*` |
| `/api/nodes/{id}/metrics` | `GET` / `HEAD` | Public read-only | Same as above; returns TCP latency only |
| `/api/themes/inkpond/config` | `GET` / `HEAD` | Public read-only | Public theme config |
| `/api/ws` | WebSocket | Public read-only | Live metrics broadcast |
| `/api/report` | `POST` | Node Bearer token | SHA-256 + constant-time compare; 64 KB cap; returns config only when `x-probes-version` differs |
| `/admin`, `/api/admin/*` | Admin | Cloudflare Access JWT | Verifies RS256, `iss`, `aud`, `exp`, `nbf`, email; KiwiVM `api_key` is never returned in plaintext |
| `/install.sh` | `GET` | Public | Dynamically injects current origin |

Collector runtime hardening:
- **Docker**: `FROM scratch`, `--read-only`, `--cap-drop ALL`, `no-new-privileges`, 32 MB memory limit, UID/GID `65534:65534`, no Docker socket mount.
- **systemd**: `DynamicUser=yes`, `ProtectSystem=strict`, `ProtectHome=yes`, `PrivateTmp=yes`, `MemoryMax=32M`, `TasksMax=32`.

---

## License & Credits

MIT License — see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

- [monitor-probe/monitor](https://github.com/monitor-probe/monitor) / [monitor-theme-default](https://github.com/monitor-probe/monitor-theme-default)
- [monitor-theme-Glyphscape](https://github.com/Ethan2258/monitor-theme-Glyphscape)
- [monitor-winter-trio](https://github.com/52Lxcloud/monitor-winter-trio)
- [ascii-ghost](https://github.com/Ethan2258/ascii-ghost)
