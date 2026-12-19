#!/bin/sh
set -eu

# Generates a static Debian/Ubuntu APT repository from built .deb packages.
# Usage: sh agent/deb/build-apt-repo.sh <deb-dir> <repo-out-dir> <site-url>
# Env:
#   APT_GPG_KEY_ID   Key fingerprint/ID used to sign Release -> InRelease / Release.gpg
#   ALLOW_UNSIGNED=1 Only for local dry-run tests without GPG

if [ "$#" -ne 3 ]; then
  echo "Usage: $0 <deb-dir> <repo-out-dir> <site-url>" >&2
  exit 1
fi

DEB_DIR="$1"
REPO_DIR="$2"
SITE_URL="${3%/}"
SUITE="stable"
COMPONENT="main"

rm -rf "$REPO_DIR"
mkdir -p \
  "${REPO_DIR}/pool/${COMPONENT}/p/pulsar-agent" \
  "${REPO_DIR}/dists/${SUITE}/${COMPONENT}/binary-amd64" \
  "${REPO_DIR}/dists/${SUITE}/${COMPONENT}/binary-arm64"

cp "${DEB_DIR}"/*.deb "${REPO_DIR}/pool/${COMPONENT}/p/pulsar-agent/"

cd "$REPO_DIR"
for arch in amd64 arm64; do
  PKG_DIR="dists/${SUITE}/${COMPONENT}/binary-${arch}"
  dpkg-scanpackages --arch "$arch" "pool/${COMPONENT}" /dev/null > "${PKG_DIR}/Packages"
  gzip -9nc "${PKG_DIR}/Packages" > "${PKG_DIR}/Packages.gz"
done

apt-ftparchive \
  -o APT::FTPArchive::Release::Origin="Pulsar" \
  -o APT::FTPArchive::Release::Label="Pulsar" \
  -o APT::FTPArchive::Release::Suite="$SUITE" \
  -o APT::FTPArchive::Release::Codename="$SUITE" \
  -o APT::FTPArchive::Release::Architectures="amd64 arm64" \
  -o APT::FTPArchive::Release::Components="$COMPONENT" \
  -o APT::FTPArchive::Release::Description="Pulsar server metrics collector APT repository" \
  release "dists/${SUITE}" > "dists/${SUITE}/Release"

if [ -n "${APT_GPG_KEY_ID:-}" ]; then
  gpg --batch --yes --export "$APT_GPG_KEY_ID" > "${REPO_DIR}/pulsar-archive-keyring.gpg"
  gpg --batch --yes --pinentry-mode loopback \
    -u "$APT_GPG_KEY_ID" \
    --clearsign -o "dists/${SUITE}/InRelease" "dists/${SUITE}/Release"
  gpg --batch --yes --pinentry-mode loopback \
    -u "$APT_GPG_KEY_ID" \
    -abs -o "dists/${SUITE}/Release.gpg" "dists/${SUITE}/Release"
elif [ "${ALLOW_UNSIGNED:-0}" != "1" ]; then
  echo "APT_GPG_KEY_ID is required to sign the APT repository (set ALLOW_UNSIGNED=1 only for local tests)." >&2
  exit 1
fi

cat > "${REPO_DIR}/index.html" <<EOF
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Pulsar APT Repository</title>
  <style>
    body { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; max-width: 760px; margin: 48px auto; padding: 0 20px; line-height: 1.6; color: #1d2321; background: #f5f7f6; }
    pre { padding: 14px; border-radius: 8px; background: #e8ecea; overflow-x: auto; }
    h1 { font-size: 1.25rem; }
  </style>
</head>
<body>
  <h1>Pulsar APT Repository (Debian / Ubuntu)</h1>
  <p>添加签名源并安装 <code>pulsar-agent</code>：</p>
  <pre>curl -fsSL ${SITE_URL}/pulsar-archive-keyring.gpg | sudo tee /usr/share/keyrings/pulsar-archive-keyring.gpg >/dev/null
echo "deb [signed-by=/usr/share/keyrings/pulsar-archive-keyring.gpg] ${SITE_URL} stable main" | sudo tee /etc/apt/sources.list.d/pulsar.list >/dev/null
sudo apt update && sudo apt install -y pulsar-agent</pre>
  <p>之后随 <code>sudo apt update && sudo apt upgrade</code> 自动升级。</p>
</body>
</html>
EOF

echo "Generated APT repository at ${REPO_DIR}"
