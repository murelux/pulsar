# Pulsar

Lightweight server monitor and public status page powered by **Cloudflare Workers**, **Durable Objects (SQLite)**, and a **zero-dependency Go collector (`v0.1.1`)**.

**English** | [简体中文](docs/简体中文.md) | [繁體中文](docs/繁體中文.md) | [日本語](docs/日本語.md) | [한국어](docs/한국어.md)

---

## Quick Deploy

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/murelux/pulsar)

Or connect a fork to **Cloudflare Workers Builds** (Build: `bun run build`, Deploy: `npx wrangler deploy`, Root: `/`). `wrangler.jsonc` ships with `keep_vars: true` and no personal domains or secrets.

1. Bind a custom domain under `Settings -> Domains & Routes`.
2. Protect `/admin` and `/api/admin` with a Cloudflare Access self-hosted app, then set these Worker variables under `Settings -> Variables and Secrets`:

| Variable | Description |
| --- | --- |
| `ACCESS_TEAM_DOMAIN` | Team domain, e.g. `https://your-team.cloudflareaccess.com` |
| `ACCESS_AUD` | Access application Audience (AUD) tag |

3. Open `https://your-domain/admin`, add a node under **Servers**, and copy the install command and token.

---

## Collector Install & Upgrade

Install and in-place upgrade use the **same one-line command** (auto-detects `linux/amd64` or `linux/arm64`, verifies SHA-256, prefers Docker `FROM scratch` and falls back to `systemd`):

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh
```

- **First install**: paste the token from `/admin` at the hidden prompt (not saved in shell history).
- **Upgrade**: re-run the same command to upgrade the binary in place and restart the service without modifying or overwriting `/etc/pulsar-agent/agent.env` (token, provider credentials, and custom variables stay untouched). Report interval and TCP probe targets hot-reload from `/admin`.
- **Uninstall**: `curl -fsSL https://status.example.com/install.sh | sudo sh -s -- --uninstall`

<details>
<summary>Script options & <code>/etc/pulsar-agent/agent.env</code> variables</summary>

| Option | Effect |
| --- | --- |
| `--upgrade` | Force in-place upgrade without modifying `agent.env` |
| `--token-stdin` | Read node token from stdin |
| `--mode docker\|systemd` | Force Docker or systemd mode (default `auto`) |
| `--url https://...` | Override panel origin |
| `--listen 127.0.0.1:9100` | Pull-mode listen address. Pass extra flags with `sudo sh -s --` |
| `--uninstall` | Remove container/service, binary, and `/etc/pulsar-agent` |

`/etc/pulsar-agent/agent.env` (`0600`, `KEY=value`) holds only bootstrap and local-only secrets (restart `pulsar-agent` after manual edits):

| Variable | Scope | Description |
| --- | --- | --- |
| `PULSAR_PUSH_URL` | Push mode | Report endpoint, e.g. `https://status.example.com/api/report` |
| `PULSAR_TOKEN` | Push mode | Node token copied from `/admin` |
| `PULSAR_LISTEN` | Pull mode | Loopback address (default `127.0.0.1:9100`) when push URL is empty |
| `PULSAR_PROBES` | Pull mode | Local probe file (default `/etc/pulsar-agent/probes.json`); push mode uses `/admin` |
| `BWG_KIWIVM_VEID` | (Optional) pair with API key | BandwagonHost VEID; local sync starts only when both VEID and API key are set |
| `BWG_KIWIVM_API_KEY` | (Optional) pair with VEID | BandwagonHost API key; local sync starts only when both VEID and API key are set |

</details>

<details>
<summary>Debian / Ubuntu GPG signed APT repository</summary>

Automatically packaged and signed by GitHub Actions and published at `https://murelux.github.io/pulsar/` (`4096-bit RSA`, fingerprint `6A81 9355 AB20 13A2 4E00 3BD8 7189 B21D 8EAE 2A4C`):

Fresh install:

```bash
curl -fsSL https://murelux.github.io/pulsar/pulsar-archive-keyring.gpg | sudo tee /usr/share/keyrings/pulsar-archive-keyring.gpg >/dev/null && echo "deb [signed-by=/usr/share/keyrings/pulsar-archive-keyring.gpg] https://murelux.github.io/pulsar stable main" | sudo tee /etc/apt/sources.list.d/pulsar.list >/dev/null && sudo apt update && sudo apt install -y pulsar-agent && sudo install -m 0600 /dev/null /etc/pulsar-agent/agent.env && printf 'PULSAR_PUSH_URL=https://status.example.com/api/report\nPULSAR_TOKEN=<NODE_TOKEN>\n' | sudo tee /etc/pulsar-agent/agent.env >/dev/null && sudo systemctl enable --now pulsar-agent
```

