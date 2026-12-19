#!/bin/sh
set -eu

# Builds a Debian package (.deb) for pulsar-agent from a prebuilt static binary.
# Usage: sh agent/deb/build-deb.sh <version> <amd64|arm64> <binary-path> <probes-json> <out-dir>

if [ "$#" -ne 5 ]; then
  echo "Usage: $0 <version> <amd64|arm64> <binary-path> <probes-json> <out-dir>" >&2
  exit 1
fi

VERSION="$1"
ARCH="$2"
BIN_SRC="$3"
PROBES_SRC="$4"
OUT_DIR="$5"

case "$ARCH" in
  amd64|arm64) ;;
  *)
    echo "Unsupported Debian arch: ${ARCH} (expected amd64 or arm64)" >&2
    exit 1
    ;;
esac

if [ ! -f "$BIN_SRC" ]; then
  echo "Binary not found: ${BIN_SRC}" >&2
  exit 1
fi
if [ ! -f "$PROBES_SRC" ]; then
  echo "Probe config not found: ${PROBES_SRC}" >&2
  exit 1
fi

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

mkdir -p \
  "${STAGE}/DEBIAN" \
  "${STAGE}/usr/local/bin" \
  "${STAGE}/etc/pulsar-agent" \
  "${STAGE}/lib/systemd/system" \
  "$OUT_DIR"

install -m 0755 "$BIN_SRC" "${STAGE}/usr/local/bin/pulsar-agent"
install -m 0644 "$PROBES_SRC" "${STAGE}/etc/pulsar-agent/probes.json"

cat > "${STAGE}/lib/systemd/system/pulsar-agent.service" <<'EOF'
[Unit]
Description=Pulsar metrics and TCP latency collector
After=network-online.target
Wants=network-online.target
ConditionPathExists=/etc/pulsar-agent/agent.env

[Service]
Type=simple
EnvironmentFile=/etc/pulsar-agent/agent.env
ExecStart=/usr/local/bin/pulsar-agent --proc /proc --root / --probes /etc/pulsar-agent/probes.json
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

INSTALLED_KB="$(du -sk "${STAGE}/usr" "${STAGE}/etc" "${STAGE}/lib" | awk '{s+=$1} END {print s}')"

cat > "${STAGE}/DEBIAN/control" <<EOF
Package: pulsar-agent
Version: ${VERSION}
Section: admin
Priority: optional
Architecture: ${ARCH}
Installed-Size: ${INSTALLED_KB}
Maintainer: Pulsar <https://github.com/murelux/pulsar>
Homepage: https://github.com/murelux/pulsar
Description: Lightweight zero-dependency server metrics and TCP latency collector
 Static Go collector for Pulsar status pages. Supports outbound HTTPS push
 mode with server-pushed probe configuration hot-reload and optional loopback
 pull mode for Cloudflare Tunnel VPC services.
EOF

cat > "${STAGE}/DEBIAN/conffiles" <<'EOF'
/etc/pulsar-agent/probes.json
EOF

cat > "${STAGE}/DEBIAN/postinst" <<'EOF'
#!/bin/sh
set -e

if [ "$1" = "configure" ] && command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  systemctl daemon-reload >/dev/null 2>&1 || true
  if [ -f /etc/pulsar-agent/agent.env ]; then
    systemctl enable pulsar-agent.service >/dev/null 2>&1 || true
    if systemctl is-active --quiet pulsar-agent.service; then
      systemctl restart pulsar-agent.service >/dev/null 2>&1 || true
    else
      systemctl start pulsar-agent.service >/dev/null 2>&1 || true
    fi
  else
    echo "pulsar-agent installed. Configure /etc/pulsar-agent/agent.env (or run install.sh) to start the service."
  fi
fi
EOF

cat > "${STAGE}/DEBIAN/prerm" <<'EOF'
#!/bin/sh
set -e

if { [ "$1" = "remove" ] || [ "$1" = "purge" ]; } && command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  systemctl stop pulsar-agent.service >/dev/null 2>&1 || true
  systemctl disable pulsar-agent.service >/dev/null 2>&1 || true
fi
EOF

cat > "${STAGE}/DEBIAN/postrm" <<'EOF'
#!/bin/sh
set -e

if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  systemctl daemon-reload >/dev/null 2>&1 || true
fi
if [ "$1" = "purge" ]; then
  rm -rf /etc/pulsar-agent
fi
EOF

chmod 0644 "${STAGE}/DEBIAN/control" "${STAGE}/DEBIAN/conffiles" "${STAGE}/lib/systemd/system/pulsar-agent.service"
chmod 0755 "${STAGE}/DEBIAN/postinst" "${STAGE}/DEBIAN/prerm" "${STAGE}/DEBIAN/postrm"

OUT_DEB="${OUT_DIR}/pulsar-agent_${VERSION}_${ARCH}.deb"
dpkg-deb --root-owner-group --build "$STAGE" "$OUT_DEB"
echo "Built ${OUT_DEB}"
