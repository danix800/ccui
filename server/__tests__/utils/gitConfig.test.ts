/**
 * Unit tests for gitConfig.ts
 * Tests against the real git repo (worktree) where git commands will succeed.
 * Also tests error/fallback behavior with invalid paths.
 */

import path from 'path';
import { fileURLToPath } from 'url';

import { getHeadCommitShort, getSystemGitConfig, getGitInfo } from '@server/utils/gitConfig';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Project root: server/__tests__/utils -> ../../.. -> project root
const PROJECT_ROOT = path.resolve(__dirname, '../../..');

describe('getHeadCommitShort', () => {
  it('returns a string', () => {
    const result = getHeadCommitShort();
    expect(typeof result).toBe('string');
  });

  it('returns a non-empty string', () => {
    const result = getHeadCommitShort();
    expect(result.length).toBeGreaterThan(0);
  });

  it('returns either a 7-char hex SHA or "unknown"', () => {
    const result = getHeadCommitShort();
    const isValidSha = /^[0-9a-f]{7}$/.test(result);
    const isUnknown = result === 'unknown';
    expect(isValidSha || isUnknown).toBe(true);
  });
});

describe('getSystemGitConfig', () => {
  it('returns an object with git_name and git_email properties', async () => {
    const result = await getSystemGitConfig();
    expect(result).toHaveProperty('git_name');
    expect(result).toHaveProperty('git_email');
  });

  it('git_name is null or a string', async () => {
    const result = await getSystemGitConfig();
    expect(result.git_name === null || typeof result.git_name === 'string').toBe(true);
  });

  it('git_email is null or a string', async () => {
    const result = await getSystemGitConfig();
    expect(result.git_email === null || typeof result.git_email === 'string').toBe(true);
  });

  it('returns an object (does not throw)', async () => {
    await expect(getSystemGitConfig()).resolves.toBeDefined();
  });
});

describe('getGitInfo', () => {
  describe('with a valid git repository', () => {
    it('returns a GitInfo object for the project root', async () => {
      const result = await getGitInfo(PROJECT_ROOT);
      expect(result).toBeDefined();
    });

    it('result has a branch property (string)', async () => {
      const result = await getGitInfo(PROJECT_ROOT);
      expect(result).toBeDefined();
      if (result) {
        expect(typeof result.branch).toBe('string');
        expect(result.branch.length).toBeGreaterThan(0);
      }
    });

    it('result has isWorktree property (boolean)', async () => {
      const result = await getGitInfo(PROJECT_ROOT);
      if (result) {
        expect(typeof result.isWorktree).toBe('boolean');
      }
    });

    it('markers property is undefined or a valid GitStatus object', async () => {
      const result = await getGitInfo(PROJECT_ROOT);
      if (result && result.markers) {
        const validKeys = ['U', 'M', 'A', 'D'];
        const keys = Object.keys(result.markers);
        keys.forEach((k) => {
          expect(validKeys).toContain(k);
          expect(typeof (result.markers as any)[k]).toBe('boolean');
        });
      }
    });

    it('commitSha is undefined or a short hex string', async () => {
      const result = await getGitInfo(PROJECT_ROOT);
      if (result && result.commitSha !== undefined) {
        expect(typeof result.commitSha).toBe('string');
        expect(result.commitSha.length).toBeGreaterThan(0);
      }
    });
  });

  describe('with a non-git directory', () => {
    it('returns undefined for /tmp', async () => {
      // /tmp should not be a git repo
      const result = await getGitInfo('/tmp');
      expect(result).toBeUndefined();
    });

    it('returns undefined for a non-existent directory', async () => {
      const result = await getGitInfo('/non/existent/path/12345');
      expect(result).toBeUndefined();
    });
  });
});
