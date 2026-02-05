/**
 * Test data and fixtures for E2E tests
 */

export const testCredentials = {
  username: 'test',
  password: 'test1234',
};

export const testProject = {
  name: 'test-project',
  path: '/path/to/test-project',
};

export const testMessages = {
  simple: 'Hello, Claude!',
  complex: 'Can you help me write a function that calculates the fibonacci sequence?',
  withCode: 'Please create a React component that displays a counter with increment and decrement buttons.',
};

export const testUrls = {
  login: '/',
  main: '/main',
  settings: '/settings',
};

export const selectors = {
  // Login page
  loginForm: '[data-testid="login-form"]',
  usernameInput: '[data-testid="username-input"]',
  passwordInput: '[data-testid="password-input"]',
  loginButton: '[data-testid="login-button"]',
  loginError: '[data-testid="login-error"]',

  // Main page
  sidebar: '[data-testid="sidebar"]',
  projectsList: '[data-testid="projects-list"]',
  projectItem: '[data-testid="project-item"]',
  sessionsList: '[data-testid="sessions-list"]',
  sessionItem: '[data-testid="session-item"]',
  newSessionButton: '[data-testid="new-session-button"]',

  // Chat area
  chatArea: '[data-testid="chat-area"]',
  messageInput: '[data-testid="message-input"]',
  sendButton: '[data-testid="send-button"]',
  messageItem: '[data-testid="message-item"]',

  // Settings
  settingsButton: '[data-testid="settings-button"]',
  settingsModal: '[data-testid="settings-modal"]',
  saveSettingsButton: '[data-testid="save-settings-button"]',
  closeSettingsButton: '[data-testid="close-settings-button"]',

  // Navigation
  logoutButton: '[data-testid="logout-button"]',
  backButton: '[data-testid="back-button"]',
};

export const waitTimes = {
  short: 1000,
  medium: 3000,
  long: 10000,
  response: 30000, // Wait time for AI responses
};

export const endpoints = {
  auth: '/api/auth/login',
  projects: '/api/projects',
  sessions: '/api/sessions',
};