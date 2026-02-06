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
    // Allow more time for sidebar to appear after login redirect
    await expect(this.sidebar).toBeVisible({ timeout: 15000 });
    // Wait for the main loading state to complete
    await this.waitForLoadingToComplete();
  }

  async waitForLoadingToComplete() {
    // Wait for the "Loading Claude Code UI" text to disappear
    const loadingText = this.page.locator('text=Loading Claude Code UI');
    if (await loadingText.isVisible()) {
      await expect(loadingText).not.toBeVisible({ timeout: 30000 });
    }

    // Also wait for the "Choose Your Project" screen to appear, which indicates loading is done
    const chooseProjectText = this.page.locator('text=Choose Your Project');
    await expect(chooseProjectText).toBeVisible({ timeout: 30000 });
  }

  async expectChatAreaVisibleAfterProjectSelect() {
    // Wait for and verify chat area is visible after selecting a project
    await expect(this.chatArea).toBeVisible();
  }

  // Project management
  async expectProjectsListVisible() {
    await expect(this.projectsList).toBeVisible();
  }

  async createTestProject() {
    // Click the "New Project" button using text content since there's no data-testid
    const newProjectButton = this.page.locator('text=New Project');
    await newProjectButton.click();

    // Wait for the project creation modal to appear
    await this.page.waitForTimeout(1000);

    // Fill in the test-sessions directory path
    const pathInput = this.page.locator('input[placeholder*="path"], input[placeholder*="directory"]').first();
    await pathInput.fill('/Users/dingfei/Sources/claudecodeui/.claude-code-ui/test-sessions');

    // Click create or add button
    const createButton = this.page.locator('button:has-text("Create"), button:has-text("Add")').first();
    await createButton.click();

    // Wait for project to be added
    await this.page.waitForTimeout(2000);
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
    // Use .first() to avoid strict mode violation if message appears multiple times
    await expect(messageItem.first()).toBeVisible();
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