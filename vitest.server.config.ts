import { resolve } from 'path';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@server': resolve(__dirname, './server'),
      '@shared': resolve(__dirname, './shared'),
      '@root': resolve(__dirname, '.'),
      '@': resolve(__dirname, './src'),
    },
  },
  test: {
    globals: true,
    include: ['server/__tests__/code-intelligence/**/*.test.ts'],
    exclude: ['node_modules', 'dist', '.worktrees'],
    testTimeout: 60_000,
  },
});
