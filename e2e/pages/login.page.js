import { expect } from '@playwright/test';
import { selectors, testCredentials, waitTimes } from '../fixtures/test-data.js';

export class LoginPage {
  constructor(page) {
    this.page = page;
    this.usernameInput = page.locator(selectors.usernameInput);
    this.passwordInput = page.locator(selectors.passwordInput);
    this.loginButton = page.locator(selectors.loginButton);
    this.loginForm = page.locator(selectors.loginForm);
    this.loginError = page.locator(selectors.loginError);
  }

  async goto() {
    await this.page.goto('/');
    await expect(this.loginForm).toBeVisible();
  }

  async login(username = testCredentials.username, password = testCredentials.password) {
    await this.usernameInput.fill(username);
    await this.passwordInput.fill(password);
    await this.loginButton.click();
  }

  async loginAndWaitForRedirect(username, password) {
    await this.login(username, password);
    // Wait for navigation to main page
    await this.page.waitForURL('**/main', { timeout: waitTimes.medium });
  }

  async expectLoginError() {
    await expect(this.loginError).toBeVisible();
  }

  async expectLoginFormVisible() {
    await expect(this.loginForm).toBeVisible();
  }

  async expectUsernameInputFocused() {
    await expect(this.usernameInput).toBeFocused();
  }

  async expectPasswordInputFocused() {
    await expect(this.passwordInput).toBeFocused();
  }

  async fillUsername(username) {
    await this.usernameInput.fill(username);
  }

  async fillPassword(password) {
    await this.passwordInput.fill(password);
  }

  async clickLogin() {
    await this.loginButton.click();
  }

  async expectLoginButtonDisabled() {
    await expect(this.loginButton).toBeDisabled();
  }

  async expectLoginButtonEnabled() {
    await expect(this.loginButton).toBeEnabled();
  }
}