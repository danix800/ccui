module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/server/__tests__/**/*.test.cjs'],
  setupFilesAfterEnv: ['<rootDir>/server/__tests__/setup.cjs'],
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