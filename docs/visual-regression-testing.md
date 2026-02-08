# Visual Regression Testing Methodology

## Overview

This document describes the methodology for detecting and fixing visual regressions when refactoring frontend code. The goal is to ensure that UI changes maintain visual parity with the baseline version.

## Prerequisites

- Two browser sessions running:
  - **Baseline**: The reference version (e.g., `feature/v1-baseline` on port 5175)
  - **Refactoring**: The version being modified (e.g., `feature/refactoring` on port 5174)
- Both sessions navigated to the same page/state for comparison
- `agent-browser` tool available for DOM extraction

## Workflow

### Phase 1: Setup

1. Start both dev servers:
   ```bash
   # In v1-baseline worktree
   cd /Users/dingfei/Sources/claudecodeui/.worktrees/v1-baseline
   npm run dev  # Usually port 5175

   # In refactoring worktree
   cd /Users/dingfei/Sources/claudecodeui/.worktrees/refactoring
   npm run dev  # Usually port 5174
   ```

2. Open browser sessions:
   ```bash
   agent-browser open http://localhost:5175 --session baseline-compare
   agent-browser open http://localhost:5174 --session refactoring-compare
   ```

3. Navigate both to the same test page/state (e.g., login, select project, view specific session) or user might do this for you.

### Phase 2: DOM Extraction

Use the DOM extraction script to capture the full page structure from both versions:

```bash
# Extract from baseline
agent-browser eval "$(cat /tmp/extract-full-dom.js)" --session baseline-compare > /tmp/baseline-full-dom.json

# Extract from refactoring
agent-browser eval "$(cat /tmp/extract-full-dom.js)" --session refactoring-compare > /tmp/refactoring-full-dom.json
```

**DOM Extraction Script** (`/tmp/extract-full-dom.js`):
```javascript
(function extractFullDOM(maxDepth) {
  maxDepth = maxDepth || 15;

  function getStructure(el, depth, index) {
    if (depth > maxDepth || !el || el.nodeType !== 1) return null;

    var tag = el.tagName ? el.tagName.toLowerCase() : null;
    if (!tag) return null;
    if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'svg') return null;

    var classes = (el.className && el.className.toString ? el.className.toString() : '').trim();
    var id = el.id || '';

    var style = window.getComputedStyle(el);
    var visualStyles = {
      display: style.display,
      visibility: style.visibility,
      opacity: style.opacity,
      position: style.position,
      width: style.width,
      height: style.height,
      margin: style.margin,
      padding: style.padding,
      backgroundColor: style.backgroundColor,
      color: style.color,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      border: style.border,
      borderRadius: style.borderRadius,
      gap: style.gap,
      flexDirection: style.flexDirection,
      justifyContent: style.justifyContent,
      alignItems: style.alignItems
    };

    var textContent = '';
    for (var i = 0; i < el.childNodes.length; i++) {
      if (el.childNodes[i].nodeType === 3) {
        textContent += el.childNodes[i].textContent.trim();
      }
    }

    var children = [];
    var childElements = el.children || [];
    for (var j = 0; j < childElements.length; j++) {
      var child = getStructure(childElements[j], depth + 1, j);
      if (child) children.push(child);
    }

    return {
      tag: tag,
      depth: depth,
      index: index,
      id: id || undefined,
      class: classes || undefined,
      styles: visualStyles,
      text: textContent || undefined,
      childCount: children.length,
      children: children.length > 0 ? children : undefined
    };
  }

  var body = document.body;
  var structure = getStructure(body, 0, 0);
  return JSON.stringify(structure);
})()
```

### Phase 3: Comparison

Run the comparison tool to generate a diff report:

```bash
node /tmp/dom-compare-full.js /tmp/baseline-full-dom.json /tmp/refactoring-full-dom.json /tmp/dom-diff-report.md
```

**Comparison Tool** (`/tmp/dom-compare-full.js`): See appendix for full source.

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

- DOM extraction script: `/tmp/extract-full-dom.js`
- DOM comparison tool: `/tmp/dom-compare-full.js`
- Diff report output: `/tmp/dom-diff-report.md`

## Version History

| Date | Author | Changes |
|------|--------|---------|
| 2026-02-08 | AI Master | Initial methodology document |
