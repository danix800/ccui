import { expect } from '@playwright/test';
import { selectors, waitTimes } from '../fixtures/test-data.js';

export class SettingsPage {
  constructor(page) {
    this.page = page;
    this.settingsModal = page.locator(selectors.settingsModal);
    this.saveSettingsButton = page.locator(selectors.saveSettingsButton);
    this.closeSettingsButton = page.locator(selectors.closeSettingsButton);
  }

  async expectSettingsModalVisible() {
    await expect(this.settingsModal).toBeVisible();
  }

  async expectSettingsModalHidden() {
    await expect(this.settingsModal).not.toBeVisible();
  }

  async saveSettings() {
    await this.saveSettingsButton.click();
    await this.page.waitForTimeout(waitTimes.short); // Wait for save operation
  }

  async closeSettings() {
    await this.closeSettingsButton.click();
    await this.expectSettingsModalHidden();
  }

  // Theme settings
  async selectTheme(theme) {
    const themeSelect = this.page.locator('[data-testid="theme-select"]');
    await themeSelect.selectOption(theme);
  }

  async expectThemeSelected(theme) {
    const themeSelect = this.page.locator('[data-testid="theme-select"]');
    await expect(themeSelect).toHaveValue(theme);
  }

  // Model settings
  async selectModel(model) {
    const modelSelect = this.page.locator('[data-testid="model-select"]');
    await modelSelect.selectOption(model);
  }

  async expectModelSelected(model) {
    const modelSelect = this.page.locator('[data-testid="model-select"]');
    await expect(modelSelect).toHaveValue(model);
  }

  // Temperature setting
  async setTemperature(temperature) {
    const temperatureSlider = this.page.locator('[data-testid="temperature-slider"]');
    await temperatureSlider.fill(temperature.toString());
  }

  async expectTemperature(temperature) {
    const temperatureSlider = this.page.locator('[data-testid="temperature-slider"]');
    await expect(temperatureSlider).toHaveValue(temperature.toString());
  }

  // Max tokens setting
  async setMaxTokens(maxTokens) {
    const maxTokensInput = this.page.locator('[data-testid="max-tokens-input"]');
    await maxTokensInput.fill(maxTokens.toString());
  }

  async expectMaxTokens(maxTokens) {
    const maxTokensInput = this.page.locator('[data-testid="max-tokens-input"]');
    await expect(maxTokensInput).toHaveValue(maxTokens.toString());
  }

  // Auto-save setting
  async toggleAutoSave() {
    const autoSaveCheckbox = this.page.locator('[data-testid="auto-save-checkbox"]');
    await autoSaveCheckbox.click();
  }

  async expectAutoSaveEnabled() {
    const autoSaveCheckbox = this.page.locator('[data-testid="auto-save-checkbox"]');
    await expect(autoSaveCheckbox).toBeChecked();
  }

  async expectAutoSaveDisabled() {
    const autoSaveCheckbox = this.page.locator('[data-testid="auto-save-checkbox"]');
    await expect(autoSaveCheckbox).not.toBeChecked();
  }

  // Notification settings
  async toggleNotifications() {
    const notificationsCheckbox = this.page.locator('[data-testid="notifications-checkbox"]');
    await notificationsCheckbox.click();
  }

  async expectNotificationsEnabled() {
    const notificationsCheckbox = this.page.locator('[data-testid="notifications-checkbox"]');
    await expect(notificationsCheckbox).toBeChecked();
  }

  async expectNotificationsDisabled() {
    const notificationsCheckbox = this.page.locator('[data-testid="notifications-checkbox"]');
    await expect(notificationsCheckbox).not.toBeChecked();
  }

  // Reset settings
  async resetToDefaults() {
    const resetButton = this.page.locator('[data-testid="reset-settings-button"]');
    await resetButton.click();

    // Confirm reset if confirmation dialog appears
    const confirmButton = this.page.locator('[data-testid="confirm-reset-button"]');
    if (await confirmButton.isVisible()) {
      await confirmButton.click();
    }

    await this.page.waitForTimeout(waitTimes.short);
  }

  // Export/Import settings
  async exportSettings() {
    const exportButton = this.page.locator('[data-testid="export-settings-button"]');
    await exportButton.click();
    // Note: File download handling would need additional setup
  }

  async importSettings(filePath) {
    const importInput = this.page.locator('[data-testid="import-settings-input"]');
    await importInput.setInputFiles(filePath);
    await this.page.waitForTimeout(waitTimes.short);
  }

  // Validation
  async expectSettingsValid() {
    // Check that no validation errors are displayed
    const validationError = this.page.locator('[data-testid="settings-validation-error"]');
    await expect(validationError).not.toBeVisible();
  }

  async expectValidationError(message) {
    const validationError = this.page.locator('[data-testid="settings-validation-error"]');
    await expect(validationError).toBeVisible();
    await expect(validationError).toContainText(message);
  }
}