#!/bin/bash
# Visual Regression Testing Runner
# Usage: ./run-test.sh [baseline-session] [refactoring-session]

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BASELINE_SESSION="${1:-baseline-compare}"
REFACTORING_SESSION="${2:-refactoring-compare}"
OUTPUT_DIR="/tmp/visual-regression"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)

echo "=== Visual Regression Test ==="
echo "Baseline session: $BASELINE_SESSION"
echo "Refactoring session: $REFACTORING_SESSION"
echo "Output directory: $OUTPUT_DIR"
echo ""

# Create output directory
mkdir -p "$OUTPUT_DIR"

# Extract DOM from baseline
echo "[1/4] Extracting DOM from baseline..."
agent-browser eval "$(cat $SCRIPT_DIR/extract-dom.js)" --session "$BASELINE_SESSION" > "$OUTPUT_DIR/baseline-${TIMESTAMP}.json" 2>&1
if [ $? -ne 0 ]; then
    echo "ERROR: Failed to extract baseline DOM"
    exit 1
fi
echo "  Saved to $OUTPUT_DIR/baseline-${TIMESTAMP}.json"

# Extract DOM from refactoring
echo "[2/4] Extracting DOM from refactoring..."
agent-browser eval "$(cat $SCRIPT_DIR/extract-dom.js)" --session "$REFACTORING_SESSION" > "$OUTPUT_DIR/refactoring-${TIMESTAMP}.json" 2>&1
if [ $? -ne 0 ]; then
    echo "ERROR: Failed to extract refactoring DOM"
    exit 1
fi
echo "  Saved to $OUTPUT_DIR/refactoring-${TIMESTAMP}.json"

# Run comparison
echo "[3/4] Comparing DOM structures..."
node "$SCRIPT_DIR/compare-dom.js" \
    "$OUTPUT_DIR/baseline-${TIMESTAMP}.json" \
    "$OUTPUT_DIR/refactoring-${TIMESTAMP}.json" \
    "$OUTPUT_DIR/diff-report-${TIMESTAMP}.md"

# Also generate JSON for programmatic access
echo "[4/4] Generating JSON report..."
node "$SCRIPT_DIR/compare-dom.js" \
    "$OUTPUT_DIR/baseline-${TIMESTAMP}.json" \
    "$OUTPUT_DIR/refactoring-${TIMESTAMP}.json" \
    "$OUTPUT_DIR/diff-report-${TIMESTAMP}.json" \
    --json

echo ""
echo "=== Test Complete ==="
echo "Reports:"
echo "  Markdown: $OUTPUT_DIR/diff-report-${TIMESTAMP}.md"
echo "  JSON: $OUTPUT_DIR/diff-report-${TIMESTAMP}.json"
echo ""
echo "View report with: cat $OUTPUT_DIR/diff-report-${TIMESTAMP}.md"
