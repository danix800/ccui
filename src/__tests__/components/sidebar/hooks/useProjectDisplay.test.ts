import { renderHook } from '@testing-library/react';
import { describe, it, expect } from 'vitest';

import {
  isAIMasterProject,
  formatTimeAgo,
  useProjectDisplay,
} from '@/components/sidebar/hooks/useProjectDisplay';

const makeProject = (overrides: Record<string, unknown> = {}) => ({
  name: 'my-project',
  displayName: 'My Project',
  path: '/Users/test/my-project',
  isVirtual: false,
  ...overrides,
});

describe('isAIMasterProject', () => {
  it('returns false for a normal project', () => {
    expect(isAIMasterProject(makeProject() as never)).toBe(false);
  });

  it('returns true when path contains ai-master marker', () => {
    expect(
      isAIMasterProject(makeProject({ path: '/home/user/.claude-code-ui/ai-master' }) as never)
    ).toBe(true);
  });

  it('returns true when project is virtual and displayName is "AI Master"', () => {
    expect(
      isAIMasterProject(makeProject({ isVirtual: true, displayName: 'AI Master' }) as never)
    ).toBe(true);
  });

  it('returns false for virtual project with different displayName', () => {
    expect(isAIMasterProject(makeProject({ isVirtual: true, displayName: 'Other' }) as never)).toBe(
      false
    );
  });
});

describe('formatTimeAgo', () => {
  const now = new Date('2024-01-15T12:00:00Z');

  it('returns "Just now" for time within the last minute', () => {
    const recent = new Date('2024-01-15T11:59:30Z').toISOString();
    expect(formatTimeAgo(recent, now)).toBe('Just now');
  });

  it('returns "1 min ago" for exactly 1 minute ago', () => {
    const oneMinAgo = new Date('2024-01-15T11:59:00Z').toISOString();
    expect(formatTimeAgo(oneMinAgo, now)).toBe('1 min ago');
  });

  it('returns "N mins ago" for multiple minutes', () => {
    const fiveMinAgo = new Date('2024-01-15T11:55:00Z').toISOString();
    expect(formatTimeAgo(fiveMinAgo, now)).toBe('5 mins ago');
  });

  it('returns "1 hour ago" for exactly 1 hour ago', () => {
    const oneHourAgo = new Date('2024-01-15T11:00:00Z').toISOString();
    expect(formatTimeAgo(oneHourAgo, now)).toBe('1 hour ago');
  });

  it('returns "N hours ago" for multiple hours', () => {
    const threeHoursAgo = new Date('2024-01-15T09:00:00Z').toISOString();
    expect(formatTimeAgo(threeHoursAgo, now)).toBe('3 hours ago');
  });

  it('returns "1 day ago" for exactly 1 day ago', () => {
    const oneDayAgo = new Date('2024-01-14T12:00:00Z').toISOString();
    expect(formatTimeAgo(oneDayAgo, now)).toBe('1 day ago');
  });

  it('returns "N days ago" for multiple days', () => {
    const threeDaysAgo = new Date('2024-01-12T12:00:00Z').toISOString();
    expect(formatTimeAgo(threeDaysAgo, now)).toBe('3 days ago');
  });

  it('returns locale date for dates more than 7 days ago', () => {
    const oldDate = new Date('2024-01-01T12:00:00Z').toISOString();
    const result = formatTimeAgo(oldDate, now);
    // Should be a date string
    expect(result).toBeTruthy();
    expect(typeof result).toBe('string');
  });

  it('returns "Unknown" for invalid date string', () => {
    expect(formatTimeAgo('not-a-date', now)).toBe('Unknown');
  });

  it('uses t function when provided for "Just now"', () => {
    const t = (key: string) => `translated:${key}`;
    const recent = new Date('2024-01-15T11:59:50Z').toISOString();
    expect(formatTimeAgo(recent, now, t as never)).toBe('translated:time.justNow');
  });

  it('uses t function for "Unknown"', () => {
    const t = (key: string) => `translated:${key}`;
    expect(formatTimeAgo('invalid', now, t as never)).toBe('translated:status.unknown');
  });
});

describe('useProjectDisplay', () => {
  it('returns isAIMaster=false and displayName for a normal project', () => {
    const { result } = renderHook(() =>
      useProjectDisplay(makeProject({ displayName: 'Cool Project' }) as never)
    );
    expect(result.current.isAIMaster).toBe(false);
    expect(result.current.displayName).toBe('Cool Project');
  });

  it('returns isAIMaster=true and displayName="AI Master" for ai-master project', () => {
    const { result } = renderHook(() =>
      useProjectDisplay(
        makeProject({ path: '/home/.claude-code-ui/ai-master', displayName: 'Other' }) as never
      )
    );
    expect(result.current.isAIMaster).toBe(true);
    expect(result.current.displayName).toBe('AI Master');
  });

  it('returns empty displayName when project.displayName is undefined', () => {
    const { result } = renderHook(() =>
      useProjectDisplay(makeProject({ displayName: undefined }) as never)
    );
    expect(result.current.displayName).toBe('');
  });
});
