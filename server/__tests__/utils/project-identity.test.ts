/**
 * Unit tests for project-identity.ts
 * Tests against the real git repo (worktree) where git commands will succeed.
 */

import path from 'path';
import { fileURLToPath } from 'url';

import { resolveProjectId, getCurrentBranch } from '@server/utils/project-identity';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Project root: server/__tests__/utils -> ../../.. -> project root
const PROJECT_ROOT = path.resolve(__dirname, '../../..');

describe('resolveProjectId', () => {
  describe('with a valid git repo that has a remote', () => {
    it('returns a non-empty string', () => {
      const result = resolveProjectId(PROJECT_ROOT);
      expect(typeof result).toBe('string');
      expect(result.length).toBeGreaterThan(0);
    });

    it('returns a string without trailing slashes', () => {
      const result = resolveProjectId(PROJECT_ROOT);
      expect(result.endsWith('/')).toBe(false);
    });

    it('does not contain .git suffix', () => {
      const result = resolveProjectId(PROJECT_ROOT);
      expect(result.endsWith('.git')).toBe(false);
    });

    it('result is a stable identifier (same for same path)', () => {
      const result1 = resolveProjectId(PROJECT_ROOT);
      const result2 = resolveProjectId(PROJECT_ROOT);
      expect(result1).toBe(result2);
    });
  });

  describe('with a non-git directory', () => {
    it('falls back to sanitized path when not a git repo', () => {
      // For a non-git path, git commands fail → sanitized path used as fallback
      const fakePath = '/not/a/git/repo/path';
      const result = resolveProjectId(fakePath);
      expect(typeof result).toBe('string');
      // The sanitized form should not contain raw path separators
      expect(result).not.toContain('/');
    });

    it('returns a non-empty string for non-git directories', () => {
      const result = resolveProjectId('/tmp');
      expect(typeof result).toBe('string');
      expect(result.length).toBeGreaterThan(0);
    });
  });

  describe('sanitization of fallback paths', () => {
    it('replaces path separators with hyphens for non-git paths', () => {
      const result = resolveProjectId('/fake/path/no/git');
      // Slashes get replaced with hyphens
      expect(result).not.toContain('/');
    });

    it('does not start or end with a hyphen', () => {
      const result = resolveProjectId('/fake/path/no/git');
      expect(result.startsWith('-')).toBe(false);
      expect(result.endsWith('-')).toBe(false);
    });
  });
});

describe('getCurrentBranch', () => {
  describe('with a valid git repo', () => {
    it('returns a string (branch name) for the project root', () => {
      const result = getCurrentBranch(PROJECT_ROOT);
      // Should return a string, not null, since we're in a git repo
      expect(typeof result).toBe('string');
      expect((result as string).length).toBeGreaterThan(0);
    });

    it('returns a non-null value for a git repo', () => {
      const result = getCurrentBranch(PROJECT_ROOT);
      expect(result).not.toBeNull();
    });

    it('returns a valid branch name string', () => {
      const result = getCurrentBranch(PROJECT_ROOT);
      if (result !== null) {
        // Should be a non-empty string like "main", "feature/xxx", or "HEAD"
        expect(result.length).toBeGreaterThan(0);
      }
    });
  });

  describe('with a non-git directory', () => {
    it('returns null for /tmp', () => {
      const result = getCurrentBranch('/tmp');
      expect(result).toBeNull();
    });

    it('returns null for a non-existent directory', () => {
      const result = getCurrentBranch('/non/existent/path/12345');
      expect(result).toBeNull();
    });
  });
});
