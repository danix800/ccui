import { test, expect } from '@playwright/test';
import { LoginPage } from './pages/login.page.js';
import { MainPage } from './pages/main.page.js';
import { SettingsPage } from './pages/settings.page.js';
import { testCredentials, waitTimes } from './fixtures/test-data.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test.describe('Settings Management', () => {
  let loginPage;
  let mainPage;
  let settingsPage;

  test.beforeEach(async ({ page }) => {
    loginPage = new LoginPage(page);
    mainPage = new MainPage(page);
    settingsPage = new SettingsPage(page);

    // Log in first
    await loginPage.goto();
    await loginPage.loginAndWaitForRedirect();
    await mainPage.expectMainPageLoaded();
  });

  test('should open settings modal when settings button is clicked', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();
  });

  test('should close settings modal when close button is clicked', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    await settingsPage.closeSettings();
    await settingsPage.expectSettingsModalHidden();
  });

  test('should close settings modal when clicking outside', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    // Click outside the modal
    await page.click('body', { position: { x: 10, y: 10 } });
    await settingsPage.expectSettingsModalHidden();
  });

  test('should close settings modal with Escape key', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    await page.keyboard.press('Escape');
    await settingsPage.expectSettingsModalHidden();
  });

  test('should change and save theme settings', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    // Change theme to dark
    await settingsPage.selectTheme('dark');
    await settingsPage.saveSettings();

    // Close and reopen to verify persistence
    await settingsPage.closeSettings();
    await mainPage.openSettings();

    await settingsPage.expectThemeSelected('dark');

    // Change back to light
    await settingsPage.selectTheme('light');
    await settingsPage.saveSettings();

    await settingsPage.closeSettings();
    await mainPage.openSettings();

    await settingsPage.expectThemeSelected('light');
  });

  test('should change AI model settings', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    // Available models might include: gpt-4, gpt-3.5-turbo, claude-3, etc.
    const modelOptions = page.locator('[data-testid="model-select"] option');
    const optionCount = await modelOptions.count();

    if (optionCount > 1) {
      const secondOption = await modelOptions.nth(1).textContent();
      await settingsPage.selectModel(secondOption);
      await settingsPage.saveSettings();

      // Verify persistence
      await settingsPage.closeSettings();
      await mainPage.openSettings();
      await settingsPage.expectModelSelected(secondOption);
    }
  });

  test('should adjust temperature setting', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    // Set temperature to 0.7
    await settingsPage.setTemperature(0.7);
    await settingsPage.saveSettings();

    // Verify persistence
    await settingsPage.closeSettings();
    await mainPage.openSettings();
    await settingsPage.expectTemperature(0.7);

    // Test boundary values
    await settingsPage.setTemperature(0);
    await settingsPage.saveSettings();
    await settingsPage.expectTemperature(0);

    await settingsPage.setTemperature(1);
    await settingsPage.saveSettings();
    await settingsPage.expectTemperature(1);
  });

  test('should set max tokens limit', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    await settingsPage.setMaxTokens(2048);
    await settingsPage.saveSettings();

    // Verify persistence
    await settingsPage.closeSettings();
    await mainPage.openSettings();
    await settingsPage.expectMaxTokens(2048);
  });

  test('should validate input ranges', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    // Test invalid temperature (over 1.0)
    await settingsPage.setTemperature(1.5);

    // Should show validation error
    await settingsPage.expectValidationError('Temperature must be between 0 and 1');

    // Test negative max tokens
    await settingsPage.setMaxTokens(-100);
    await settingsPage.expectValidationError('Max tokens must be positive');
  });

  test('should toggle auto-save setting', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    // Toggle auto-save on
    await settingsPage.toggleAutoSave();
    await settingsPage.expectAutoSaveEnabled();
    await settingsPage.saveSettings();

    // Verify persistence
    await settingsPage.closeSettings();
    await mainPage.openSettings();
    await settingsPage.expectAutoSaveEnabled();

    // Toggle off
    await settingsPage.toggleAutoSave();
    await settingsPage.expectAutoSaveDisabled();
    await settingsPage.saveSettings();

    // Verify persistence
    await settingsPage.closeSettings();
    await mainPage.openSettings();
    await settingsPage.expectAutoSaveDisabled();
  });

  test('should toggle notification settings', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    // Enable notifications
    await settingsPage.toggleNotifications();
    await settingsPage.expectNotificationsEnabled();
    await settingsPage.saveSettings();

    // Test persistence
    await settingsPage.closeSettings();
    await mainPage.openSettings();
    await settingsPage.expectNotificationsEnabled();

    // Disable notifications
    await settingsPage.toggleNotifications();
    await settingsPage.expectNotificationsDisabled();
    await settingsPage.saveSettings();
  });

  test('should reset settings to defaults', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    // Change multiple settings
    await settingsPage.selectTheme('dark');
    await settingsPage.setTemperature(0.9);
    await settingsPage.setMaxTokens(4096);
    await settingsPage.toggleAutoSave();

    // Reset to defaults
    await settingsPage.resetToDefaults();

    // Should be back to default values
    await settingsPage.expectThemeSelected('light'); // Assuming light is default
    await settingsPage.expectTemperature(0.7); // Assuming 0.7 is default
    await settingsPage.expectMaxTokens(2048); // Assuming 2048 is default
    await settingsPage.expectAutoSaveDisabled(); // Assuming disabled is default
  });

  test('should show confirmation dialog for destructive actions', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    // Change some settings first
    await settingsPage.setTemperature(0.9);

    // Try to reset
    const resetButton = page.locator('[data-testid="reset-settings-button"]');
    await resetButton.click();

    // Should show confirmation dialog
    const confirmationDialog = page.locator('[data-testid="reset-confirmation-dialog"]');
    await expect(confirmationDialog).toBeVisible();

    // Cancel reset
    const cancelButton = page.locator('[data-testid="cancel-reset-button"]');
    await cancelButton.click();

    // Settings should not be reset
    await settingsPage.expectTemperature(0.9);

    // Try again and confirm
    await resetButton.click();
    await expect(confirmationDialog).toBeVisible();

    const confirmButton = page.locator('[data-testid="confirm-reset-button"]');
    await confirmButton.click();

    // Settings should be reset
    await settingsPage.expectTemperature(0.7); // Back to default
  });

  test('should handle unsaved changes warning', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    // Make changes without saving
    await settingsPage.setTemperature(0.8);

    // Try to close without saving
    await settingsPage.closeSettingsButton.click();

    // Should show unsaved changes dialog
    const unsavedDialog = page.locator('[data-testid="unsaved-changes-dialog"]');
    if (await unsavedDialog.isVisible({ timeout: 1000 })) {
      // Cancel to go back to settings
      const cancelButton = page.locator('[data-testid="cancel-close-button"]');
      await cancelButton.click();

      // Should still be in settings
      await settingsPage.expectSettingsModalVisible();

      // Save changes
      await settingsPage.saveSettings();

      // Now close should work
      await settingsPage.closeSettings();
    }
  });

  test('should export settings as file', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    // Change some settings to export
    await settingsPage.setTemperature(0.8);
    await settingsPage.setMaxTokens(3000);
    await settingsPage.saveSettings();

    // Set up download listener
    const downloadPromise = page.waitForEvent('download');

    // Export settings
    await settingsPage.exportSettings();

    // Wait for download
    const download = await downloadPromise;

    // Check filename
    expect(download.suggestedFilename()).toMatch(/settings.*\.json/);

    // Download and check content
    const downloadPath = await download.path();
    if (downloadPath) {
      const settingsData = JSON.parse(fs.readFileSync(downloadPath, 'utf8'));

      expect(settingsData.temperature).toBe(0.8);
      expect(settingsData.maxTokens).toBe(3000);
    }
  });

  test('should import settings from file', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    // Create test settings file
    const testSettings = {
      theme: 'dark',
      temperature: 0.3,
      maxTokens: 1500,
      autoSave: true,
      notifications: false
    };

    const tempFile = path.join(__dirname, 'temp-settings.json');
    fs.writeFileSync(tempFile, JSON.stringify(testSettings));

    // Import settings
    await settingsPage.importSettings(tempFile);

    // Settings should be applied
    await settingsPage.expectThemeSelected('dark');
    await settingsPage.expectTemperature(0.3);
    await settingsPage.expectMaxTokens(1500);
    await settingsPage.expectAutoSaveEnabled();
    await settingsPage.expectNotificationsDisabled();

    // Clean up temp file
    fs.unlinkSync(tempFile);
  });

  test('should handle keyboard navigation in settings', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    // Tab through form elements
    await page.keyboard.press('Tab');

    // Should focus first form element
    const focusedElement = page.locator(':focus');
    await expect(focusedElement).toBeVisible();

    // Continue tabbing
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');

    // Should be able to change values with keyboard
    const temperatureSlider = page.locator('[data-testid="temperature-slider"]');
    if (await temperatureSlider.isFocused()) {
      await page.keyboard.press('ArrowRight'); // Increase temperature
      await page.keyboard.press('ArrowRight');
    }
  });

  test('should persist settings across browser sessions', async ({ page, context }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    // Set unique values
    await settingsPage.setTemperature(0.123);
    await settingsPage.setMaxTokens(1234);
    await settingsPage.saveSettings();
    await settingsPage.closeSettings();

    // Close browser and reopen
    await context.close();
    const newContext = await page.context().browser().newContext();
    const newPage = await newContext.newPage();

    const newLoginPage = new LoginPage(newPage);
    const newMainPage = new MainPage(newPage);
    const newSettingsPage = new SettingsPage(newPage);

    // Log in again
    await newLoginPage.goto();
    await newLoginPage.loginAndWaitForRedirect();
    await newMainPage.expectMainPageLoaded();

    // Check settings persistence
    await newMainPage.openSettings();
    await newSettingsPage.expectTemperature(0.123);
    await newSettingsPage.expectMaxTokens(1234);

    await newContext.close();
  });

  test('should apply theme changes immediately', async ({ page }) => {
    await mainPage.openSettings();
    await settingsPage.expectSettingsModalVisible();

    // Change to dark theme
    await settingsPage.selectTheme('dark');

    // Should apply immediately (without saving)
    const body = page.locator('body');
    await expect(body).toHaveClass(/dark|theme-dark/);

    // Change back to light
    await settingsPage.selectTheme('light');
    await expect(body).not.toHaveClass(/dark|theme-dark/);
  });

  test('should show settings loading state', async ({ page }) => {
    // Mock slow settings loading
    await page.route('**/api/settings', async route => {
      await page.waitForTimeout(2000);
      await route.continue();
    });

    await mainPage.openSettings();

    // Should show loading state
    const loadingIndicator = page.locator('[data-testid="settings-loading"]');
    await expect(loadingIndicator).toBeVisible();

    // Eventually show settings
    await settingsPage.expectSettingsModalVisible();
    await expect(loadingIndicator).not.toBeVisible();
  });
});