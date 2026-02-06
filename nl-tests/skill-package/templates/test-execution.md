# Test Execution Template

## Overview

This template guides AI Agent to execute natural language E2E test scripts using agent-browser.

---

## Execution Prompt Template

```
## Goal
Execute the specified natural language E2E test script using agent-browser.

## Test Script Location
${test_dir}/[ComponentName].test.md

## Task
1. **Get test environment configuration** (must execute first)
   ```bash
   # Get current environment config from dev server
   # Extract client_url from the output
   ```

2. Read test script file

3. Invoke `agent-browser` skill for usage guide

4. **Replace placeholders with actual values**:
   - `${client_url}` → URL from dev status
   - `${test_username}` → `test`
   - `${test_password}` → `test1234`

5. **Ensure prerequisites are met**

6. Execute tests according to script steps:
   - Use `agent-browser open [actual-URL] --session [session-name]` to open browser
   - Perform operations according to script (input, click, etc.)
   - Take screenshots at key steps for verification
   - Use `agent-browser close --session [session-name]` to close browser after test

## Output Format
```markdown
## Test Report: [ComponentName] Component

### Test 1: [Test Name]
- Status: Pass/Fail
- Step execution: ...
- Screenshot: [description or path]
- Issues (if any): ...

### Summary
...
```

## Important
- Every agent-browser command MUST include `--session [session-name]` parameter
- MUST close browser session after test completion
- If prerequisites not met, execute necessary preparation steps first
- If a test fails, record failure reason but continue executing next test
- **MUST execute ALL test scenarios in script**, not just the first one

## Auto-Retry Mechanism (Enhanced)

When element interaction fails, retry in this order:

1. **First attempt**: Use `agent-browser click @ref`
2. **Wait for DOM update**: `await new Promise(r => setTimeout(r, 500))` (after state change)
3. **Retry 1**: Refresh snapshot, re-get element reference, try again
4. **Retry 2**: Use backup CSS selector
5. **Retry 3**: **Semantic location** - Use AI to relocate based on element description
   ```bash
   agent-browser find "dark mode toggle button" --session [session-name]
   agent-browser click @found-element --session [session-name]
   ```
6. **Retry 4**: Use JS fallback `agent-browser exec 'document.querySelector(...).click()'`
7. **Final failure**: Record error, save screenshot, continue to next test

```
Enhanced retry flow pseudocode:
for attempt in [1, 2, 3, 4, 5]:
    if attempt == 1:
        try: agent-browser click @ref
    elif attempt == 2:
        sleep(500ms)  # Wait for DOM update
        agent-browser snapshot  # Refresh
        try: agent-browser click @new-ref
    elif attempt == 3:
        try: agent-browser click [backup-selector]
    elif attempt == 4:
        try: agent-browser find "semantic description"
             agent-browser click @found-element
    else:
        try: agent-browser exec 'JS fallback code'

    if success: break
    else: screenshot + log error
```

### State Change Waiting
**Prefer conditional waits over fixed waits**:

```bash
# ❌ Inefficient - fixed wait
agent-browser wait 500 --session [session-name]

# ✅ Efficient - conditional wait (returns immediately when condition met)
agent-browser wait --fn 'document.querySelector("[role=switch]").getAttribute("aria-checked") === "true"' --session [session-name]

# ✅ Efficient - wait for element
agent-browser wait "[role=switch][aria-checked=true]" --session [session-name]
```

**Only use fixed waits in these scenarios** (as last resort):

| Scenario | Wait Time | Description |
|----------|-----------|-------------|
| After theme switch | 300-500ms | CSS variable and class name update |
| After language switch | 500-800ms | i18n text re-render |
| Modal open/close | 300-500ms | Animation completion |
| Dropdown expand | 200-300ms | Animation completion |
| After form submit | 500-1000ms | API response and state update |

## Screenshot Strategy

**Minimize screenshots principle**:
| Node | Required | Purpose |
|------|----------|---------|
| Initial state | ⚠️ Optional | Only for first baseline creation |
| Failure point | ✅ Required | Debugging and analysis |
| Final state | ⚠️ Optional | Only when visual verification needed |

**Maximum 2 screenshots per test** (initial + final/failure)

Screenshot command:
```bash
agent-browser screenshot --session [session-name]
```

## Element Interaction Strategy

agent-browser element references (`@ref`) may become invalid after snapshot. When click/interaction fails, try in this order:

### 1. Prefer Direct Click
```bash
agent-browser click "@ref" --session [session-name]
```

### 2. On Failure Use CSS Selector + JavaScript
```bash
# Locate by aria-label
agent-browser exec 'document.querySelector("[aria-label=\"Toggle dark mode\"]").click()' --session [session-name]

# Locate by role
agent-browser exec 'document.querySelector("[role=\"switch\"]").click()' --session [session-name]

# Locate by data-testid (if available)
agent-browser exec 'document.querySelector("[data-testid=\"dark-mode-toggle\"]").click()' --session [session-name]
```

### 3. Input Field Interaction
```bash
# Focus and input
agent-browser exec 'const el = document.querySelector("input[name=\"username\"]"); el.focus(); el.value = "test";' --session [session-name]
```

### Common Selector Reference
| Element Type | Selector Example |
|--------------|------------------|
| Button | `button[aria-label="..."]`, `button:contains("text")` |
| Switch | `[role="switch"]`, `[aria-checked]` |
| Input | `input[name="..."]`, `input[placeholder="..."]` |
| Link | `a[href="..."]`, `a:contains("text")` |
```

---

## Visual Regression Execution

