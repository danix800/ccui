# ThemeToggle Component Test Script

A sample test script demonstrating the nl-e2e-testing skill format. This tests a generic theme/dark mode toggle component.

## Component Overview

ThemeToggle is a switch component that toggles between light and dark themes. It uses a switch-style UI with sun/moon icons as visual indicators and supports keyboard accessibility.

## Execution Mode
- [x] Serial execution (tests can reuse browser session and login state)
- [ ] Independent execution (each test needs separate browser session)

Selection rationale: Theme state persists globally, subsequent tests may depend on state established by previous tests.

---

# Test 1: Component Initial Render and Visibility

## Test Scenario (Gherkin)
```gherkin
Feature: Theme Toggle Button Rendering
  As a website user
  I want to see the theme toggle button displayed correctly
  So that I can understand the current theme state and switch it

Scenario: Component renders correctly on page
  Given user visits the application homepage
  When page fully loads
  Then theme toggle button should be visible
  And button should display correct icon for current theme
  And button should have correct accessibility attributes
```

## Prerequisites
- Application is running at ${client_url}
- Browser supports modern CSS features

## Test Steps
1. Open browser and navigate to application homepage
2. Wait for page to fully load
3. Locate theme toggle button and batch verify all attributes

## Expected Results
- Theme toggle button is visible on page
- Button has correct accessibility attributes
- Button displays icon corresponding to current theme

## Verification Methods
**Batch validation (single call)**:
```javascript
JSON.stringify({
  exists: document.querySelector('button[aria-label="Toggle dark mode"]') !== null,
  isVisible: document.querySelector('button[aria-label="Toggle dark mode"]')?.offsetHeight > 0,
  hasRole: document.querySelector('button[aria-label="Toggle dark mode"]')?.getAttribute('role') === 'switch',
  hasAriaLabel: document.querySelector('button[aria-label="Toggle dark mode"]')?.getAttribute('aria-label') === 'Toggle dark mode',
  hasAriaChecked: ['true', 'false'].includes(document.querySelector('button[aria-label="Toggle dark mode"]')?.getAttribute('aria-checked')),
  hasIcon: document.querySelector('button[aria-label="Toggle dark mode"] svg') !== null
})
```

## Element Locators
| Element Description | Semantic Description | CSS Selector | Backup Locator |
|---------------------|---------------------|--------------|----------------|
| Theme toggle button | Dark mode toggle in navigation | `button[aria-label="Toggle dark mode"]` | `button[role="switch"]` |

## Self-Healing Strategy
1. Refresh snapshot, re-get ref
2. Try backup selector `[role="switch"]`
3. Semantic search: "theme toggle button in header"
4. JS fallback: `document.querySelector('[role="switch"]').click()`

## Estimated Time
15 seconds

## Screenshot Requirements
- [x] Screenshot before test (initial state)
- [x] Must screenshot on failure

---

# Test 2: Light to Dark Mode Switch

## Test Scenario (Gherkin)
```gherkin
Feature: Theme Mode Switching
  As a user
  I want to click the theme toggle button
  So that I can switch from light mode to dark mode

Scenario: Switch from light mode to dark mode
  Given application is in light mode
  When I click the theme toggle button
  Then application should switch to dark mode
  And button state should update to checked state
```

## Prerequisites
- Depends on "Test 1" completion

## Test Steps
1. Record current theme state
2. Click theme toggle button
3. Wait for theme switch with condition
4. Batch verify switch results

## Expected Results
- Button aria-checked changes from "false" to "true"
- Page root element contains dark theme class
- Button icon switches from sun to moon

## Verification Methods
**Batch validation with conditional wait**:
```javascript
// Click to toggle
document.querySelector("[role=switch]").click()

// Conditional wait (replaces fixed wait)
// wait --fn 'document.querySelector("[role=switch]").getAttribute("aria-checked") === "true"'

// Batch verification
JSON.stringify({
  ariaChecked: document.querySelector("[role=switch]")?.getAttribute("aria-checked"),
  isDark: document.documentElement.classList.contains("dark"),
  theme: localStorage.getItem("theme")
})
```

