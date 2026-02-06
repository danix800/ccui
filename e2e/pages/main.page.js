import { expect } from '@playwright/test';
import { selectors, waitTimes } from '../fixtures/test-data.js';

export class MainPage {
  constructor(page) {
    this.page = page;
    this.sidebar = page.locator(selectors.sidebar);
    this.projectsList = page.locator(selectors.projectsList);
    this.sessionsList = page.locator(selectors.sessionsList);
    this.newSessionButton = page.locator(selectors.newSessionButton);
    this.chatArea = page.locator(selectors.chatArea);
    this.messageInput = page.locator(selectors.messageInput);
    this.sendButton = page.locator(selectors.sendButton);
    this.settingsButton = page.locator(selectors.settingsButton);
    this.logoutButton = page.locator(selectors.logoutButton);
  }

  async goto() {
    await this.page.goto('/');
    await this.expectMainPageLoaded();
  }

  async expectMainPageLoaded() {
    await expect(this.sidebar).toBeVisible();
    // Chat area is only visible when a project is selected
    // When no project is selected, the "Choose Your Project" screen is shown instead
  }

  async expectChatAreaVisibleAfterProjectSelect() {
    // Wait for and verify chat area is visible after selecting a project
    await expect(this.chatArea).toBeVisible();
  }

  // Project management
  async expectProjectsListVisible() {
    await expect(this.projectsList).toBeVisible();
  }

  async getProjectItems() {
    return this.page.locator(selectors.projectItem);
  }

  async selectProject(projectName) {
    const projectItem = this.page.locator(selectors.projectItem, { hasText: projectName });
    await projectItem.click();
  }

  async expectProjectSelected(projectName) {
    const projectItem = this.page.locator(selectors.projectItem, { hasText: projectName });
    await expect(projectItem).toHaveAttribute('data-selected', 'true');
  }

  // Session management
  async expectSessionsListVisible() {
    await expect(this.sessionsList).toBeVisible();
  }

  async getSessionItems() {
    return this.page.locator(selectors.sessionItem);
  }

  async createNewSession() {
    await this.newSessionButton.click();
    // Wait for new session to appear in the list
    await this.page.waitForTimeout(waitTimes.short);
  }

  async selectSession(sessionName) {
    const sessionItem = this.page.locator(selectors.sessionItem, { hasText: sessionName });
    await sessionItem.click();
  }

  async expectSessionSelected(sessionName) {
    const sessionItem = this.page.locator(selectors.sessionItem, { hasText: sessionName });
    await expect(sessionItem).toHaveAttribute('data-selected', 'true');
  }

  async deleteSession(sessionName) {
    const sessionItem = this.page.locator(selectors.sessionItem, { hasText: sessionName });
    await sessionItem.click({ button: 'right' }); // Right-click for context menu

    const deleteOption = this.page.locator('[data-testid="delete-session-option"]');
    await deleteOption.click();

    // Confirm deletion if confirmation dialog appears
    const confirmButton = this.page.locator('[data-testid="confirm-delete-button"]');
    if (await confirmButton.isVisible()) {
      await confirmButton.click();
    }
  }

  // Chat functionality
  async expectChatAreaVisible() {
    await expect(this.chatArea).toBeVisible();
  }

  async sendMessage(message) {
    await this.messageInput.fill(message);
    await this.sendButton.click();
  }

  async expectMessageSent(message) {
    const messageItem = this.page.locator(selectors.messageItem, { hasText: message });
    await expect(messageItem).toBeVisible();
  }

  async waitForResponse() {
    // Wait for AI response to appear
    await this.page.waitForSelector(`${selectors.messageItem}[data-role="assistant"]`, {
      timeout: waitTimes.response
    });
  }

  async getLastMessage() {
    const messages = this.page.locator(selectors.messageItem);
    return messages.last();
  }

  async getMessageCount() {
    const messages = this.page.locator(selectors.messageItem);
    return await messages.count();
  }

  // Navigation
  async openSettings() {
    await this.settingsButton.click();
  }

  async logout() {
    await this.logoutButton.click();
    // Wait for redirect to login page
    await this.page.waitForURL('**/', { timeout: waitTimes.medium });
  }

  // Utility methods
  async waitForLoad() {
    await this.page.waitForLoadState('networkidle', { timeout: waitTimes.medium });
  }

  async expectNoErrors() {
    // Check for any error messages or toast notifications
    const errorToast = this.page.locator('[data-testid="error-toast"]');
    await expect(errorToast).not.toBeVisible();
  }
}