import { test, expect } from '@playwright/test';
import { LoginPage } from './pages/login.page.js';
import { MainPage } from './pages/main.page.js';
import { testCredentials, waitTimes } from './fixtures/test-data.js';

test.describe('Authentication', () => {
  let loginPage;
  let mainPage;

  test.beforeEach(async ({ page }) => {
    loginPage = new LoginPage(page);
    mainPage = new MainPage(page);
    await loginPage.goto();
  });

  test('should display login form on page load', async ({ page }) => {
    await loginPage.expectLoginFormVisible();
    await loginPage.expectUsernameInputFocused();
  });

  test('should successfully log in with valid credentials', async ({ page }) => {
    await loginPage.loginAndWaitForRedirect();
    await mainPage.expectMainPageLoaded();
  });

  test('should show error message with invalid credentials', async ({ page }) => {
    await loginPage.login('invalid', 'credentials');
    await loginPage.expectLoginError();
    await loginPage.expectLoginFormVisible(); // Should stay on login page
  });

  test('should show error message with empty username', async ({ page }) => {
    await loginPage.login('', testCredentials.password);
    await loginPage.expectLoginError();
  });

  test('should show error message with empty password', async ({ page }) => {
    await loginPage.login(testCredentials.username, '');
    await loginPage.expectLoginError();
  });

  test('should handle form submission with Enter key', async ({ page }) => {
    await loginPage.fillUsername(testCredentials.username);
    await loginPage.fillPassword(testCredentials.password);

    // Press Enter in password field
    await page.keyboard.press('Enter');

    // Should redirect to main page
    await page.waitForURL('**/', { timeout: waitTimes.medium });
    await mainPage.expectMainPageLoaded();
  });

  test('should disable login button during submission', async ({ page }) => {
    // Mock slow network to see loading state
    await page.route('**/api/auth/login', async route => {
      await page.waitForTimeout(1000);
      await route.continue();
    });

    await loginPage.fillUsername(testCredentials.username);
    await loginPage.fillPassword(testCredentials.password);
    await loginPage.clickLogin();

    // Button should be disabled during request
    await loginPage.expectLoginButtonDisabled();

    // Clean up routes
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('should maintain form state after failed login', async ({ page }) => {
    const testUsername = 'testuser';
    await loginPage.fillUsername(testUsername);
    await loginPage.fillPassword('wrongpassword');
    await loginPage.clickLogin();

    await loginPage.expectLoginError();

    // Username should be preserved, password should be preserved too (actual behavior)
    const usernameValue = await loginPage.usernameInput.inputValue();
    const passwordValue = await loginPage.passwordInput.inputValue();

    expect(usernameValue).toBe(testUsername);
    expect(passwordValue).toBe('wrongpassword'); // Password is preserved in current implementation
  });

  test('should redirect to main page if already logged in', async ({ page }) => {
    // First, log in
    await loginPage.loginAndWaitForRedirect();
    await mainPage.expectMainPageLoaded();

    // Then try to go back to login page
    await page.goto('/');

    // Should redirect back to main page
    await page.waitForURL('**/', { timeout: waitTimes.medium });
    await mainPage.expectMainPageLoaded();
  });

  test.skip('should successfully log out', async ({ page }) => {
    // SKIP: Logout functionality is not yet implemented in the UI
    // Log in first
    await loginPage.loginAndWaitForRedirect();
    await mainPage.expectMainPageLoaded();

    // Log out
    await mainPage.logout();

    // Should be redirected to login page
    await loginPage.expectLoginFormVisible();
  });

  test('should preserve login state across page refresh', async ({ page }) => {
    // Log in
    await loginPage.loginAndWaitForRedirect();
    await mainPage.expectMainPageLoaded();

    // Refresh page
    await page.reload();

    // Should still be on main page
    await mainPage.expectMainPageLoaded();
  });

  test.skip('should handle session expiration gracefully', async ({ page }) => {
    // SKIP: Depends on logout functionality which is not yet implemented
    // Log in first
    await loginPage.loginAndWaitForRedirect();
    await mainPage.expectMainPageLoaded();

    // Mock session expiration by intercepting API calls
    await page.route('**/api/**', async route => {
      if (route.request().method() !== 'GET' || route.request().url().includes('/api/auth/')) {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Session expired' })
        });
      } else {
        await route.continue();
      }
    });

    // Try to perform an action that requires authentication
    await mainPage.createNewSession();

    // Should be redirected to login page
    await page.waitForURL('**/', { timeout: waitTimes.medium });
    await loginPage.expectLoginFormVisible();
  });

  test('should focus username input on load', async ({ page }) => {
    await loginPage.expectUsernameInputFocused();
  });

  test('should move focus to password field after typing username', async ({ page }) => {
    await loginPage.fillUsername(testCredentials.username);
    await page.keyboard.press('Tab');
    await loginPage.expectPasswordInputFocused();
  });
});