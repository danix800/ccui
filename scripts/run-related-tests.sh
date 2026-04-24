#!/usr/bin/env bash
set -euo pipefail

#
# Run only tests related to staged files. Used by the pre-commit hook
# to catch breakage early without running the full suite.
#
# - Backend (Jest):   --findRelatedTests
# - Frontend (Vitest): --related
#
# If no testable source files are staged, exits 0 immediately.
#

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_ROOT"

# Get staged files (Added, Copied, Modified, Renamed — not Deleted)
STAGED=$(git diff --cached --name-only --diff-filter=ACMR)

if [ -z "$STAGED" ]; then
  exit 0
fi

# Split into backend and frontend source files
BACKEND_FILES=""
FRONTEND_FILES=""

for f in $STAGED; do
  case "$f" in
    server/*.__tests__*) continue ;;  # skip test files themselves
    server/*.ts)         BACKEND_FILES="$BACKEND_FILES $f" ;;
    src/*.__tests__*)    continue ;;
    src/*.ts|src/*.tsx)   FRONTEND_FILES="$FRONTEND_FILES $f" ;;
  esac
done

EXIT_CODE=0

# Run backend related tests
if [ -n "$BACKEND_FILES" ]; then
  echo "🧪 Running backend tests related to staged files..."
  # shellcheck disable=SC2086
  if ! node --experimental-vm-modules node_modules/.bin/jest --findRelatedTests $BACKEND_FILES --passWithNoTests; then
    EXIT_CODE=1
  fi
fi

# Run frontend related tests
if [ -n "$FRONTEND_FILES" ]; then
  echo "🧪 Running frontend tests related to staged files..."
  # shellcheck disable=SC2086
  if ! npx vitest related $FRONTEND_FILES --run; then
    EXIT_CODE=1
  fi
fi

if [ $EXIT_CODE -ne 0 ]; then
  echo ""
  echo "❌ Related tests failed. Fix before committing."
fi

exit $EXIT_CODE
