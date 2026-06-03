/**
 * Regression test: extractProjectDirectory with CWD pollution from EnterWorktree.
 *
 * When a session in a worktree project uses EnterWorktree, the JSONL file records
 * CWD entries pointing to a sibling directory (e.g., .claude/worktrees/fix-xxx).
 * The old common-root algorithm would resolve the project path to the parent
 * directory (the main repo), causing dedup to merge the worktree project with
 * the main project. The fix uses the most-frequent CWD instead.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

import { clearProjectDirectoryCache } from '@server/projects/config';

// ── Helpers ──────────────────────────────────────────────────────────────

const TEST_ROOT = path.join(os.tmpdir(), `ccui-test-discovery-${Date.now()}`);
const FAKE_HOME = path.join(TEST_ROOT, 'home');
const FAKE_PROJECTS = path.join(FAKE_HOME, '.claude', 'projects');
const FAKE_CONFIG_PATH = path.join(TEST_ROOT, 'project-config.json');

function writeJsonl(projectName: string, cwdEntries: Array<{ cwd: string; count: number }>): void {
  const dir = path.join(FAKE_PROJECTS, projectName);
  fs.mkdirSync(dir, { recursive: true });
  const lines: string[] = [];
  for (const { cwd, count } of cwdEntries) {
    for (let i = 0; i < count; i++) {
      lines.push(JSON.stringify({ cwd, type: 'user', uuid: `u-${cwd}-${i}` }));
    }
  }
  fs.writeFileSync(path.join(dir, 'session.jsonl'), lines.join('\n'));
}

// ── Setup / Teardown ─────────────────────────────────────────────────────

let originalHomedir: typeof os.homedir;
let originalEnv: string | undefined;

beforeAll(() => {
  fs.mkdirSync(FAKE_PROJECTS, { recursive: true });
  // Empty config — simulates missing originalPath
  fs.writeFileSync(FAKE_CONFIG_PATH, '{}');

  // Redirect homedir and config path
  originalHomedir = os.homedir;
  os.homedir = () => FAKE_HOME;
  originalEnv = process.env.PROJECT_CONFIG_PATH;
  process.env.PROJECT_CONFIG_PATH = FAKE_CONFIG_PATH;
});

afterAll(() => {
  os.homedir = originalHomedir;
  if (originalEnv === undefined) {
    delete process.env.PROJECT_CONFIG_PATH;
  } else {
    process.env.PROJECT_CONFIG_PATH = originalEnv;
  }
  fs.rmSync(TEST_ROOT, { recursive: true, force: true });
});

beforeEach(() => {
  clearProjectDirectoryCache();
});

// Dynamic import AFTER env setup to ensure the module reads our overrides
let extractProjectDirectory: (name: string) => Promise<string>;

beforeAll(async () => {
  // Force re-import to pick up the env override
  const mod = await import('@server/projects/discovery');
  extractProjectDirectory = mod.extractProjectDirectory;
});

// ── Tests ────────────────────────────────────────────────────────────────

describe('extractProjectDirectory — CWD pollution from EnterWorktree', () => {
  it('should use the most frequent CWD, not the common root', async () => {
    const projectName = 'test-most-frequent';
    const primaryCwd = '/Users/test/project/.worktrees/feature-a';
    const worktreeCwd = '/Users/test/project/.claude/worktrees/fix-xyz';

    writeJsonl(projectName, [
      { cwd: primaryCwd, count: 10 },
      { cwd: worktreeCwd, count: 2 },
    ]);

    const result = await extractProjectDirectory(projectName);

    // Must resolve to the most-frequent CWD, NOT the common root (/Users/test/project)
    expect(result).toBe(primaryCwd);
  });

  it('should fall back to common prefix of TIED CWDs only', async () => {
    const projectName = 'test-tied-cwds';
    const cwdA = '/Users/test/myrepo/src/moduleA';
    const cwdB = '/Users/test/myrepo/src/moduleB';

    writeJsonl(projectName, [
      { cwd: cwdA, count: 5 },
      { cwd: cwdB, count: 5 },
    ]);

    const result = await extractProjectDirectory(projectName);

    // Common prefix of the two tied CWDs
    expect(result).toBe('/Users/test/myrepo/src');
  });

  it('should handle single CWD correctly', async () => {
    const projectName = 'test-single-cwd';
    const cwd = '/Users/test/project';

    writeJsonl(projectName, [{ cwd, count: 3 }]);

    const result = await extractProjectDirectory(projectName);
    expect(result).toBe(cwd);
  });

  it('should not resolve to parent when minority CWD is a sibling directory', async () => {
    const projectName = 'test-sibling-cwds';
    const primary = '/Users/test/repo/.worktrees/p1-multi-tenant';
    const sibling = '/Users/test/repo/.claude/worktrees/fix-file-delete-ui';

    writeJsonl(projectName, [
      { cwd: primary, count: 20 },
      { cwd: sibling, count: 1 },
    ]);

    const result = await extractProjectDirectory(projectName);

    // Must NOT resolve to /Users/test/repo (the common root)
    expect(result).toBe(primary);
    expect(result).not.toBe('/Users/test/repo');
  });

  it('prefers the CWD whose encoded form matches the project dir name (scenario A: agent cd into subdir)', async () => {
    // Real-world scenario: agent cd's into src/muleteam, polluting the cwd distribution.
    // The project root has fewer CWD hits than the subdir, but its encoded form matches
    // the JSONL project directory name.
    const projectName = '-Users-test-mule-run-mmessage-muleteam-testing';
    const rootCwd = '/Users/test/mule-run-mmessage-muleteam-testing';
    const subdirCwd = '/Users/test/mule-run-mmessage-muleteam-testing/src/muleteam';

    writeJsonl(projectName, [
      { cwd: subdirCwd, count: 256 }, // most frequent — the polluted one
      { cwd: rootCwd, count: 235 }, // less frequent but encoded form matches projectName
    ]);

    const result = await extractProjectDirectory(projectName);
    expect(result).toBe(rootCwd);
  });

  it('handles project names with dashes (encoding is dash-replacement, not reversible)', async () => {
    // Same idea, but a name that highlights dash-encoding ambiguity:
    // raw name has real dashes that would mis-decode if we naively decoded the dir name.
    const projectName = '-Users-test-my-project--worktrees-feature';
    const worktreeCwd = '/Users/test/my-project/.worktrees/feature';
    const mainCwd = '/Users/test/my-project';

    writeJsonl(projectName, [
      { cwd: mainCwd, count: 50 }, // most frequent (sub-agent ran here)
      { cwd: worktreeCwd, count: 10 }, // less frequent BUT encoded form matches projectName
    ]);

    const result = await extractProjectDirectory(projectName);
    expect(result).toBe(worktreeCwd);
  });
});
