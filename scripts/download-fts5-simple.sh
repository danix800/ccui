#!/bin/bash
set -euo pipefail

# Download wangfenjin/simple FTS5 Chinese tokenizer extension
# https://github.com/wangfenjin/simple

VERSION="v0.7.1"
BASE_URL="https://github.com/wangfenjin/simple/releases/download/${VERSION}"
TARGET_DIR="server/extensions/fts5-simple"

detect_platform() {
  local os=$(uname -s | tr '[:upper:]' '[:lower:]')
  local arch=$(uname -m)
  case "$os" in
    darwin) os="darwin" ;;
    linux) os="linux" ;;
    *) echo "Unsupported OS: $os" && exit 1 ;;
  esac
  case "$arch" in
    x86_64|amd64) arch="x64" ;;
    aarch64|arm64) arch="arm64" ;;
    *) echo "Unsupported arch: $arch" && exit 1 ;;
  esac
  echo "${os}-${arch}"
}

# Map our platform naming to wangfenjin/simple release asset naming
get_asset_name() {
  local platform="$1"
  case "$platform" in
    darwin-arm64) echo "libsimple-osx-arm64.zip" ;;
    darwin-x64)   echo "libsimple-osx-x64.zip" ;;
    linux-x64)    echo "libsimple-linux-ubuntu-latest.zip" ;;
    linux-arm64)  echo "libsimple-linux-ubuntu-24.04-arm.zip" ;;
    *) echo "No pre-built binary for platform: $platform" >&2 && exit 1 ;;
  esac
}

PLATFORM=$(detect_platform)
ASSET_NAME=$(get_asset_name "$PLATFORM")
DOWNLOAD_URL="${BASE_URL}/${ASSET_NAME}"
DEST_DIR="${TARGET_DIR}/${PLATFORM}"
TMP_ZIP="/tmp/fts5-simple-${PLATFORM}.zip"

echo "Platform:  ${PLATFORM}"
echo "Asset:     ${ASSET_NAME}"
echo "URL:       ${DOWNLOAD_URL}"
echo ""

# Download
echo "Downloading..."
curl -L -o "${TMP_ZIP}" "${DOWNLOAD_URL}"
echo "Downloaded $(du -h "${TMP_ZIP}" | cut -f1) to ${TMP_ZIP}"

# Extract to target directory
mkdir -p "${DEST_DIR}"
# Zip contains a top-level directory (e.g. libsimple-osx-arm64/), strip it
TMP_EXTRACT="/tmp/fts5-simple-extract-$$"
mkdir -p "${TMP_EXTRACT}"
unzip -o -q "${TMP_ZIP}" -d "${TMP_EXTRACT}"

# Move contents from the extracted subdirectory to our target
EXTRACTED_DIR=$(find "${TMP_EXTRACT}" -mindepth 1 -maxdepth 1 -type d | head -1)
if [ -z "${EXTRACTED_DIR}" ]; then
  echo "Error: unexpected zip structure" >&2
  exit 1
fi
cp -R "${EXTRACTED_DIR}"/* "${DEST_DIR}/"

# Cleanup temp files
rm -rf "${TMP_ZIP}" "${TMP_EXTRACT}"

# macOS: remove quarantine attribute to allow loading unsigned dylib
if [ "$(uname -s)" = "Darwin" ]; then
  echo "Removing macOS quarantine attribute..."
  xattr -dr com.apple.quarantine "${DEST_DIR}/" 2>/dev/null || true
fi

echo ""
echo "Installed FTS5 simple extension to ${DEST_DIR}/"
ls -la "${DEST_DIR}/"
echo ""
echo "Restart the server to activate Chinese tokenizer."
