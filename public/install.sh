#!/bin/sh
set -eu

# Pulsar collector & 3-carrier TCP probe installer.
# Supports two modes:
#   - Push mode (default when a token is provided): pushes metrics outbound
#     over HTTPS to POST <origin>/api/report. Report interval and TCP probe
#     targets are managed centrally in /admin (no Tunnel/VPC needed).
#   - Pull mode (no token): listens on 127.0.0.1:9100 for private Cloudflare
#     Tunnel / Workers VPC Service pulls using /etc/pulsar-agent/probes.json.
#
# Auto-detects Docker first (FROM scratch container with 32 MB memory limit,
# read-only rootfs, non-root 65534:65534, cap-drop ALL). Note: / is mounted
# read-only inside FROM scratch solely so statfs("/") and /etc/os-release work.
# Falls back to a hardened systemd service. Zero Python required.
#
# Install / upgrade (interactive hidden token prompt):
#   curl -fsSL https://example.com/install.sh | sudo sh
# Pull mode:
#   curl -fsSL https://example.com/install.sh | sudo sh -s -- --listen 127.0.0.1:9100
# Uninstall:
#   curl -fsSL https://example.com/install.sh | sudo sh -s -- --uninstall

DEFAULT_ORIGIN="__PULSAR_ORIGIN__"
UNSET_ORIGIN="__PULSAR""_ORIGIN__"
BASE_URL="${PULSAR_URL:-$DEFAULT_ORIGIN}"
LISTEN="127.0.0.1:9100"
EXPLICIT_LISTEN=0
MODE="auto"
TOKEN="${PULSAR_TOKEN:-}"
TOKEN_STDIN=0
PUSH_URL=""
KIWIVM_VEID="${PULSAR_KIWIVM_VEID:-}"
KIWIVM_API_KEY="${PULSAR_KIWIVM_API_KEY:-}"
UPGRADE=0
UNINSTALL=0
CONFIG_DIR="/etc/pulsar-agent"
CONFIG_FILE="${CONFIG_DIR}/probes.json"
ENV_FILE="${CONFIG_DIR}/agent.env"
BIN_DIR="/usr/local/bin"
BIN_PATH="${BIN_DIR}/pulsar-agent"
CONTAINER_NAME="pulsar-agent"
IMAGE_NAME="pulsar-agent:local"
SERVICE_NAME="pulsar-agent.service"
SERVICE_PATH="/etc/systemd/system/${SERVICE_NAME}"

require_arg() {
  if [ "$#" -lt 2 ] || [ -z "${2:-}" ]; then
    echo "Option $1 requires a value." >&2
    exit 1
  fi
}

strip_newlines() {
  printf '%s' "$1" | tr -d '\r\n'
}

require_secure_url() {
  label="$1"
  val="$2"
  case "$val" in
    https://*|http://127.0.0.1*|http://localhost*|http://\[::1\]*) ;;
    *)
      echo "Refusing insecure non-HTTPS ${label}: ${val}" >&2
      exit 1
      ;;
  esac
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --mode)
      require_arg "$@"
      case "$2" in
        auto|docker|systemd) MODE="$2" ;;
        *)
          echo "Invalid --mode value: $2 (expected auto, docker, or systemd)" >&2
          exit 1
          ;;
      esac
      shift 2
      ;;
    --listen)
      require_arg "$@"
      LISTEN="$2"
      EXPLICIT_LISTEN=1
      shift 2
      ;;
    --url)
      require_arg "$@"
      BASE_URL="$2"
      shift 2
      ;;
    --push-url)
      require_arg "$@"
      PUSH_URL="$2"
      shift 2
      ;;
    --token)
      require_arg "$@"
      echo "Note: prefer --token-stdin or PULSAR_TOKEN env var so the token never appears in process arguments." >&2
      TOKEN="$2"
      shift 2
      ;;
    --token-stdin)
      TOKEN_STDIN=1
      shift
      ;;
    --upgrade)
      UPGRADE=1
      shift
      ;;
    --uninstall)
      UNINSTALL=1
      shift
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

if [ "$TOKEN_STDIN" -eq 1 ]; then
  IFS= read -r TOKEN || true
  TOKEN="$(strip_newlines "$TOKEN")"
