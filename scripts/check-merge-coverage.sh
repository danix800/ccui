#!/usr/bin/env bash
set -euo pipefail

#
# Run full test suite with coverage, then enforce incremental coverage on changed lines.
# Equivalent to the pre-merge-commit hook — use this before merging to main.
#
# Usage:
#   bash scripts/check-merge-coverage.sh [--threshold 90] [--base main]
#
# Passes all arguments through to check-diff-coverage.js.
#

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_ROOT"

echo "🧪 Running backend tests with coverage..."
npm run test:backend:coverage

echo ""
echo "🧪 Running frontend tests with coverage..."
npm run test:frontend:coverage

echo ""
echo "📊 Checking incremental coverage on changed lines..."
node scripts/check-diff-coverage.js "$@"
