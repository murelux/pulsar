# Pulsar

A server monitor and public status page built on **Cloudflare Workers**, **Durable Objects (SQLite)**, and a **zero-dependency Go collector (`v1.2.2`)**. It includes five switchable themes, Cloudflare Access admin, multi-region TCP latency probes, a signed Debian/Ubuntu APT repository, and optional KiwiVM traffic sync.

> Frontend themes reuse MIT-licensed upstream assets (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)). The Worker, storage, Go agent, and admin dashboard are implemented in this repository.

**English** | [简体中文](docs/简体中文.md) | [繁體中文](docs/繁體中文.md) | [日本語](docs/日本語.md) | [한국어](docs/한국어.md)

---

## Quick Deploy (Cloudflare Workers)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/murelux/pulsar)

Click the button to deploy. The repository must be public. You can also connect a fork to **Cloudflare Workers Builds**:

| Setting | Value | Notes |
| --- | --- | --- |
| Build command | `bun run build` | Build with Bun |
| Deploy command | `npx wrangler deploy` | Deploy with Wrangler. Locally you can use `bunx wrangler deploy`. |
| Root directory | `/` | Repository root |

**Bun** installs dependencies and runs the build. Workers Builds detects `bun.lock` and uses Bun automatically. **npx** runs the Wrangler version in this repository.

`wrangler.jsonc` contains no personal domains or secrets. `keep_vars: true` keeps dashboard variables across deploys.

1. Bind a custom domain under `Settings -> Domains & Routes`.
2. Protect `/admin` and `/api/admin` with a Cloudflare Access self-hosted app, then add these variables under Worker `Settings -> Variables and Secrets`:

| Variable | Description |
| --- | --- |
| `ACCESS_TEAM_DOMAIN` | Team domain, e.g. `https://your-team.cloudflareaccess.com` |
| `ACCESS_AUD` | Access application Audience (AUD) tag |

3. Open `https://your-domain/admin`, add a node under **Servers**, and copy the install command and token.

---

## Install, Upgrade & Uninstall Collector

### Option 1: One-line script (recommended)

`/install.sh` injects the current origin, detects `linux/amd64` or `linux/arm64`, and verifies SHA-256. **Install and upgrade use the same command:**

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh
```

- **First install**: paste the token from **Copy Token** in `/admin` when prompted. The input is hidden. Leave it empty for pull mode.
- **Upgrade**: if `/etc/pulsar-agent/agent.env` exists, the script keeps the token and settings. To force an upgrade, run `curl -fsSL https://status.example.com/install.sh | sudo sh -s -- --upgrade`.
- **Config changes**: on `v1.2.2`, probe and interval edits in `/admin` hot-reload automatically.

| Option | Effect |
| --- | --- |
| `--upgrade` | Upgrade in place and keep token & config |
| `--token-stdin` | Read the token from stdin |
| `--interval 15` | Initial push interval in seconds (default 15) |
| `--mode systemd` | Force systemd mode |
| `--url https://status.example.com` | Override panel origin |
| `--uninstall` | Remove container/service, binary, and `/etc/pulsar-agent` |

### Option 2: Signed Debian / Ubuntu APT repository

Hosted at `https://murelux.github.io/pulsar/`. GitHub Actions builds and GPG-signs packages on `agent/` changes or `v*` tags (`4096-bit RSA`, fingerprint `6A81 9355 AB20 13A2 4E00 3BD8 7189 B21D 8EAE 2A4C`).

```bash
curl -fsSL https://murelux.github.io/pulsar/pulsar-archive-keyring.gpg | sudo tee /usr/share/keyrings/pulsar-archive-keyring.gpg >/dev/null
echo "deb [signed-by=/usr/share/keyrings/pulsar-archive-keyring.gpg] https://murelux.github.io/pulsar stable main" | sudo tee /etc/apt/sources.list.d/pulsar.list >/dev/null
sudo apt update && sudo apt install -y pulsar-agent
```

