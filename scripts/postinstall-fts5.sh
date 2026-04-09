#!/bin/bash
# Postinstall hook: conditionally download FTS5 simple extension
# - Only downloads if the extension binary is not already present
# - Never fails the install (all errors are non-fatal)

set -u

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

detect_platform() {
  local os
  os=$(uname -s | tr '[:upper:]' '[:lower:]')
  local arch
  arch=$(uname -m)
  case "$os" in
    darwin) os="darwin" ;;
    linux) os="linux" ;;
    *) echo "" && return ;;
  esac
  case "$arch" in
    x86_64|amd64) arch="x64" ;;
    aarch64|arm64) arch="arm64" ;;
    *) echo "" && return ;;
  esac
  echo "${os}-${arch}"
}

PLATFORM=$(detect_platform)
if [ -z "$PLATFORM" ]; then
  echo "[fts5-simple] Skipped: unsupported platform ($(uname -s)/$(uname -m))"
  exit 0
fi

EXT_DIR="$PROJECT_DIR/server/extensions/fts5-simple/$PLATFORM"

# Determine expected library filename
case "$(uname -s)" in
  Darwin) LIB_FILE="libsimple.dylib" ;;
  *)      LIB_FILE="libsimple.so" ;;
esac

if [ -f "$EXT_DIR/$LIB_FILE" ]; then
  echo "[fts5-simple] Already installed at $EXT_DIR/$LIB_FILE — skipping download"
  exit 0
fi

echo "[fts5-simple] Extension not found, downloading..."
cd "$PROJECT_DIR"
bash scripts/download-fts5-simple.sh || {
  echo "[fts5-simple] WARNING: Download failed. Chinese FTS will fall back to trigram tokenizer."
  echo "[fts5-simple] You can retry later with: npm run fts:install"
  exit 0
}