fi

read_env_var() {
  key="$1"
  [ -f "$ENV_FILE" ] || return 0
  awk -v k="$key=" 'index($0, k) == 1 { print substr($0, length(k) + 1); exit }' "$ENV_FILE" | tr -d '\r\n'
}

if [ "$UNINSTALL" -ne 1 ] && [ -f "$ENV_FILE" ] && [ "$(id -u)" -eq 0 ]; then
  OLD_KIWIVM_VEID="$(read_env_var PULSAR_KIWIVM_VEID)"
  OLD_KIWIVM_API_KEY="$(read_env_var PULSAR_KIWIVM_API_KEY)"
  if [ -z "$KIWIVM_VEID" ] && [ -n "$OLD_KIWIVM_VEID" ]; then
    KIWIVM_VEID="$OLD_KIWIVM_VEID"
  fi
  if [ -z "$KIWIVM_API_KEY" ] && [ -n "$OLD_KIWIVM_API_KEY" ]; then
    KIWIVM_API_KEY="$OLD_KIWIVM_API_KEY"
  fi
fi

if [ "$UNINSTALL" -ne 1 ] && { [ "$UPGRADE" -eq 1 ] || { [ -z "$TOKEN" ] && [ -f "$ENV_FILE" ]; }; }; then
  if [ "$(id -u)" -ne 0 ]; then
    echo "Please run as root (e.g. via sudo)." >&2
    exit 1
  fi
  if [ ! -f "$ENV_FILE" ]; then
    echo "No existing pulsar-agent config found at ${ENV_FILE}." >&2
    exit 1
  fi
  OLD_TOKEN="$(read_env_var PULSAR_TOKEN)"
  OLD_PUSH_URL="$(read_env_var PULSAR_PUSH_URL)"
  OLD_LISTEN="$(read_env_var PULSAR_LISTEN)"
  if [ -z "$TOKEN" ] && [ -n "$OLD_TOKEN" ]; then
    TOKEN="$OLD_TOKEN"
  fi
  if [ -z "$PUSH_URL" ] && [ -n "$OLD_PUSH_URL" ]; then
    PUSH_URL="$OLD_PUSH_URL"
  fi
  if [ "$LISTEN" = "127.0.0.1:9100" ] && [ -n "$OLD_LISTEN" ]; then
    LISTEN="$OLD_LISTEN"
  fi
  echo "Detected existing pulsar-agent config; upgrading in place while preserving credentials."
elif [ "$UNINSTALL" -ne 1 ] && [ -z "$TOKEN" ] && [ "$EXPLICIT_LISTEN" -eq 0 ] && [ -t 2 ] && [ -r /dev/tty ]; then
  printf '%s' "Enter node token (leave empty for pull mode): " >/dev/tty
  OLD_STTY="$(stty -g </dev/tty 2>/dev/null || true)"
  if [ -n "$OLD_STTY" ]; then
    stty -echo </dev/tty 2>/dev/null || true
  fi
  IFS= read -r TOKEN </dev/tty || true
  if [ -n "$OLD_STTY" ]; then
    stty "$OLD_STTY" </dev/tty 2>/dev/null || true
  fi
  printf '\n' >/dev/tty
  TOKEN="$(printf '%s' "$TOKEN" | tr -d ' \t\r\n')"
fi

BASE_URL="$(strip_newlines "${BASE_URL%/}")"
PUSH_URL="$(strip_newlines "$PUSH_URL")"
TOKEN="$(strip_newlines "$TOKEN")"
LISTEN="$(strip_newlines "$LISTEN")"
KIWIVM_VEID="$(strip_newlines "$KIWIVM_VEID")"
KIWIVM_API_KEY="$(strip_newlines "$KIWIVM_API_KEY")"

if [ "$UNINSTALL" -ne 1 ]; then
  if [ -z "$BASE_URL" ] || [ "$BASE_URL" = "$UNSET_ORIGIN" ]; then
    echo "Missing --url or PULSAR_URL (this script is normally served dynamically by Pulsar Worker)." >&2
    exit 1
  fi
  require_secure_url "download URL" "$BASE_URL"
