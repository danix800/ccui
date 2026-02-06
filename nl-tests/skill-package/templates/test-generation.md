# Test Script Generation Template

## Overview

This template guides AI Agent to analyze frontend components and generate natural language E2E test scripts.

---

## Environment Configuration

Test scripts use placeholders for environment-related configuration, which are dynamically replaced at execution time.

### Placeholder Reference

| Placeholder | Description | How to Get |
|-------------|-------------|------------|
| `${client_url}` | Frontend application URL | From dev server status |
| `${server_url}` | Backend API URL | From dev server status |
| `${test_username}` | Test account username | Default: `test` |
| `${test_password}` | Test account password | Default: `test1234` |

### Script Writing Rules

**DO NOT** hardcode URLs in test scripts, use placeholders:

```markdown
## Prerequisites
- Application is running at ${client_url}
- Logged in with test account (username: `${test_username}`, password: `${test_password}`)
```

---

## Generation Prompt Template

```
## Goal
Analyze the specified frontend component and generate a natural language E2E test script.

## Target Component
- [Component path, e.g., src/components/DarkModeToggle.jsx]

## Task
1. Read component code to understand:
   - Component purpose and functionality
   - User interaction points (buttons, inputs, shortcuts, etc.)
   - State changes and side effects
   - Success/failure conditions

2. Generate natural language test script in this format:
```markdown
# [ComponentName] Component Test Script

## Component Overview
[Brief description of component functionality]

## Execution Mode
- [ ] Serial execution (tests can reuse browser session and login state)
- [ ] Independent execution (each test needs separate browser session)

Selection criteria: If tests have state dependencies (e.g., test 2 depends on test 1 results), choose serial; otherwise choose independent.

---

# Test: [Test Scenario Name]

## Test Scenario (Gherkin)
```gherkin
Feature: [Feature Name]
  As a [User Role]
  I want to [Target Behavior]
  So that [Expected Value]

Scenario: [Scenario Name]
  Given [Precondition]
  When [User Action]
  Then [Expected Result]
  And [Additional Verification]
```

## Prerequisites
- [Required initial state]
- [Environment requirements]
- [If depends on other tests, clearly mark: Depends on "Test X" completion]

## Test Steps
1. [Specific operation description]
2. [Specific operation description]
...

## Expected Results
- [Verifiable result 1]
- [Verifiable result 2]

## Verification Methods
Provide at least one programmatically verifiable method:
- DOM check: `document.querySelector("[aria-checked]").getAttribute("aria-checked") === "true"`
- Class check: `document.documentElement.classList.contains("dark")`
- localStorage: `localStorage.getItem("theme") === "dark"`
- Network request: Check if specific API was called
- Visual verification: Screenshot comparison (as supplement)

**Batch Validation Optimization (Important)**:
Combine multiple validations into a **single eval call** to avoid multiple tool calls:

```bash
# ❌ Inefficient - one call per validation
agent-browser get attr @e1 aria-checked --session [session-name]
agent-browser eval 'document.documentElement.classList.contains("dark")' --session [session-name]
agent-browser eval 'localStorage.getItem("theme")' --session [session-name]

# ✅ Efficient - single call returns all validation results
agent-browser eval 'JSON.stringify({
  ariaChecked: document.querySelector("[role=switch]")?.getAttribute("aria-checked"),
  isDark: document.documentElement.classList.contains("dark"),
  theme: localStorage.getItem("theme"),
  isVisible: document.querySelector("[role=switch]")?.offsetHeight > 0
})' --session [session-name]
```

**Snapshot Refresh Strategy**:
- ✅ Need refresh: Page navigation, DOM structure changes (open modal, expand menu)
- ❌ No refresh needed: CSS class changes, attribute changes (theme switch, state toggle)

## Element Locators
| Element Description | Semantic Description | CSS Selector | Backup Locator | data-testid (Recommended) |
|---------------------|---------------------|--------------|----------------|---------------------------|
| [Element name] | [Semantic description for AI self-healing] | `[selector]` | `[backup selector or XPath]` | `[data-testid value]` |

**Locator Priority**: `data-testid` > `aria-label` > CSS class selector > Text content

## Self-Healing Strategy
When CSS selector fails, try in this order:
1. **Refresh snapshot**, re-get ref
2. **Use backup CSS selector**
3. **Semantic location**: Based on element description, let AI relocate in current DOM
   - Provide semantic description (e.g., "dark mode toggle button", "user avatar dropdown")
   - AI analyzes current page snapshot to find matching element
   - Use `agent-browser find "semantic description" --session [session-name]` command
