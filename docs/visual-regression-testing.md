# Visual Regression Testing Methodology

## Overview

This document describes the methodology for detecting and fixing visual regressions when refactoring frontend code. The goal is to ensure that UI changes maintain visual parity with the baseline version.

## Prerequisites

- Two browser sessions running:
  - **Baseline**: The reference version (e.g., `feature/v1-baseline` on port 5175)
  - **Refactoring**: The version being modified (e.g., `feature/refactoring` on port 5174)
  - **Note**: Ports are dynamically allocated. Check `.dev-server.json` in each worktree for actual ports.
- Both sessions navigated to the same page/state for comparison
- `agent-browser` tool available for DOM extraction

## Workflow

### Phase 1: Setup

1. Start both dev servers:
   ```bash
   # In v1-baseline worktree
   cd /Users/dingfei/Sources/claudecodeui/.worktrees/v1-baseline
   npm run dev  # Check .dev-server.json for actual port

   # In refactoring worktree
   cd /Users/dingfei/Sources/claudecodeui/.worktrees/refactoring
   npm run dev  # Check .dev-server.json for actual port
   ```

2. Open browser sessions:
   ```bash
   agent-browser open http://localhost:5175 --session baseline-compare
   agent-browser open http://localhost:5174 --session refactoring-compare
   ```

3. Navigate both to the same test page/state (e.g., login, select project, view specific session) or user might do this for you.

### Phase 2: DOM Extraction

Use the DOM extraction helper script to capture the full page structure from both versions:

```bash
# Extract from baseline
./scripts/visual-regression/extract-dom-inline.sh baseline-compare > /tmp/baseline-full-dom.json

# Extract from refactoring
./scripts/visual-regression/extract-dom-inline.sh refactoring-compare > /tmp/refactoring-full-dom.json
```

**DOM Extraction Helper**: Located at `scripts/visual-regression/extract-dom-inline.sh`. This helper avoids shell escaping issues that occur when using `$(cat scripts/visual-regression/extract-dom.js)`.

**Note**: The inline approach is used because shell variable interpolation causes issues with `$` characters in the JavaScript code when using `$(cat extract-dom.js)`.

### Phase 3: Comparison

Run the comparison tool to generate a diff report:

```bash
node scripts/visual-regression/compare-dom.cjs /tmp/baseline-full-dom.json /tmp/refactoring-full-dom.json /tmp/dom-diff-report.md
```

**Comparison Tool**: Located at `scripts/visual-regression/compare-dom.cjs` (renamed from .js to .cjs to force CommonJS mode due to project having `"type": "module"`).

### Alternative: Automated Test Runner

For convenience, you can use the automated test runner that performs phases 2 and 3 in one command:

```bash
./scripts/visual-regression/run-test.sh baseline-compare refactoring-compare
```

This script will:
1. Extract DOM from both browser sessions
2. Run the comparison automatically
3. Generate both markdown and JSON reports with timestamps
4. Save all files to `/tmp/visual-regression/` with unique filenames

**Output**:
- Markdown report: `/tmp/visual-regression/diff-report-YYYYMMDD_HHMMSS.md`
- JSON report: `/tmp/visual-regression/diff-report-YYYYMMDD_HHMMSS.json`
- DOM extracts: `/tmp/visual-regression/baseline-YYYYMMDD_HHMMSS.json` and `/tmp/visual-regression/refactoring-YYYYMMDD_HHMMSS.json`

### Phase 4: Analysis

The diff report categorizes differences by type:

| Type | Priority | Description |
|------|----------|-------------|
| `STYLE_CHANGED` | High | Computed CSS values differ (colors, spacing, layout) |
| `CLASS_CHANGED` | High | Tailwind/CSS classes differ |
| `TAG_CHANGED` | Medium | HTML element type changed |
| `CHILD_COUNT_CHANGED` | Medium | Number of child elements differs |
| `ADDED_IN_REFACTORING` | Low | New elements in refactoring |
| `REMOVED_IN_REFACTORING` | High | Elements missing in refactoring |