### First Run (Create Baselines)
```bash
# 1. Capture key state screenshot
agent-browser screenshot "${baseline_dir}/[ComponentName]/light-mode.png" --session [session-name]

# 2. Switch state and capture
agent-browser eval 'document.querySelector("[role=switch]").click()' --session [session-name]
agent-browser wait --fn 'document.documentElement.classList.contains("dark")' --session [session-name]
agent-browser screenshot "${baseline_dir}/[ComponentName]/dark-mode.png" --session [session-name]
```

### Subsequent Runs (Compare Verification)
```bash
# 1. Capture current state to temp directory
agent-browser screenshot "/tmp/current-light-mode.png" --session [session-name]

# 2. Execute visual comparison
node ${tools_dir}/visual-diff.js \
  --baseline "${baseline_dir}/[ComponentName]/light-mode.png" \
  --current "/tmp/current-light-mode.png" \
  --threshold 0.05 \
  --output "${report_dir}/[ComponentName]/diff-light-mode.png"

# Return codes: 0=pass, 1=fail (diff exceeds threshold), 2=error
```

### Visual Regression Execution Rules (Mandatory)

**Even if baseline was just created, MUST run visual-diff.js!**

Forbidden reasoning (prohibited):
- ❌ "Since baseline was just created, it must match, no need to compare"
- ❌ "This is first run, skip visual regression comparison"
- ❌ "Baseline and screenshot are same file, comparison is meaningless"

Correct approach:
- ✅ **Always run visual-diff.js**, regardless of whether baseline was just created
- ✅ This is a critical step to verify tool chain is working properly
- ✅ Running generates `-report.json` file, proving comparison was executed
- ✅ 0% difference is also a valid test result, must be recorded

**Mandatory execution checklist**:
```
□ visual-diff.js comparison executed for each baseline file
□ Each baseline generated reports/[ComponentName]/diff-xxx-report.json
□ All report files record difference percentage (including 0%)
□ Test summary includes visual regression results table
```

---

## Test Report Generation

### Required Report Files

Each component test **MUST** generate the following reports:

1. **Visual Regression Report** (JSON format)
   - Location: `${report_dir}/[ComponentName]/`
   - Naming: `diff-[baseline-name]-report.json`

2. **Test Summary Report** (Markdown format)
   - Location: `${report_dir}/[ComponentName]/summary.md`

### Test Summary Report Format

```markdown
# [ComponentName] Test Report

## Execution Info
- Execution time: [ISO timestamp]
- Total duration: [Xm Xs]
- Session name: [session-name]

## Test Results Summary

| Test | Status | Duration | Notes |
|------|--------|----------|-------|
| Test 1: xxx | ✅/❌ | Xs | - |
| Test 2: xxx | ✅/❌ | Xs | Used JS fallback |

## Visual Regression Results

| Baseline | Diff Rate | Threshold | Result |
|----------|-----------|-----------|--------|
| light-mode.png | 0% | 5% | ✅ |
| dark-mode.png | 0.5% | 5% | ✅ |

## Statistics
- Functional tests: X/Y passed
- Visual regression: X/Y passed
- Total tool calls: N
- Total screenshots: N

## Failure Details (if any)
[Detailed information and screenshot paths for failed tests]
```

---

## Timeout and Error Handling

### Per-Test Timeout Settings

| Test Type | Max Duration | Description |
|-----------|--------------|-------------|
| Simple verification (no login) | 60s | Page load + single verification |
| Tests requiring login | 90s | Including login flow |
| Complex interaction tests | 120s | Multi-step operations |
| Entire component test | 10min | Sum of all test cases |

### Timeout Handling Strategy

1. **Single test timeout**:
   - Screenshot current state
   - Record timeout error
   - Mark test as failed
   - **Continue to next test** (don't interrupt entire flow)

2. **Overall test timeout**:
   - Save completed test results
   - Generate partial report
   - Report timeout to AI Master

### Error Recovery Strategy

When test encounters error:

```
1. Capture error and screenshot
2. Try to close current agent-browser session
3. If serial execution mode, try to reopen session and continue
4. If independent execution mode, start next test directly
5. Record error details to report
```

---

## Test Progress Logging

### Log Output Format

When executing tests, output progress logs in this format:

```
[HH:MM:SS] 📋 Starting test: [ComponentName]
[HH:MM:SS] 🔄 Test 1/6: [TestName] - Starting
[HH:MM:SS] ✅ Test 1/6: [TestName] - Passed (Xs)
[HH:MM:SS] 🔄 Test 2/6: [TestName] - Starting
[HH:MM:SS] ❌ Test 2/6: [TestName] - Failed: [error reason]
[HH:MM:SS] 📸 Visual regression: light-mode.png - 0% diff ✅
[HH:MM:SS] 📊 Tests completed: 5/6 passed, total duration 3m 20s
```

### Key Progress Points

Must output logs at these nodes:
1. Test start (component name, test count)
2. Each test start/end (number, name, result)
3. Visual regression comparison result
4. Tests completed (summary statistics)

---

## Special Interaction Handling

### Overlay/Mask Layer Click
Overlays are usually semi-transparent cover layers, CSS selector may not click correctly. Use coordinate click:
```bash
# Calculate clickable area of overlay (usually outside the panel)
agent-browser click --position "50,300" --session [session-name]
```

### Dynamically Generated Elements
Dropdown menus, modals and other dynamic elements need snapshot refresh after operation:
```bash
agent-browser click @dropdown-button --session [session-name]
agent-browser snapshot --session [session-name]  # Refresh to get new elements
agent-browser click @menu-item --session [session-name]
```

### Input Field Interaction
Some input fields need focus before input:
```bash
agent-browser exec 'document.querySelector("input").focus()' --session [session-name]
agent-browser type "test input" --session [session-name]
```