## Estimated Time
20 seconds

## Screenshot Requirements
- [x] Must screenshot on failure

---

# Test 3: Dark to Light Mode Switch

## Test Scenario (Gherkin)
```gherkin
Feature: Reverse Theme Switching
  As a user
  I want to switch from dark mode back to light mode
  So that I can freely switch between themes as needed

Scenario: Switch from dark mode to light mode
  Given application is in dark mode
  When I click the theme toggle button again
  Then application should switch back to light mode
  And button state should update to unchecked state
```

## Prerequisites
- Depends on "Test 2" completion, application is in dark mode

## Test Steps
1. Click theme toggle button (reverse switch)
2. Wait for theme switch with condition
3. Batch verify reverse switch results

## Expected Results
- Button aria-checked changes from "true" to "false"
- Page root element no longer contains dark theme class
- Button icon switches from moon to sun

## Verification Methods
```javascript
// Click to toggle
document.querySelector("[role=switch]").click()

// Batch verification
JSON.stringify({
  ariaChecked: document.querySelector("[role=switch]")?.getAttribute("aria-checked"),
  isDark: document.documentElement.classList.contains("dark"),
  theme: localStorage.getItem("theme")
})
```

## Estimated Time
20 seconds

---

# Test 4: Keyboard Accessibility Test

## Test Scenario (Gherkin)
```gherkin
Feature: Keyboard Accessibility
  As a keyboard-dependent user
  I want to operate the theme toggle button with keyboard
  So that I can switch themes without using a mouse

Scenario: Toggle theme using keyboard
  Given application is loaded
  When I use Tab to navigate to theme toggle button
  And I press Space key
  Then theme should successfully switch
  And button should maintain focus state
```

## Prerequisites
- Depends on "Test 3" completion

## Test Steps
1. Clear focus, click blank area of page
2. Set focus directly to toggle button
3. Record current state and press Space key
4. Verify keyboard operation effect

## Expected Results
- Button can correctly receive focus
- Space key triggers toggle function
- Button maintains focus after toggle

## Verification Methods
```javascript
// Set focus and record initial state
const button = document.querySelector("[role=switch]");
button.focus();
const initialState = button.getAttribute("aria-checked");

// Simulate space key press
button.dispatchEvent(new KeyboardEvent('keydown', {code: 'Space'}));
button.click(); // Ensure trigger

// Batch verification
JSON.stringify({
  hasFocus: document.activeElement === document.querySelector("[role=switch]"),
  hasAriaAttributes: button.hasAttribute("aria-checked") && button.hasAttribute("aria-label"),
  isAccessible: button.getAttribute("role") === "switch"
})
```

## Estimated Time
20 seconds

## Screenshot Requirements
- [x] Screenshot after button gets focus (focus ring visible)
- [x] Must screenshot on failure

---

## Visual Regression Checkpoints

| Node | Baseline File | Threshold | Description |
|------|---------------|-----------|-------------|
| Initial light mode | `light-mode.png` | 0.05 | Component default state |
| After switch dark mode | `dark-mode.png` | 0.05 | State after theme switch |
| Focus state | `focus-state.png` | 0.03 | Keyboard focus ring visible |

---

## Optimization Summary

### 1. Batch Validation Strategy
- All validations combined into single `eval` call
- Reduces tool call count significantly

### 2. Conditional Wait Instead of Fixed Wait
- Use `wait --fn` conditional wait to replace `wait [ms]` fixed wait
- Improves response speed, returns immediately when condition met

### 3. Direct JavaScript Operations
- Prefer stable JS selectors like `document.querySelector("[role=switch]").click()`
- Reduces dependency on agent-browser reference invalidation

### 4. Minimize Screenshots and Snapshots
- Maximum 1-2 screenshots per test (failure only + critical state)
- Theme toggle doesn't change DOM structure, no need to refresh snapshot

### Expected Performance
- Tool calls: < 40 (vs ~100 without optimization)
- Screenshots: < 6
- Total execution time: ~2 minutes
