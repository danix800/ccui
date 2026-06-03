/**
 * Tests for git-branch-cache.
 *
 * Uses jest.unstable_mockModule (ESM) with dynamic-import pattern, matching the
 * project's other unit-test files (see server/__tests__/utils/cjk-segmentation.test.ts).
 */
import { jest } from '@jest/globals';

const mockedExec = jest.fn();

jest.unstable_mockModule('node:child_process', () => ({
  execSync: mockedExec,
}));

jest.unstable_mockModule('@server/utils/logger', () => ({
  createLogger: jest.fn(() => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

const { getBranch, _resetBranchCacheForTests } = await import('@server/utils/git-branch-cache');

describe('git-branch-cache', () => {
  beforeEach(() => {
    _resetBranchCacheForTests();
    jest.useFakeTimers();
    mockedExec.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns the current branch name for a git repo', () => {
    mockedExec.mockReturnValueOnce(Buffer.from('main\n'));
    expect(getBranch('/repo/a')).toBe('main');
    expect(mockedExec).toHaveBeenCalledTimes(1);
  });

  it('caches results within the TTL window', () => {
    mockedExec.mockReturnValueOnce(Buffer.from('main\n'));
    expect(getBranch('/repo/a')).toBe('main');
    expect(getBranch('/repo/a')).toBe('main');
    expect(mockedExec).toHaveBeenCalledTimes(1);
  });

  it('refetches after the TTL expires', () => {
    mockedExec.mockReturnValueOnce(Buffer.from('main\n'));
    expect(getBranch('/repo/a')).toBe('main');

    jest.advanceTimersByTime(11_000);

    mockedExec.mockReturnValueOnce(Buffer.from('feature/x\n'));
    expect(getBranch('/repo/a')).toBe('feature/x');
    expect(mockedExec).toHaveBeenCalledTimes(2);
  });

  it('returns null when git exits non-zero', () => {
    mockedExec.mockImplementationOnce(() => {
      throw new Error('fatal: not a git repository');
    });
    expect(getBranch('/not-a-repo')).toBeNull();
  });

  it('caches null on failure to avoid repeat spawns', () => {
    mockedExec.mockImplementationOnce(() => {
      throw new Error('fatal');
    });
    expect(getBranch('/not-a-repo')).toBeNull();
    expect(getBranch('/not-a-repo')).toBeNull();
    expect(mockedExec).toHaveBeenCalledTimes(1);
  });
});