**Switching an existing curl install to APT** (requires `systemd`):

Docker:

```bash
sudo docker rm -f pulsar-agent && curl -fsSL https://murelux.github.io/pulsar/pulsar-archive-keyring.gpg | sudo tee /usr/share/keyrings/pulsar-archive-keyring.gpg >/dev/null && echo "deb [signed-by=/usr/share/keyrings/pulsar-archive-keyring.gpg] https://murelux.github.io/pulsar stable main" | sudo tee /etc/apt/sources.list.d/pulsar.list >/dev/null && sudo apt update && sudo apt install -y -o Dpkg::Options::="--force-confold" pulsar-agent
```

systemd:

```bash
sudo systemctl disable --now pulsar-agent && sudo rm -f /etc/systemd/system/pulsar-agent.service && sudo systemctl daemon-reload && curl -fsSL https://murelux.github.io/pulsar/pulsar-archive-keyring.gpg | sudo tee /usr/share/keyrings/pulsar-archive-keyring.gpg >/dev/null && echo "deb [signed-by=/usr/share/keyrings/pulsar-archive-keyring.gpg] https://murelux.github.io/pulsar stable main" | sudo tee /etc/apt/sources.list.d/pulsar.list >/dev/null && sudo apt update && sudo apt install -y -o Dpkg::Options::="--force-confold" pulsar-agent
```

</details>

<details>
<summary>Optional: Cloudflare Tunnel VPC pull mode</summary>

Bind `NODE_*` Workers VPC Services in `wrangler.example.jsonc` pointing to `127.0.0.1:9100`, then install with an empty token or run:

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh -s -- --listen 127.0.0.1:9100
```

</details>

---

## Features

- **Five themes**: Ghost (default), Koi, Bamboo, Plum, Pine, plus Hidden mode.
- **5-language i18n & native currencies**: Simplified/Traditional Chinese, English, Japanese, and Korean across public page and `/admin`, with auto-mapped currencies (`CNY / TWD / USD / JPY / KRW`).
- **Admin console (`/admin`)**: auto-saved global display settings, configurable report interval (default `15s`, `1-300s`) and offline threshold (default `180s`, `10-86400s`, auto-adjusted to `report_interval + 3600s` when `<= report_interval`), server management with split copy buttons, and up to **24 regions / 48 TCP probes** hot-reloaded to collectors.
- **Latency & billing views**: carrier + region strips sorted by lowest ms, detail carrier tabs, peak smoothing, hover target tooltips, and compact `YYYY-MM-DD Renewal ...` lines.

---

## Local Development

Requires [Bun](https://bun.sh) (plus Go for collector tests and builds):

```bash
bun install
bun run demo         # Local preview with 30 mock nodes
bun run lint         # oxlint
bun run test         # Frontend & Worker unit tests
bun run test:agent   # Go collector tests
bun run cf:dry-run   # Worker build & dry-run check
```

---

## Security & Hardening

| Path | Method | Access | Notes |
| --- | --- | --- | --- |
| `/api/nodes`, `/api/nodes/{id}/metrics`, `/api/config` | `GET` / `HEAD` | Public read-only | Other methods return 405; strips private fields |
| `/api/ws` | WebSocket | Public read-only | Same-origin push stream |
| `/api/report` | `POST` | Node Bearer token | SHA-256 + constant-time compare; 64 KB UTF-8 stream cap |
| `/admin`, `/api/admin`, `/api/admin/*` | Admin | Cloudflare Access JWT | RS256 JWKS verification + `Sec-Fetch-Site`/origin CSRF guard |
| `/install.sh` | `GET` | Public | Dynamically injects request origin |

- **Docker**: `FROM scratch`, `--read-only`, `--cap-drop ALL`, `no-new-privileges`, 32 MB limit, UID/GID `65534:65534`.
- **systemd**: `DynamicUser=yes`, `ProtectSystem=strict`, `ProtectHome=yes`, `PrivateTmp=yes`, `MemoryMax=32M`, `TasksMax=32`.

---

## License & Credits

MIT License — see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Frontend themes reuse MIT-licensed upstream assets:

- [monitor-probe/monitor](https://github.com/monitor-probe/monitor) / [monitor-theme-default](https://github.com/monitor-probe/monitor-theme-default)
- [monitor-theme-Glyphscape](https://github.com/Ethan2258/monitor-theme-Glyphscape)
- [monitor-winter-trio](https://github.com/52Lxcloud/monitor-winter-trio)
- [ascii-ghost](https://github.com/Ethan2258/ascii-ghost)