4. **JavaScript fallback**: Execute DOM operation directly

## Interaction Strategy
| Operation | Preferred Method | Fallback (JS) | Retry Count | Wait Time |
|-----------|------------------|---------------|-------------|-----------|
| [Operation name] | `agent-browser click @ref` | `document.querySelector('[selector]').click()` | 2 | 500ms |

**Overlay Interaction**: For semi-transparent overlays, use coordinate click instead of selector:
```bash
agent-browser click --position "100,300" --session [session-name]
```

## Resource Dependencies
- [ ] Requires login
- [ ] Requires specific data
- [ ] Depends on previous test

## Cleanup Steps
[How to restore initial state after test, e.g., switch back to light mode, clear input, etc.]

## Estimated Time
[Estimated execution time, e.g., 30s/1min/2min]

## Screenshot Requirements
- [ ] Screenshot before test (initial state)
- [ ] Screenshot after key operations (state change)
- [ ] Screenshot at test end (final state)
- [ ] Must screenshot on failure (for debugging)

**Screenshot Optimization Strategy**:
- **Minimize screenshot count**: Maximum 2 per test (initial + final/failure)
- **Avoid mid-process screenshots**: Unless needed for visual regression comparison
- **Must screenshot on failure**: This is the only mandatory screenshot point

Screenshot naming convention: `[ComponentName]-[TestNumber]-[Step]-[Timestamp].png`

## Visual Regression Testing

### Directory Structure
```
${baseline_dir}/
└── [ComponentName]/          # Component baselines
    ├── light-mode.png        # Light mode baseline
    ├── dark-mode.png         # Dark mode baseline
    └── focus-state.png       # Focus state baseline
${report_dir}/                # Test reports (not committed to git)
└── [ComponentName]/
    ├── diff-light-mode.png   # Diff image
    └── report.json           # Test report
```

### Visual Regression Checkpoints

Mark nodes that need visual regression verification in test script:

```markdown
## Visual Regression Checkpoints
| Node | Baseline File | Threshold | Description |
|------|---------------|-----------|-------------|
| Initial light mode | `light-mode.png` | 0.05 | Component default state |
| After switch dark mode | `dark-mode.png` | 0.05 | State after theme switch |
| Focus state | `focus-state.png` | 0.03 | Keyboard focus ring visible |
```

### Threshold Settings
| Component Type | Threshold | Description |
|----------------|-----------|-------------|
| Icons/Buttons | 0.01-0.02 | Pixel-exact matching |
| Toggle switches | 0.03-0.05 | Allow minor anti-aliasing differences |
| Complex layouts | 0.05-0.10 | Allow font rendering differences |

## Notes
- [Special considerations]
- [Known interaction issues, e.g., need to use JS method for clicking]
```

## Output
Save test script to `${test_dir}/[ComponentName].test.md`

## Important
- Only read source code for analysis, do not modify any files
- Write script in Chinese (or target language)
- Steps should be specific enough to be executed by agent-browser
- Include positive and negative test scenarios
- **Prerequisites must be clear and actionable**
- **Must provide CSS selectors for elements**, not just descriptions
- **Must provide programmatic verification methods**, not just visual descriptions
- **Clarify test dependencies**, or ensure each test is completely independent
```

---

## Quality Checklist

### Selector Stability
- [ ] Avoid fragile selectors (nth-child, position index, dynamic ID)
- [ ] Prefer data-testid or aria-label
- [ ] Provide backup selectors and semantic descriptions
- [ ] Don't rely on specific CSS class names (may change with styling refactor)

### Wait Strategy
- [ ] Use conditional waits (wait --fn) instead of fixed waits
- [ ] Wait conditions are clearly verifiable
- [ ] Timeout is reasonable (not too long, not too short)
- [ ] Consider network latency and animation time

### Assertion Coverage
- [ ] Include positive tests (happy path)
- [ ] Include negative tests (error input, edge cases)
- [ ] Verify DOM state changes
- [ ] Verify data persistence (e.g., localStorage)
- [ ] Verify API calls (if applicable)

### Maintainability
- [ ] Test names clearly describe test purpose
- [ ] Step descriptions are specific and executable
- [ ] Dependencies clearly marked
- [ ] Cleanup steps are complete

### Execution Efficiency
- [ ] Use batch validation (single eval returns multiple results)
- [ ] Minimize screenshot count (≤2 per test)
- [ ] Avoid unnecessary snapshot refreshes
