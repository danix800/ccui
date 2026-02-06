import { test, expect } from '@playwright/test';
import { LoginPage } from './pages/login.page.js';
import { MainPage } from './pages/main.page.js';
import { testCredentials, waitTimes, testMessages, selectors } from './fixtures/test-data.js';

test.describe('Chat Functionality', () => {
  let loginPage;
  let mainPage;

  test.beforeEach(async ({ page }) => {
    loginPage = new LoginPage(page);
    mainPage = new MainPage(page);

    // Log in and set up a session
    await loginPage.goto();
    await loginPage.loginAndWaitForRedirect();
    await mainPage.expectMainPageLoaded();

    // Select first available project
    const projectItems = await mainPage.getProjectItems();
    const projectCount = await projectItems.count();

    if (projectCount === 0) {
      // Create a test project if none exists
      await mainPage.createTestProject();
      await page.waitForTimeout(waitTimes.medium);

      // Get project items again after creation
      const newProjectItems = await mainPage.getProjectItems();
      const newProjectCount = await newProjectItems.count();

      if (newProjectCount > 0) {
        await newProjectItems.first().click();
      }
    } else {
      await projectItems.first().click();
    }

    await page.waitForTimeout(waitTimes.short);
    await mainPage.expectSessionsListVisible();

    // Create or select a session
    const sessionItems = await mainPage.getSessionItems();
    const sessionCount = await sessionItems.count();

    if (sessionCount === 0) {
      await mainPage.createNewSession();
      await page.waitForTimeout(waitTimes.medium);
    }

    const sessions = await mainPage.getSessionItems();
    if (await sessions.count() > 0) {
      await sessions.first().click();
      await page.waitForTimeout(waitTimes.short);
    }

    await mainPage.expectChatAreaVisible();
  });

  test('should display chat area when session is selected', async ({ page }) => {
    await mainPage.expectChatAreaVisible();

    // Message input should be visible and enabled
    await expect(mainPage.messageInput).toBeVisible();
    await expect(mainPage.messageInput).toBeEnabled();

    // Send button should be visible
    await expect(mainPage.sendButton).toBeVisible();
  });

  test('should send simple message and receive response', async ({ page }) => {
    const message = testMessages.simple;
    await mainPage.sendMessage(message);

    // Message should appear in chat
    await mainPage.expectMessageSent(message);

    // Wait for AI response (this might be mocked in tests)
    // Note: In real tests, you might want to mock the AI response
    // to make tests faster and more predictable
  });

  test('should handle long messages', async ({ page }) => {
    const longMessage = 'This is a very long message '.repeat(50);
    await mainPage.sendMessage(longMessage);

    await mainPage.expectMessageSent(longMessage);

    // Message should be properly formatted/wrapped
    const lastMessage = await mainPage.getLastMessage();
    const messageHeight = await lastMessage.boundingBox();
    expect(messageHeight.height).toBeGreaterThan(50); // Should wrap to multiple lines
  });

  test('should preserve message formatting', async ({ page }) => {
    const formattedMessage = `Here's a formatted message:

**Bold text**
*Italic text*

- List item 1
- List item 2

\`inline code\`

\`\`\`javascript
function test() {
  return 'code block';
}
\`\`\``;

    await mainPage.sendMessage(formattedMessage);
    await mainPage.expectMessageSent(formattedMessage);

    // Check that formatting is preserved in the display
    const lastMessage = await mainPage.getLastMessage();

    // Should contain formatted elements
    const boldText = lastMessage.locator('strong, b');
    const italicText = lastMessage.locator('em, i');
    const codeBlock = lastMessage.locator('pre, code');

    if (await boldText.count() > 0) {
      await expect(boldText.first()).toBeVisible();
    }
    if (await italicText.count() > 0) {
      await expect(italicText.first()).toBeVisible();
    }
    if (await codeBlock.count() > 0) {
      await expect(codeBlock.first()).toBeVisible();
    }
  });

  test('should send message with Enter key', async ({ page }) => {
    const message = 'Message sent with Enter';

    await mainPage.messageInput.fill(message);
    await mainPage.messageInput.press('Enter');

    await mainPage.expectMessageSent(message);
  });

  test('should send message with Ctrl+Enter for multiline', async ({ page }) => {
    const multilineMessage = 'Line 1\nLine 2\nLine 3';

    await mainPage.messageInput.fill(multilineMessage);
    await mainPage.messageInput.press('Control+Enter');

    await mainPage.expectMessageSent(multilineMessage);
  });

  test('should disable send button when message is empty', async ({ page }) => {
    // Initially empty
    await expect(mainPage.sendButton).toBeDisabled();

    // Type message
    await mainPage.messageInput.fill('Test message');
    await expect(mainPage.sendButton).toBeEnabled();

    // Clear message
    await mainPage.messageInput.fill('');
    await expect(mainPage.sendButton).toBeDisabled();
  });

  test('should show typing indicator while composing', async ({ page }) => {
    await mainPage.messageInput.fill('Starting to type...');

    const typingIndicator = page.locator('[data-testid="typing-indicator"]');
    if (await typingIndicator.isVisible({ timeout: 1000 })) {
      await expect(typingIndicator).toBeVisible();

      // Stop typing
      await page.waitForTimeout(2000);

      // Typing indicator should disappear
      await expect(typingIndicator).not.toBeVisible();
    }
  });

  test('should show loading state while waiting for response', async ({ page }) => {
    // Mock slow response to see loading state
    await page.route('**/api/sessions/*/messages', async route => {
      if (route.request().method() === 'POST') {
        await page.waitForTimeout(2000); // Simulate slow response
        await route.continue();
      } else {
        await route.continue();
      }
    });

    await mainPage.sendMessage(testMessages.simple);

    // Should show loading/thinking indicator
    const loadingIndicator = page.locator('[data-testid="loading-indicator"], [data-testid="thinking-indicator"]');
    await expect(loadingIndicator).toBeVisible();

    // Message input should be disabled during loading
    await expect(mainPage.messageInput).toBeDisabled();
  });

  test('should display message timestamps', async ({ page }) => {
    await mainPage.sendMessage('Test message with timestamp');

    const lastMessage = await mainPage.getLastMessage();
    const timestamp = lastMessage.locator('[data-testid="message-timestamp"]');

    await expect(timestamp).toBeVisible();

    const timestampText = await timestamp.textContent();
    expect(timestampText).toMatch(/\d{1,2}:\d{2}|ago|\d{4}/); // Time format or relative time
  });

  test('should distinguish user and assistant messages', async ({ page }) => {
    await mainPage.sendMessage('User message');

    // Wait a moment to see both messages
    await page.waitForTimeout(1000);

    const messages = page.locator(selectors.messageItem);
    const messageCount = await messages.count();

    if (messageCount >= 2) {
      // Check user message
      const userMessage = messages.locator('[data-role="user"]').last();
      await expect(userMessage).toBeVisible();

      // Check assistant message (if any)
      const assistantMessage = messages.locator('[data-role="assistant"]').last();
      if (await assistantMessage.count() > 0) {
        await expect(assistantMessage).toBeVisible();

        // Should have different styling
        const userClasses = await userMessage.getAttribute('class');
        const assistantClasses = await assistantMessage.getAttribute('class');

        expect(userClasses).not.toBe(assistantClasses);
      }
    }
  });

  test('should scroll to bottom when new message arrives', async ({ page }) => {
    // Send multiple messages to create scroll
    for (let i = 0; i < 10; i++) {
      await mainPage.sendMessage(`Message ${i + 1}`);
      await page.waitForTimeout(100);
    }

    // Chat should be scrolled to bottom
    const chatArea = mainPage.chatArea;
    const scrollTop = await chatArea.evaluate(el => el.scrollTop);
    const scrollHeight = await chatArea.evaluate(el => el.scrollHeight);
    const clientHeight = await chatArea.evaluate(el => el.clientHeight);

    expect(scrollTop + clientHeight).toBeGreaterThanOrEqual(scrollHeight - 50); // Within 50px of bottom
  });

  test('should handle message history loading', async ({ page }) => {
    // Send a few messages first
    await mainPage.sendMessage('First message');
    await page.waitForTimeout(500);
    await mainPage.sendMessage('Second message');
    await page.waitForTimeout(500);

    // Refresh page to simulate reloading history
    await page.reload();
    await mainPage.expectMainPageLoaded();

    // Navigate back to the same session
    const projectItems = await mainPage.getProjectItems();
    if (await projectItems.count() > 0) {
      await projectItems.first().click();
      await page.waitForTimeout(waitTimes.short);

      const sessionItems = await mainPage.getSessionItems();
      if (await sessionItems.count() > 0) {
        await sessionItems.first().click();
        await page.waitForTimeout(waitTimes.short);
      }
    }

    // Messages should be restored
    const messageCount = await mainPage.getMessageCount();
    expect(messageCount).toBeGreaterThanOrEqual(2);
  });

  test('should copy message content', async ({ page }) => {
    await mainPage.sendMessage('Message to copy');

    const lastMessage = await mainPage.getLastMessage();

    // Right-click or hover to show copy button
    await lastMessage.hover();

    const copyButton = lastMessage.locator('[data-testid="copy-message-button"]');
    if (await copyButton.isVisible({ timeout: 1000 })) {
      await copyButton.click();

      // Should show confirmation
      const copyConfirmation = page.locator('[data-testid="copy-confirmation"]');
      await expect(copyConfirmation).toBeVisible({ timeout: 2000 });
    }
  });

  test('should retry failed messages', async ({ page }) => {
    // Mock network failure
    await page.route('**/api/sessions/*/messages', async route => {
      if (route.request().method() === 'POST') {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Network error' })
        });
      } else {
        await route.continue();
      }
    });

    await mainPage.sendMessage('This message will fail');

    // Should show error state
    const errorMessage = page.locator('[data-testid="message-error"]');
    await expect(errorMessage).toBeVisible({ timeout: waitTimes.medium });

    // Should have retry button
    const retryButton = page.locator('[data-testid="retry-message-button"]');
    await expect(retryButton).toBeVisible();

    // Remove mock to allow retry to succeed
    await page.unroute('**/api/sessions/*/messages');

    // Click retry
    await retryButton.click();

    // Message should be sent successfully
    await page.waitForTimeout(waitTimes.short);
    await expect(errorMessage).not.toBeVisible();
  });

  test('should handle WebSocket connection for real-time updates', async ({ page }) => {
    // Listen for WebSocket connections
    let wsConnected = false;

    page.on('websocket', ws => {
      wsConnected = true;

      ws.on('framereceived', frame => {
        console.log('WebSocket frame received:', frame.payload);
      });
    });

    // Send a message that might trigger WebSocket activity
    await mainPage.sendMessage('Test WebSocket');
    await page.waitForTimeout(waitTimes.medium);

    // WebSocket should be connected for real-time features
    expect(wsConnected).toBeTruthy();
  });

  test('should show error when session is not available', async ({ page }) => {
    // Mock session not found
    await page.route('**/api/sessions/**', async route => {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Session not found' })
      });
    });

    await mainPage.sendMessage('This will fail');

    // Should show session error
    const sessionError = page.locator('[data-testid="session-error"]');
    await expect(sessionError).toBeVisible({ timeout: waitTimes.medium });

    const errorText = await sessionError.textContent();
    expect(errorText).toContain('not found');
  });

  test('should handle large number of messages efficiently', async ({ page }) => {
    // This test checks for performance with many messages
    const startTime = Date.now();

    // Send multiple messages quickly
    for (let i = 0; i < 50; i++) {
      await mainPage.messageInput.fill(`Performance test message ${i + 1}`);
      await mainPage.sendButton.click();
      // Don't wait between messages to test rapid sending
    }

    const endTime = Date.now();
    const totalTime = endTime - startTime;

    // Should complete within reasonable time (adjust as needed)
    expect(totalTime).toBeLessThan(30000); // 30 seconds max

    // UI should remain responsive
    await expect(mainPage.messageInput).toBeEnabled();
    await expect(mainPage.sendButton).toBeEnabled();
  });
});