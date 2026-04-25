/**
 * Performance regression tests for project discovery cold start.
 *
 * Tests the pLimit concurrency limiter exported from discovery.ts to verify
 * that parallel I/O processing stays within acceptable time bounds.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

import { jest, describe, it, expect, beforeEach, afterEach } from '@jest/globals';

// ── Mocks (needed for dynamic import of discovery.ts) ───────────────────────

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

jest.unstable_mockModule('@server/projects/config', () => ({
  loadProjectConfig: jest.fn(async () => ({})),
  projectDirectoryCache: new Map<string, string>(),
}));

const mockGetSessions = jest.fn(async () => ({
  sessions: [],
  hasMore: false,
  total: 0,
}));

jest.unstable_mockModule('@server/projects/claude-sessions', () => ({
  getSessions: mockGetSessions,
}));

const mockGetCursorSessions = jest.fn(async () => []);
jest.unstable_mockModule('@server/projects/cursor-sessions', () => ({
  getCursorSessions: mockGetCursorSessions,
}));

jest.unstable_mockModule('@server/projects/codex-sessions', () => ({
  getCodexSessions: jest.fn(async () => []),
}));

jest.unstable_mockModule('@server/projects/opencode-sessions', () => ({
  getOpencodeSessions: jest.fn(async () => []),
}));

// ── Dynamic import after mocking ────────────────────────────────────────────

const { pLimit, getProjects } = await import('@server/projects/discovery');

// ── Tests ────────────────────────────────────────────────────────────────────

describe('pLimit (imported from discovery.ts)', () => {
  it('processes 40 tasks with ~5ms each in < 200ms with concurrency=8', async () => {
    const limit = pLimit(8);
    const taskCount = 40;
    const perTaskMs = 5;

    const start = performance.now();
    const results = await Promise.all(
      Array.from({ length: taskCount }, (_, i) =>
        limit(
          () =>
            new Promise<number>((resolve) => {
              setTimeout(() => resolve(i), perTaskMs);
            })
        )
      )
    );
    const elapsed = performance.now() - start;

    expect(results).toHaveLength(taskCount);
    expect(results[0]).toBe(0);
    expect(results[taskCount - 1]).toBe(taskCount - 1);

    // With concurrency=8 and 40 tasks at 5ms each:
    // Sequential would be 200ms, parallel(8) should be ~25ms (5 batches * 5ms)
    // Allow generous headroom for CI
    expect(elapsed).toBeLessThan(200);
  });

  it('processes tasks sequentially with concurrency=1', async () => {
    const limit = pLimit(1);
    const order: number[] = [];

    await Promise.all(
      [0, 1, 2].map((i) =>
        limit(async () => {
          order.push(i);
        })
      )
    );

    expect(order).toEqual([0, 1, 2]);
  });

  it('respects concurrency bound', async () => {
    const limit = pLimit(2);
    let maxConcurrent = 0;
    let current = 0;

    await Promise.all(
      Array.from({ length: 10 }, () =>
        limit(async () => {
          current++;
          maxConcurrent = Math.max(maxConcurrent, current);
          await new Promise((r) => setTimeout(r, 10));
          current--;
        })
      )
    );

    expect(maxConcurrent).toBeLessThanOrEqual(2);
  });
});

describe('getProjects integration', () => {
  let fakeHome: string;
  let originalHomedir: () => string;
  let maxConcurrent: number;
  let current: number;

  beforeEach(() => {
    fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'discovery-integ-'));
    originalHomedir = os.homedir;
    (os as { homedir: () => string }).homedir = () => fakeHome;

    maxConcurrent = 0;
    current = 0;

    // Reset mocks
    mockGetSessions.mockImplementation(async () => {
      // Track concurrency of getSessions calls
      current++;
      maxConcurrent = Math.max(maxConcurrent, current);
      await new Promise((r) => setTimeout(r, 5));
      current--;
      return { sessions: [], hasMore: false, total: 0 };
    });

    mockGetCursorSessions.mockImplementation(async () => []);
  });

  afterEach(() => {
    (os as { homedir: () => string }).homedir = originalHomedir;
    fs.rmSync(fakeHome, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  it('processes 20+ projects without losing any', async () => {
    const claudeProjectsDir = path.join(fakeHome, '.claude', 'projects');
    fs.mkdirSync(claudeProjectsDir, { recursive: true });

    const projectCount = 25;
    for (let i = 0; i < projectCount; i++) {
      const name = `project-${String(i).padStart(3, '0')}`;
      const projDir = path.join(claudeProjectsDir, name);
      fs.mkdirSync(projDir, { recursive: true });
      // Write a minimal JSONL so extractProjectDirectory can parse
      const jsonl = JSON.stringify({
        sessionId: `sess-${i}`,
        type: 'user',
        cwd: `/tmp/proj-${i}`,
        timestamp: new Date().toISOString(),
      });
      fs.writeFileSync(path.join(projDir, `session-${i}.jsonl`), jsonl + '\n');
    }

    const projects = await getProjects();

    // All 25 projects should be returned — none dropped
    expect(projects.length).toBe(projectCount);
  });

  it('limits concurrency of parallel project processing to ≤ 8', async () => {
    const claudeProjectsDir = path.join(fakeHome, '.claude', 'projects');
    fs.mkdirSync(claudeProjectsDir, { recursive: true });

    const projectCount = 20;
    for (let i = 0; i < projectCount; i++) {
      const name = `proj-${String(i).padStart(3, '0')}`;
      const projDir = path.join(claudeProjectsDir, name);
      fs.mkdirSync(projDir, { recursive: true });
      const jsonl = JSON.stringify({
        sessionId: `sess-${i}`,
        type: 'user',
        cwd: `/tmp/proj-${i}`,
        timestamp: new Date().toISOString(),
      });
      fs.writeFileSync(path.join(projDir, `session-${i}.jsonl`), jsonl + '\n');
    }

    await getProjects();

    // pLimit(8) should ensure max concurrent getSessions calls ≤ 8
    expect(maxConcurrent).toBeLessThanOrEqual(8);
    // But concurrency should actually be used (> 1)
    expect(maxConcurrent).toBeGreaterThan(1);
  });
});