fi
if [ -n "$TOKEN" ]; then
  if [ -z "$PUSH_URL" ]; then
    PUSH_URL="${BASE_URL}/api/report"
  fi
  require_secure_url "push URL" "$PUSH_URL"
fi

need_root() {
  if [ "$(id -u)" -ne 0 ]; then
    echo "Please run as root (e.g. via sudo)." >&2
    exit 1
  fi
}

cleanup_docker() {
  if command -v docker >/dev/null 2>&1; then
    docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
  fi
}

cleanup_systemd() {
  if command -v systemctl >/dev/null 2>&1; then
    systemctl disable --now "$SERVICE_NAME" >/dev/null 2>&1 || true
  fi
  rm -f "$SERVICE_PATH"
  if command -v systemctl >/dev/null 2>&1; then
    systemctl daemon-reload >/dev/null 2>&1 || true
  fi
}

if [ "$UNINSTALL" -eq 1 ]; then
  need_root
  cleanup_docker
  cleanup_systemd
  rm -f "$BIN_PATH"
  rm -rf "$CONFIG_DIR"
  echo "pulsar-agent uninstalled."
  exit 0
fi

need_root

detect_arch() {
  case "$(uname -m)" in
    x86_64|amd64) echo "amd64" ;;
    aarch64|arm64) echo "arm64" ;;
    *)
      echo "Unsupported architecture: $(uname -m)" >&2
      exit 1
      ;;
  esac
}

verify_sha256() {
  file="$1"
  expected="$2"
  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$file" | awk '{print $1}')"
  elif command -v shasum >/dev/null 2>&1; then
    actual="$(shasum -a 256 "$file" | awk '{print $1}')"
  else
    echo "Missing sha256sum/shasum to verify file integrity." >&2
    exit 1
  fi
  if [ "$actual" != "$expected" ]; then
    echo "Checksum mismatch for ${file}! Expected ${expected}, got ${actual}." >&2
    exit 1
  fi
}

ARCH="$(detect_arch)"
ASSET="pulsar-agent-linux-${ARCH}"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "Downloading ${ASSET} from ${BASE_URL}..."
curl -fsSL "${BASE_URL}/agent/${ASSET}" -o "${TMP_DIR}/pulsar-agent"
curl -fsSL "${BASE_URL}/agent/${ASSET}.sha256" -o "${TMP_DIR}/pulsar-agent.sha256"
EXPECTED="$(awk '{print $1}' "${TMP_DIR}/pulsar-agent.sha256")"
if [ -z "$EXPECTED" ]; then
  echo "Empty checksum file." >&2
  exit 1
fi
verify_sha256 "${TMP_DIR}/pulsar-agent" "$EXPECTED"
chmod 0755 "${TMP_DIR}/pulsar-agent"

mkdir -p "$CONFIG_DIR"
chmod 0755 "$CONFIG_DIR"
if [ -z "$TOKEN" ] && [ ! -f "$CONFIG_FILE" ]; then
  curl -fsSL "${BASE_URL}/agent/probes.default.json" -o "${TMP_DIR}/probes.default.json"
  curl -fsSL "${BASE_URL}/agent/probes.default.json.sha256" -o "${TMP_DIR}/probes.default.json.sha256"
  EXPECTED_PROBES="$(awk '{print $1}' "${TMP_DIR}/probes.default.json.sha256")"
  if [ -z "$EXPECTED_PROBES" ]; then
    echo "Empty probe config checksum file." >&2
    exit 1
  fi
  verify_sha256 "${TMP_DIR}/probes.default.json" "$EXPECTED_PROBES"
  install -m 0644 "${TMP_DIR}/probes.default.json" "$CONFIG_FILE"
fi

# Write secrets to a 0600 env file inside a subshell so umask 077 never leaks.
(
  umask 077
  if [ -n "$TOKEN" ]; then
    cat > "$ENV_FILE" <<EOF
PULSAR_PUSH_URL=${PUSH_URL}
PULSAR_TOKEN=${TOKEN}
EOF
  else
    cat > "$ENV_FILE" <<EOF
PULSAR_LISTEN=${LISTEN}
PULSAR_PROBES=${CONFIG_FILE}
EOF
  fi
  if [ -n "$KIWIVM_VEID" ] && [ -n "$KIWIVM_API_KEY" ]; then
    cat >> "$ENV_FILE" <<EOF
PULSAR_KIWIVM_VEID=${KIWIVM_VEID}
PULSAR_KIWIVM_API_KEY=${KIWIVM_API_KEY}
EOF
  fi
)
chmod 0600 "$ENV_FILE"

