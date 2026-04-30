# E2E Testing Guide

## Overview

This directory contains end-to-end (E2E) tests for the Claude Code UI using Playwright. These tests verify the complete user workflows from login to chat interactions.

## Test Structure

```
e2e/
├── fixtures/
│   └── test-data.js          # Test data, selectors, and constants
├── pages/
│   ├── login.page.js         # Login page object model
│   ├── main.page.js          # Main application page object model
│   └── settings.page.js      # Settings modal page object model
├── auth.spec.js              # Authentication flow tests
├── projects.spec.js          # Project management tests
├── sessions.spec.js          # Session management tests
├── chat.spec.js              # Chat functionality tests
└── settings.spec.js          # Settings management tests
```

## Test Credentials

All tests use the standardized test credentials:

- **Username**: `test`
- **Password**: `test1234`

These credentials are automatically available in the test database.

## Running Tests

### Prerequisites

1. Make sure the dev server is running:

   ```bash
   npm run dev:start
   ```

2. Verify server is running:
   ```bash
   npm run dev:status
   ```

### Run Tests

```bash
# Run all E2E tests (headless)
npm run e2e

# Run tests with browser UI
npm run e2e:ui

# Run tests in headed mode (see browser)
npm run e2e:headed

# Run specific test file
npm run e2e auth.spec.js

# Run with debugging
npm run e2e:debug

# View test report
npm run e2e:report
```

### Browser Configuration

Tests run in Chromium by default. The configuration automatically:

- Reads the correct port from `.claude-code-ui/dev-server.json`
- Takes screenshots on failure
- Records video on failure
- Collects traces for debugging

## Test Categories

### Authentication Tests (`auth.spec.js`)

- Login form display and validation
- Successful login with valid credentials
- Error handling for invalid credentials
- Session persistence and expiration
- Logout functionality

### Project Management Tests (`projects.spec.js`)

- Project list display and interaction
- Project selection and navigation
- Error handling and empty states
- Context menus and tooltips

### Session Management Tests (`sessions.spec.js`)

- Creating and deleting sessions
- Session switching and persistence
- Context menus and renaming
- Session status indicators

### Chat Functionality Tests (`chat.spec.js`)

- Message sending and receiving
- Message formatting and display
- Real-time updates via WebSocket
- Error handling and retries
- Performance with many messages

### Settings Tests (`settings.spec.js`)

- Settings modal interaction
- Theme and appearance changes
- AI model configuration
- Temperature and token limits
- Import/export functionality
- Settings persistence

## Page Object Model

Tests use the Page Object Model pattern:

```javascript
// Example usage
const { LoginPage } = require('./pages/login.page.js');
const { MainPage } = require('./pages/main.page.js');

const loginPage = new LoginPage(page);
const mainPage = new MainPage(page);

await loginPage.goto();
await loginPage.loginAndWaitForRedirect();
await mainPage.expectMainPageLoaded();
```

## Best Practices

### Test Data

- Use constants from `fixtures/test-data.js`
- Avoid hardcoding selectors or test values
- Use semantic selectors (`data-testid`) when possible

### Error Handling

- Tests include network error simulation
- Graceful degradation scenarios
- Loading state verification

### Performance

- Tests run in parallel where possible
- Mock slow operations when needed
- Clean up resources after tests

### Debugging

- Use `page.screenshot()` for visual debugging
- Add `page.pause()` for interactive debugging
- Check browser console logs for JavaScript errors

## Common Issues

### Server Not Running

If tests fail with connection errors:

```bash
npm run dev:status
npm run dev:start  # if not running
```

### Port Conflicts

Tests automatically read ports from `.claude-code-ui/dev-server.json`. If there are conflicts, restart the dev server.

### Timeout Issues

Some tests wait for AI responses or network operations. Adjust timeouts in `fixtures/test-data.js` if needed.

### Browser Dependencies

Ensure Chromium is installed:

```bash
npx playwright install chromium
```

## Mock Data

Tests can mock API responses for predictable testing:

```javascript
await page.route('**/api/sessions', async (route) => {
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([
      /* mock data */
    ]),
  });
});
```

## Continuous Integration

For CI environments, use headless mode with these environment variables:

```bash
CI=true npm run e2e
```

The configuration automatically:

- Uses single worker in CI
- Increases retry count
- Disables video recording to save space

## Test Session Isolation

Each test gets a fresh browser context, ensuring:

- No shared authentication state
- Independent local storage
- Isolated cookies and session data

This ensures tests can run in any order without side effects.
