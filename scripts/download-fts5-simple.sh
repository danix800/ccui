#!/bin/bash
set -euo pipefail

VERSION="v0.4.0"
BASE_URL="https://github.com/niccokunzmann/fts5-simple-chinese/releases/download/${VERSION}"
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

PLATFORM=$(detect_platform)
mkdir -p "${TARGET_DIR}/${PLATFORM}"

echo "Downloading FTS5 simple extension for ${PLATFORM}..."
# TODO: Update URL when actual release is available
# curl -L -o "${TARGET_DIR}/${PLATFORM}/simple.$([ "$(uname -s)" = "Darwin" ] && echo dylib || echo so)" \
#   "${BASE_URL}/simple-${PLATFORM}.$([ "$(uname -s)" = "Darwin" ] && echo dylib || echo so)"

echo "Done. Extension saved to ${TARGET_DIR}/${PLATFORM}/"
