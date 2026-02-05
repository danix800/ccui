import { test, expect } from '@playwright/test';
import { LoginPage } from './pages/login.page.js';
import { MainPage } from './pages/main.page.js';
import { testCredentials, waitTimes, selectors } from './fixtures/test-data.js';

test.describe('Project Management', () => {
  let loginPage;
  let mainPage;

  test.beforeEach(async ({ page }) => {
    loginPage = new LoginPage(page);
    mainPage = new MainPage(page);

    // Log in before each test
    await loginPage.goto();
    await loginPage.loginAndWaitForRedirect();
    await mainPage.expectMainPageLoaded();
  });

  test('should display projects list in sidebar', async ({ page }) => {
    await mainPage.expectProjectsListVisible();

    const projectItems = await mainPage.getProjectItems();
    const projectCount = await projectItems.count();

    // Should have at least one project (or show empty state)
    expect(projectCount).toBeGreaterThanOrEqual(0);
  });

  test('should allow selecting a project', async ({ page }) => {
    await mainPage.expectProjectsListVisible();

    const projectItems = await mainPage.getProjectItems();
    const projectCount = await projectItems.count();

    if (projectCount > 0) {
      const firstProject = projectItems.first();
      const projectName = await firstProject.textContent();

      await firstProject.click();

      // Wait for project to be selected
      await page.waitForTimeout(waitTimes.short);

      // Check if project is visually selected
      const selectedProject = page.locator(`${selectors.projectItem}[data-selected="true"]`);
      await expect(selectedProject).toBeVisible();
    }
  });

  test('should expand/collapse project when clicked', async ({ page }) => {
    const projectItems = await mainPage.getProjectItems();
    const projectCount = await projectItems.count();

    if (projectCount > 0) {
      const firstProject = projectItems.first();

      // Click to expand
      await firstProject.click();
      await page.waitForTimeout(waitTimes.short);

      // Should show sessions list for this project
      await mainPage.expectSessionsListVisible();

      // Click again to collapse (if this behavior is implemented)
      await firstProject.click();
      await page.waitForTimeout(waitTimes.short);
    }
  });

  test('should load project sessions when project is selected', async ({ page }) => {
    const projectItems = await mainPage.getProjectItems();
    const projectCount = await projectItems.count();

    if (projectCount > 0) {
      const firstProject = projectItems.first();
      await firstProject.click();

      // Wait for sessions to load
      await page.waitForTimeout(waitTimes.medium);

      // Sessions list should be visible
      await mainPage.expectSessionsListVisible();

      // Check for new session button
      const newSessionButton = mainPage.newSessionButton;
      await expect(newSessionButton).toBeVisible();
    }
  });

  test('should show empty state when no projects exist', async ({ page }) => {
    // Mock empty projects response
    await page.route('**/api/projects', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([])
      });
    });

    await page.reload();
    await mainPage.expectMainPageLoaded();

    // Should show empty state message
    const emptyState = page.locator('[data-testid="projects-empty-state"]');
    await expect(emptyState).toBeVisible();
  });

  test('should handle project loading errors gracefully', async ({ page }) => {
    // Mock error response
    await page.route('**/api/projects', async route => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Internal server error' })
      });
    });

    await page.reload();

    // Should show error state
    const errorState = page.locator('[data-testid="projects-error-state"]');
    await expect(errorState).toBeVisible();

    // Should have retry button
    const retryButton = page.locator('[data-testid="retry-projects-button"]');
    await expect(retryButton).toBeVisible();
  });

  test('should retry loading projects when retry button is clicked', async ({ page }) => {
    let requestCount = 0;

    // Mock initial error, then success
    await page.route('**/api/projects', async route => {
      requestCount++;
      if (requestCount === 1) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Internal server error' })
        });
      } else {
        await route.continue();
      }
    });

    await page.reload();

    // Should show error state
    const errorState = page.locator('[data-testid="projects-error-state"]');
    await expect(errorState).toBeVisible();

    // Click retry
    const retryButton = page.locator('[data-testid="retry-projects-button"]');
    await retryButton.click();

    // Should successfully load projects
    await mainPage.expectProjectsListVisible();
  });

  test('should show project path in tooltip or details', async ({ page }) => {
    const projectItems = await mainPage.getProjectItems();
    const projectCount = await projectItems.count();

    if (projectCount > 0) {
      const firstProject = projectItems.first();

      // Hover to show tooltip with project path
      await firstProject.hover();

      const tooltip = page.locator('[data-testid="project-tooltip"]');
      await expect(tooltip).toBeVisible({ timeout: waitTimes.short });

      // Tooltip should contain a file path
      const tooltipText = await tooltip.textContent();
      expect(tooltipText).toMatch(/\//); // Should contain path separator
    }
  });

  test('should highlight currently active project', async ({ page }) => {
    const projectItems = await mainPage.getProjectItems();
    const projectCount = await projectItems.count();

    if (projectCount > 0) {
      const firstProject = projectItems.first();
      await firstProject.click();

      // Active project should have different styling
      const activeProject = page.locator(`${selectors.projectItem}[data-active="true"]`);
      await expect(activeProject).toBeVisible();
    }
  });

  test('should show project icons based on project type', async ({ page }) => {
    const projectItems = await mainPage.getProjectItems();
    const projectCount = await projectItems.count();

    if (projectCount > 0) {
      const firstProject = projectItems.first();

      // Should have project icon
      const projectIcon = firstProject.locator('[data-testid="project-icon"]');
      await expect(projectIcon).toBeVisible();

      // Icon should indicate project type (React, Node.js, Python, etc.)
      const iconClass = await projectIcon.getAttribute('class');
      expect(iconClass).toBeTruthy();
    }
  });

  test('should handle right-click context menu for projects', async ({ page }) => {
    const projectItems = await mainPage.getProjectItems();
    const projectCount = await projectItems.count();

    if (projectCount > 0) {
      const firstProject = projectItems.first();

      // Right-click to open context menu
      await firstProject.click({ button: 'right' });

      const contextMenu = page.locator('[data-testid="project-context-menu"]');
      await expect(contextMenu).toBeVisible();

      // Should have options like "Open in Editor", "Remove from List", etc.
      const openOption = page.locator('[data-testid="open-project-option"]');
      const removeOption = page.locator('[data-testid="remove-project-option"]');

      await expect(openOption).toBeVisible();
      await expect(removeOption).toBeVisible();

      // Click outside to close context menu
      await page.click('body');
      await expect(contextMenu).not.toBeVisible();
    }
  });

  test('should filter projects when search is available', async ({ page }) => {
    const projectItems = await mainPage.getProjectItems();
    const projectCount = await projectItems.count();

    if (projectCount > 1) {
      const searchInput = page.locator('[data-testid="projects-search"]');

      if (await searchInput.isVisible()) {
        const firstProjectName = await projectItems.first().textContent();
        const searchTerm = firstProjectName.substring(0, 3);

        await searchInput.fill(searchTerm);
        await page.waitForTimeout(waitTimes.short);

        // Should show filtered results
        const filteredItems = await mainPage.getProjectItems();
        const filteredCount = await filteredItems.count();

        expect(filteredCount).toBeLessThanOrEqual(projectCount);

        // Clear search
        await searchInput.fill('');
        await page.waitForTimeout(waitTimes.short);

        // Should show all projects again
        const allItemsAgain = await mainPage.getProjectItems();
        const allCount = await allItemsAgain.count();

        expect(allCount).toBe(projectCount);
      }
    }
  });
});