import { test, expect } from '@playwright/test';
import { LoginPage } from './pages/login.page.js';
import { MainPage } from './pages/main.page.js';
import { testCredentials, waitTimes, selectors } from './fixtures/test-data.js';

test.describe('Session Management', () => {
  let loginPage;
  let mainPage;

  test.beforeEach(async ({ page }) => {
    // Detect hard reloads (beforeunload fires on full page reload/navigation, not SPA route changes)
    await page.addInitScript(() => {
      window.__beforeUnloadCount = 0;
      window.addEventListener('beforeunload', () => {
        window.__beforeUnloadCount += 1;
      });
    });

    loginPage = new LoginPage(page);
    mainPage = new MainPage(page);

    // Log in and select a project
    await loginPage.goto();
    await loginPage.loginAndWaitForRedirect();
    await mainPage.expectMainPageLoaded();

    // Select first available project
    const projectItems = await mainPage.getProjectItems();
    const projectCount = await projectItems.count();

    if (projectCount > 0) {
      await projectItems.first().click();
      await page.waitForTimeout(waitTimes.short);
      await mainPage.expectSessionsListVisible();
    }
  });

  test('should display sessions list when project is selected', async ({ page }) => {
    await mainPage.expectSessionsListVisible();

    const sessionItems = await mainPage.getSessionItems();
    const sessionCount = await sessionItems.count();

    // Should have at least new session button visible
    await expect(mainPage.newSessionButton).toBeVisible();
  });

  test('should create new session when button is clicked', async ({ page }) => {
    const initialSessionItems = await mainPage.getSessionItems();
    const initialCount = await initialSessionItems.count();

    const initialUrl = page.url();
    await mainPage.createNewSession();

    // Wait for new session to appear
    await page.waitForTimeout(waitTimes.medium);

    const updatedSessionItems = await mainPage.getSessionItems();
    const updatedCount = await updatedSessionItems.count();

    expect(updatedCount).toBe(initialCount + 1);

    // Should not hard-reload the page while creating a session
    const beforeUnloadCount = await page.evaluate(() => window.__beforeUnloadCount);
    expect(beforeUnloadCount).toBe(0);

    // URL should adopt a real session id (and avoid temporary "new-session-*" identifiers)
    await expect(page).not.toHaveURL(initialUrl);
    await expect(page).toHaveURL(/\\/session\\//);
    expect(page.url()).not.toContain('new-session-');
  });

  test('should select session when clicked', async ({ page }) => {
    // Create a session first if none exist
    const sessionItems = await mainPage.getSessionItems();
    const sessionCount = await sessionItems.count();

    if (sessionCount === 0) {
      await mainPage.createNewSession();
      await page.waitForTimeout(waitTimes.medium);
    }

    const sessionsList = await mainPage.getSessionItems();
    const firstSession = sessionsList.first();
    const sessionName = await firstSession.textContent();

    await firstSession.click();
    await page.waitForTimeout(waitTimes.short);

    // Check if session is selected
    const selectedSession = page.locator(`${selectors.sessionItem}[data-selected="true"]`);
    await expect(selectedSession).toBeVisible();
  });

  test('should switch between sessions', async ({ page }) => {
    // Create two sessions
    await mainPage.createNewSession();
    await page.waitForTimeout(waitTimes.medium);

    await mainPage.createNewSession();
    await page.waitForTimeout(waitTimes.medium);

    const sessionItems = await mainPage.getSessionItems();
    const sessionCount = await sessionItems.count();

    if (sessionCount >= 2) {
      // Select first session
      const firstSession = sessionItems.first();
      await firstSession.click();
      await page.waitForTimeout(waitTimes.short);

      // Verify first session is selected
      let selectedSessions = page.locator(`${selectors.sessionItem}[data-selected="true"]`);
      expect(await selectedSessions.count()).toBe(1);

      // Select second session
      const secondSession = sessionItems.nth(1);
      await secondSession.click();
      await page.waitForTimeout(waitTimes.short);

      // Verify second session is now selected
      selectedSessions = page.locator(`${selectors.sessionItem}[data-selected="true"]`);
      expect(await selectedSessions.count()).toBe(1);
    }
  });

  test('should delete session via context menu', async ({ page }) => {
    // Create a session first
    await mainPage.createNewSession();
    await page.waitForTimeout(waitTimes.medium);

    const sessionItems = await mainPage.getSessionItems();
    const initialCount = await sessionItems.count();

    if (initialCount > 0) {
      const firstSession = sessionItems.first();
      const sessionName = await firstSession.textContent();

      // Right-click to open context menu
      await firstSession.click({ button: 'right' });

      const contextMenu = page.locator('[data-testid="session-context-menu"]');
      await expect(contextMenu).toBeVisible();

      const deleteOption = page.locator('[data-testid="delete-session-option"]');
      await deleteOption.click();

      // Handle confirmation dialog if it appears
      const confirmButton = page.locator('[data-testid="confirm-delete-button"]');
      if (await confirmButton.isVisible({ timeout: 1000 })) {
        await confirmButton.click();
      }

      await page.waitForTimeout(waitTimes.short);

      // Session count should decrease
      const updatedSessionItems = await mainPage.getSessionItems();
      const updatedCount = await updatedSessionItems.count();

      expect(updatedCount).toBe(initialCount - 1);
    }
  });

  test('should show session timestamp/last activity', async ({ page }) => {
    // Create a session first
    await mainPage.createNewSession();
    await page.waitForTimeout(waitTimes.medium);

    const sessionItems = await mainPage.getSessionItems();

    if (await sessionItems.count() > 0) {
      const firstSession = sessionItems.first();

      // Should show timestamp or "just now" type indicator
      const timestamp = firstSession.locator('[data-testid="session-timestamp"]');
      await expect(timestamp).toBeVisible();

      const timestampText = await timestamp.textContent();
      expect(timestampText).toMatch(/(just now|ago|\d+)/i);
    }
  });

  test('should display session status (active/idle)', async ({ page }) => {
    // Create a session first
    await mainPage.createNewSession();
    await page.waitForTimeout(waitTimes.medium);

    const sessionItems = await mainPage.getSessionItems();

    if (await sessionItems.count() > 0) {
      const firstSession = sessionItems.first();
      await firstSession.click();

      // Should show status indicator
      const statusIndicator = firstSession.locator('[data-testid="session-status"]');
      await expect(statusIndicator).toBeVisible();

      const statusText = await statusIndicator.textContent();
      expect(statusText).toMatch(/(active|idle|ready)/i);
    }
  });

  test('should rename session when edited', async ({ page }) => {
    // Create a session first
    await mainPage.createNewSession();
    await page.waitForTimeout(waitTimes.medium);

    const sessionItems = await mainPage.getSessionItems();

    if (await sessionItems.count() > 0) {
      const firstSession = sessionItems.first();
      const originalName = await firstSession.textContent();

      // Double-click to edit or use context menu
      await firstSession.dblclick();

      const editInput = page.locator('[data-testid="session-name-input"]');
      if (await editInput.isVisible({ timeout: 1000 })) {
        const newName = 'Renamed Session';
        await editInput.fill(newName);
        await editInput.press('Enter');

        await page.waitForTimeout(waitTimes.short);

        // Name should be updated
        const updatedName = await firstSession.textContent();
        expect(updatedName).toContain(newName);
      }
    }
  });

  test('should show session message count', async ({ page }) => {
    // Create a session and send a message
    await mainPage.createNewSession();
    await page.waitForTimeout(waitTimes.medium);

    const sessionItems = await mainPage.getSessionItems();

    if (await sessionItems.count() > 0) {
      const firstSession = sessionItems.first();
      await firstSession.click();
      await page.waitForTimeout(waitTimes.short);

      // Send a message
      await mainPage.sendMessage('Test message');
      await page.waitForTimeout(waitTimes.short);

      // Session should show message count
      const messageCount = firstSession.locator('[data-testid="session-message-count"]');
      await expect(messageCount).toBeVisible();

      const countText = await messageCount.textContent();
      expect(parseInt(countText)).toBeGreaterThan(0);
    }
  });

  test('should persist session across page refresh', async ({ page }) => {
    // Create and select a session
    await mainPage.createNewSession();
    await page.waitForTimeout(waitTimes.medium);

    const sessionItems = await mainPage.getSessionItems();

    if (await sessionItems.count() > 0) {
      const firstSession = sessionItems.first();
      const sessionName = await firstSession.textContent();
      await firstSession.click();
      await page.waitForTimeout(waitTimes.short);

      // Refresh page
      await page.reload();
      await mainPage.expectMainPageLoaded();

      // Select the same project
      const projectItems = await mainPage.getProjectItems();
      if (await projectItems.count() > 0) {
        await projectItems.first().click();
        await page.waitForTimeout(waitTimes.short);

        // Session should still exist and be selected
        const refreshedSessionItems = await mainPage.getSessionItems();
        const sessionExists = await refreshedSessionItems.locator(`text="${sessionName}"`).count() > 0;
        expect(sessionExists).toBeTruthy();
      }
    }
  });

  test('should handle session loading errors', async ({ page }) => {
    // Mock error response for sessions
    await page.route('**/api/sessions/**', async route => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Failed to load sessions' })
      });
    });

    // Try to create a new session
    await mainPage.newSessionButton.click();

    // Should show error state
    const errorMessage = page.locator('[data-testid="sessions-error-message"]');
    await expect(errorMessage).toBeVisible({ timeout: waitTimes.medium });

    const errorText = await errorMessage.textContent();
    expect(errorText).toContain('error');
  });

  test('should show empty state when no sessions exist', async ({ page }) => {
    // Mock empty sessions response
    await page.route('**/api/sessions/**', async route => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([])
        });
      } else {
        await route.continue();
      }
    });

    await page.reload();
    await mainPage.expectMainPageLoaded();

    // Select project
    const projectItems = await mainPage.getProjectItems();
    if (await projectItems.count() > 0) {
      await projectItems.first().click();
      await page.waitForTimeout(waitTimes.short);

      // Should show empty state with create session button
      const emptyState = page.locator('[data-testid="sessions-empty-state"]');
      await expect(emptyState).toBeVisible();

      await expect(mainPage.newSessionButton).toBeVisible();
    }
  });

  test('should limit number of sessions per project', async ({ page }) => {
    const maxSessions = 10; // Assume there's a limit

    // Create sessions up to the limit
    for (let i = 0; i < maxSessions + 2; i++) {
      await mainPage.newSessionButton.click();
      await page.waitForTimeout(500); // Shorter wait for this test
    }

    const sessionItems = await mainPage.getSessionItems();
    const sessionCount = await sessionItems.count();

    // Should not exceed the limit
    expect(sessionCount).toBeLessThanOrEqual(maxSessions);

    // Should show message about limit if exceeded
    const limitMessage = page.locator('[data-testid="sessions-limit-message"]');
    if (sessionCount >= maxSessions) {
      await expect(limitMessage).toBeVisible();
    }
  });
});