USE_DOCKER=0
if [ "$MODE" = "docker" ]; then
  if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
    echo "Docker requested but not available/running." >&2
    exit 1
  fi
  USE_DOCKER=1
elif [ "$MODE" = "auto" ]; then
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    USE_DOCKER=1
  fi
fi

if [ "$USE_DOCKER" -eq 1 ]; then
  echo "Installing pulsar-agent in Docker mode (FROM scratch, memory limit 32MB)..."
  cleanup_systemd
  rm -f "$BIN_PATH"
  cat > "${TMP_DIR}/Dockerfile" <<'EOF'
FROM scratch
COPY pulsar-agent /pulsar-agent
USER 65534:65534
ENTRYPOINT ["/pulsar-agent"]
EOF
  docker build -q -t "$IMAGE_NAME" "$TMP_DIR" >/dev/null
  docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true

  CERT_ARGS=""
  if [ -d /etc/ssl/certs ]; then
    CERT_ARGS="-v /etc/ssl/certs:/etc/ssl/certs:ro"
  elif [ -d /etc/pki/tls/certs ]; then
    CERT_ARGS="-v /etc/pki/tls/certs:/etc/ssl/certs:ro"
  fi
  PROBES_ARGS=""
  if [ -z "$TOKEN" ]; then
    PROBES_ARGS="-v ${CONFIG_FILE}:/etc/pulsar-agent/probes.json:ro"
  fi

  # Note: host / is mounted read-only strictly so statfs("/") and /etc/os-release work inside FROM scratch.
  # shellcheck disable=SC2086
  docker run -d \
    --name "$CONTAINER_NAME" \
    --restart unless-stopped \
    --network host \
    --read-only \
    --cap-drop ALL \
    --security-opt no-new-privileges:true \
    --memory 32m \
    --pids-limit 32 \
    -v /proc:/host/proc:ro \
    -v /:/host/root:ro \
    $PROBES_ARGS \
    $CERT_ARGS \
    --env-file "$ENV_FILE" \
    -e "PULSAR_PROC=/host/proc" \
    -e "PULSAR_ROOT=/host/root" \
    "$IMAGE_NAME" >/dev/null
  if [ -n "$TOKEN" ]; then
    echo "pulsar-agent running in Docker push mode -> ${PUSH_URL} (interval & probes managed by /admin)."
  else
    echo "pulsar-agent running in Docker pull mode on ${LISTEN}."
  fi
else
  if ! command -v systemctl >/dev/null 2>&1; then
    echo "Neither Docker nor systemd is available on this host." >&2
    exit 1
  fi
  echo "Installing pulsar-agent in systemd mode (MemoryMax=32M)..."
  cleanup_docker
  install -m 0755 "${TMP_DIR}/pulsar-agent" "$BIN_PATH"
  cat > "$SERVICE_PATH" <<EOF
[Unit]
Description=Pulsar metrics and TCP latency collector
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
EnvironmentFile=${ENV_FILE}
ExecStart=${BIN_PATH} --proc /proc --root /
Restart=always
RestartSec=5
DynamicUser=yes
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
MemoryMax=32M
TasksMax=32

[Install]
WantedBy=multi-user.target
EOF
  chmod 0644 "$SERVICE_PATH"
  systemctl daemon-reload
  systemctl enable "$SERVICE_NAME"
  systemctl restart "$SERVICE_NAME"
  if [ -n "$TOKEN" ]; then
    echo "pulsar-agent running as systemd service in push mode -> ${PUSH_URL} (interval & probes managed by /admin)."
  else
    echo "pulsar-agent running as systemd service in pull mode on ${LISTEN}."
  fi
fi

if [ -z "$TOKEN" ]; then
  echo "Probe config: ${CONFIG_FILE}"
  echo "Health check: curl -fsS http://${LISTEN}/healthz"
fi