Then create `/etc/pulsar-agent/agent.env` (`0600`) and start the service:

```bash
sudo install -m 0600 /dev/null /etc/pulsar-agent/agent.env
sudo tee /etc/pulsar-agent/agent.env >/dev/null <<'EOF'
PULSAR_PUSH_URL=https://status.example.com/api/report
PULSAR_TOKEN=<NODE_TOKEN>
PULSAR_INTERVAL=15
EOF
sudo systemctl enable --now pulsar-agent
```

Later `sudo apt update && sudo apt upgrade` verifies the signature, upgrades the binary, and restarts `pulsar-agent.service` while keeping `agent.env` and `probes.json`.

### Optional: Cloudflare Tunnel VPC pull mode

Bind `NODE_*` Workers VPC Services in `wrangler.example.jsonc`, pointing to each host Tunnel at `127.0.0.1:9100`. Leave the token empty during install, or run `curl -fsSL https://status.example.com/install.sh | sudo sh -s -- --listen 127.0.0.1:9100`.

---

## Features

- **Five themes**: Ghost (default), Koi Pond, Bamboo Scroll, Plum Blossom, Cliffside Pine, plus a collapse option.
- **Push mode (default)**: collectors report metrics over HTTPS.
- **Go collector (`v1.2.2`)**: Docker-first (`FROM scratch`, read-only, 32 MB, UID `65534`), with a systemd fallback.
- **Admin**: **Global Config → Servers → Probe Regions**, with auto-save. Up to **24 regions / 48 TCP targets**.
- **Currencies & KiwiVM**: any `CNY / USD / GBP / EUR / JPY` pair, plus optional BandwagonHost traffic sync.
- **Latency views**: homepage strips sorted by lowest ms; detail pages have carrier tabs, a peak-smoothing toggle, and an `ms` ranking grid.
- **Intervals**: history is stored every **1 minute**. Defaults are **15s report** and **60s probe**; probe payloads go out only when a new round completes, which keeps multiple VPSs within the Workers free tier.
- **Original Monitor theme**: the built frontend also works in the original [Monitor](https://github.com/monitor-probe/monitor) panel. Install by repository URL, or pack `theme.tar.gz`:

```bash
bun run pack
```

---

## Local Development

Requires [Bun](https://bun.sh). Agent tests also need Go.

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
| `/api/nodes/{id}/metrics` | `GET` / `HEAD` | Public read-only | TCP latency only |
| `/api/themes/inkpond/config` | `GET` / `HEAD` | Public read-only | Public theme config |
| `/api/ws` | WebSocket | Public read-only | Live metrics |
| `/api/report` | `POST` | Node Bearer token | SHA-256 + constant-time compare; 64 KB cap |
| `/admin`, `/api/admin/*` | Admin | Cloudflare Access JWT | Verifies RS256, `iss`, `aud`, `exp`, `nbf`, email; KiwiVM API keys are not returned |
| `/install.sh` | `GET` | Public | Injects current origin |

- **Docker**: `FROM scratch`, `--read-only`, `--cap-drop ALL`, `no-new-privileges`, 32 MB, UID/GID `65534:65534`.
- **systemd**: `DynamicUser=yes`, `ProtectSystem=strict`, `ProtectHome=yes`, `PrivateTmp=yes`, `MemoryMax=32M`, `TasksMax=32`.

---

## License & Credits

MIT License — see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

- [monitor-probe/monitor](https://github.com/monitor-probe/monitor) / [monitor-theme-default](https://github.com/monitor-probe/monitor-theme-default)
- [monitor-theme-Glyphscape](https://github.com/Ethan2258/monitor-theme-Glyphscape)
- [monitor-winter-trio](https://github.com/52Lxcloud/monitor-winter-trio)
- [ascii-ghost](https://github.com/Ethan2258/ascii-ghost)
