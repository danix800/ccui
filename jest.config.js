export default {
  preset: 'ts-jest/presets/default-esm',
  extensionsToTreatAsEsm: ['.ts'],
  maxWorkers: '75%',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/server/__tests__/**/*.test.ts'],
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/.worktrees/', '<rootDir>/server/__tests__/code-intelligence/'],
  setupFilesAfterEnv: ['<rootDir>/server/__tests__/setup.ts'],
  globalSetup: '<rootDir>/jest.globalSetup.js',
  globalTeardown: '<rootDir>/jest.globalTeardown.js',
  testTimeout: 30000,
  collectCoverageFrom: [
    'server/**/*.{js,ts}',
    '!server/__tests__/**',
    '!server/node_modules/**'
  ],
  coverageDirectory: '.claude-code-ui/coverage/jest-backend',
  coverageReporters: ['text', 'lcov', 'html'],
  verbose: true,
  forceExit: true,
  detectOpenHandles: true,
  transform: {
    '^.+\\.ts$': ['ts-jest', {
      useESM: true
    }]
  },
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@server/(.*)$': '<rootDir>/server/$1',
    '^@shared/(.*)$': '<rootDir>/shared/$1',
    '^@root/(.*)$': '<rootDir>/$1'
  }
};