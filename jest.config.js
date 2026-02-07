export default {
  testEnvironment: 'node',
  testMatch: ['**/server/__tests__/**/*.test.js'],
  setupFilesAfterEnv: ['<rootDir>/server/__tests__/setup.js'],
  globalSetup: '<rootDir>/jest.globalSetup.js',
  globalTeardown: '<rootDir>/jest.globalTeardown.js',
  testTimeout: 30000,
  collectCoverageFrom: [
    'server/**/*.js',
    '!server/__tests__/**',
    '!server/node_modules/**'
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html'],
  verbose: true,
  forceExit: true,
  detectOpenHandles: true
};