**Triage Process**:

1. **Critical (fix immediately)**: `STYLE_CHANGED` affecting colors, visibility, layout
2. **Important (fix soon)**: `CLASS_CHANGED` with visual impact, `REMOVED_IN_REFACTORING`
3. **Review needed**: Structural changes that may be intentional refactoring
4. **Acceptable**: Minor spacing differences, animation-related classes

### Phase 5: Fix Dispatch

For each identified issue:

1. **Locate the component**: Use the DOM path to identify the React component
2. **Compare source code**: Check baseline vs refactoring implementation
3. **Apply fix**: Match baseline styling/structure
4. **Verify**: Re-run DOM extraction and comparison

**Task Template for AI Master**:

```javascript
create_session({
  project_path: "/Users/dingfei/Sources/claudecodeui/.worktrees/refactoring",
  initial_message: `## Visual Regression Fix

### Issue
[Description from diff report]

### Location
- DOM Path: [path from report]
- Likely Component: [component name]

### Baseline Reference
[Relevant code from baseline]

### Expected Fix
[What needs to change]

### Verification
After fix, confirm the DOM structure matches baseline.`,
  model: "claude-sonnet-4-20250514",
  permission_mode: "bypass_all"
})
```

### Phase 6: Verification

After fixes are applied:

1. Refresh both browser sessions
2. Re-extract DOM from both versions
3. Re-run comparison
4. Confirm difference count decreased or reached zero for the fixed areas

## Test Scenarios

### Minimum Test Coverage

| Page/State | Description |
|------------|-------------|
| Login page | Before authentication |
| Project list | After login, sidebar visible |
| Empty session | New session, no messages |
| User message | Session with user message bubble |
| Assistant message | Claude response with text |
| Tool message | Tool use (Edit, Bash, TodoWrite, etc.) |
| Error message | Error state display |
| Settings modal | Settings dialog open |

### Recommended Test Credentials

- Username: `test`
- Password: `test1234`
- Test project path: `/Users/dingfei/Sources/claudecodeui/.claude-code-ui/test-sessions`

## AI Master Orchestration

When running full visual regression testing:

1. **Create extraction session**: Extract DOM from both browsers
2. **Run comparison**: Generate diff report
3. **Triage differences**: Group by component/severity
4. **Dispatch fix tasks**: Create sessions with `bypass_all` mode
5. **Verify fixes**: Re-run comparison after each batch
6. **Iterate**: Repeat until all critical differences resolved

**Session Parameters**:
```javascript
{
  project_path: "/Users/dingfei/Sources/claudecodeui/.worktrees/refactoring",
  permission_mode: "bypass_all",  // Required for fix tasks
  model: "claude-sonnet-4-20250514"  // or opus for complex fixes
}
```

## Appendix: Tool Scripts Location

- DOM extraction helper: `scripts/visual-regression/extract-dom-inline.sh` (executable script)
- DOM extraction JavaScript: `scripts/visual-regression/extract-dom.js` (raw JavaScript for reference)
- DOM comparison tool: `scripts/visual-regression/compare-dom.cjs` (CommonJS module)
- Test runner script: `scripts/visual-regression/run-test.sh` (automated workflow)
- Diff report output: `/tmp/visual-regression/diff-report-YYYYMMDD_HHMMSS.md`

## Version History

| Date | Author | Changes |
|------|--------|---------|
| 2026-02-09 | AI Master | Fixed ES module errors: renamed compare-dom.js to .cjs, created extract-dom-inline.sh helper to avoid shell escaping, updated run-test.sh |
| 2026-02-09 | AI Master | Fixed script paths to use committed scripts, added run-test.sh docs, removed inline code |
| 2026-02-08 | AI Master | Initial methodology document |
