import { describe, it, expect, vi } from 'vitest';

import {
  AI_MASTER_PATH_MARKER,
  isAIMasterProject,
  formatTimeAgo,
  getAllSessions,
  getProjectLastActivity,
  sortProjects,
  filterProjects,
  createTouchHandler,
} from '@/utils/sidebarUtils';

import type { SessionListItem, ProjectViewModel } from '@shared/models';

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

const makeSession = (id: string, lastActivity: string): SessionListItem => ({
  id,
  session_id: id,
  provider: 'claude',
  summary: '',
  lastActivity,
  messageCount: 0,
  projectPath: '/path',
  projectName: 'project',
});

const makeProject = (
  name: string,
  sessions: SessionListItem[] = [],
  overrides: Partial<ProjectViewModel> = {}
): ProjectViewModel => ({
  id: name,
  name,
  path: `/path/${name}`,
  type: 'local',
  created_at: new Date().toISOString(),
  sessions,
  sessionMeta: { hasMore: false, totalCount: sessions.length },
  ...overrides,
});

const makeAIMasterProject = (name = 'ai-master'): ProjectViewModel =>
  makeProject(name, [], { path: `/home/user/.claude-code-ui/ai-master` });

// ---------------------------------------------------------------------------
// AI_MASTER_PATH_MARKER constant
// ---------------------------------------------------------------------------

describe('AI_MASTER_PATH_MARKER', () => {
  it('is the expected string', () => {
    expect(AI_MASTER_PATH_MARKER).toBe('.claude-code-ui/ai-master');
  });
});

// ---------------------------------------------------------------------------
// isAIMasterProject
// ---------------------------------------------------------------------------

describe('isAIMasterProject', () => {
  it('returns true when path contains AI Master marker', () => {
    const project = makeProject('ai', [], { path: '/home/user/.claude-code-ui/ai-master' });
    expect(isAIMasterProject(project)).toBe(true);
  });

  it('returns true for virtual AI Master by displayName and isVirtual flag', () => {
    const project = makeProject('ai', [], { isVirtual: true, displayName: 'AI Master' });
    expect(isAIMasterProject(project)).toBe(true);
  });

  it('returns false for regular projects', () => {
    const project = makeProject('my-project');
    expect(isAIMasterProject(project)).toBe(false);
  });

  it('returns false for virtual project with different displayName', () => {
    const project = makeProject('ai', [], { isVirtual: true, displayName: 'Something Else' });
    expect(isAIMasterProject(project)).toBe(false);
  });

  it('returns false when path is empty', () => {
    const project = makeProject('ai', [], { path: '' });
    expect(isAIMasterProject(project)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// formatTimeAgo
// ---------------------------------------------------------------------------

describe('formatTimeAgo', () => {
  const now = new Date('2024-01-15T12:00:00Z').getTime();

  it('returns "Just now" for time less than 60 seconds ago', () => {
    const dateString = new Date(now - 30 * 1000).toISOString(); // 30 seconds ago
    expect(formatTimeAgo(dateString, now)).toBe('Just now');
  });

  it('returns "1 min ago" for exactly 1 minute ago', () => {
    const dateString = new Date(now - 60 * 1000).toISOString();
    expect(formatTimeAgo(dateString, now)).toBe('1 min ago');
  });

  it('returns "N mins ago" for 2-59 minutes ago', () => {
    const dateString = new Date(now - 5 * 60 * 1000).toISOString(); // 5 min ago
    expect(formatTimeAgo(dateString, now)).toBe('5 mins ago');
  });

  it('returns "1 hour ago" for exactly 1 hour ago', () => {
    const dateString = new Date(now - 60 * 60 * 1000).toISOString();
    expect(formatTimeAgo(dateString, now)).toBe('1 hour ago');
  });

  it('returns "N hours ago" for 2-23 hours ago', () => {
    const dateString = new Date(now - 5 * 60 * 60 * 1000).toISOString(); // 5 hours ago
    expect(formatTimeAgo(dateString, now)).toBe('5 hours ago');
  });

  it('returns "1 day ago" for exactly 1 day ago', () => {
    const dateString = new Date(now - 24 * 60 * 60 * 1000).toISOString();
    expect(formatTimeAgo(dateString, now)).toBe('1 day ago');
  });

  it('returns "N days ago" for 2-6 days ago', () => {
    const dateString = new Date(now - 3 * 24 * 60 * 60 * 1000).toISOString(); // 3 days ago
    expect(formatTimeAgo(dateString, now)).toBe('3 days ago');
  });

  it('returns a localized date string for more than 7 days ago', () => {
    const date = new Date(now - 10 * 24 * 60 * 60 * 1000); // 10 days ago
    const result = formatTimeAgo(date.toISOString(), now);
    // Should be a localized date string, not one of the relative strings
    expect(result).not.toContain('ago');
    expect(result).not.toBe('Just now');
  });

  it('returns "Unknown" for an invalid date string', () => {
    expect(formatTimeAgo('not-a-date', now)).toBe('Unknown');
  });

  it('uses translation function when provided', () => {
    const t = vi.fn().mockReturnValue('translated-value');
    const dateString = new Date(now - 30 * 1000).toISOString(); // just now

    const result = formatTimeAgo(dateString, now, t);

    expect(t).toHaveBeenCalledWith('time.justNow');
    expect(result).toBe('translated-value');
  });

  it('uses translation function for "Unknown" with invalid date', () => {
    const t = vi.fn().mockReturnValue('desconocido');

    const result = formatTimeAgo('invalid', now, t);

    expect(t).toHaveBeenCalledWith('status.unknown');
    expect(result).toBe('desconocido');
  });
});

// ---------------------------------------------------------------------------
// getAllSessions
// ---------------------------------------------------------------------------

describe('getAllSessions', () => {
  it('returns initial sessions when no additional sessions', () => {
    const sessions = [makeSession('s1', '2024-01-15T12:00:00Z')];
    const project = makeProject('p1', sessions);

    const result = getAllSessions(project, {});

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('s1');
  });

  it('merges additional sessions with initial sessions', () => {
    const initial = [makeSession('s1', '2024-01-15T10:00:00Z')];
    const additional = [makeSession('s2', '2024-01-15T11:00:00Z')];
    const project = makeProject('p1', initial);

    const result = getAllSessions(project, { p1: additional });

    expect(result).toHaveLength(2);
    const ids = result.map((s) => s.id);
    expect(ids).toContain('s1');
    expect(ids).toContain('s2');
  });

  it('deduplicates sessions by id (initial takes precedence)', () => {
    const initial = [makeSession('s1', '2024-01-15T10:00:00Z')];
    const additional = [makeSession('s1', '2024-01-15T11:00:00Z')]; // same id
    const project = makeProject('p1', initial);

    const result = getAllSessions(project, { p1: additional });

    expect(result).toHaveLength(1);
  });

  it('sorts by lastActivity descending (most recent first)', () => {
    const initial = [
      makeSession('s1', '2024-01-10T00:00:00Z'),
      makeSession('s2', '2024-01-15T00:00:00Z'),
    ];
    const project = makeProject('p1', initial);

    const result = getAllSessions(project, {});

    expect(result[0].id).toBe('s2'); // more recent first
    expect(result[1].id).toBe('s1');
  });

  it('returns empty array for project with no sessions', () => {
    const project = makeProject('p1', []);
    const result = getAllSessions(project, {});
    expect(result).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// getProjectLastActivity
// ---------------------------------------------------------------------------

describe('getProjectLastActivity', () => {
  it('returns epoch date for projects with no sessions', () => {
    const project = makeProject('p1', []);
    const result = getProjectLastActivity(project, {});
    expect(result.getTime()).toBe(new Date(0).getTime());
  });

  it('returns the most recent session lastActivity', () => {
    const sessions = [
      makeSession('s1', '2024-01-10T00:00:00Z'),
      makeSession('s2', '2024-01-15T00:00:00Z'),
      makeSession('s3', '2024-01-05T00:00:00Z'),
    ];
    const project = makeProject('p1', sessions);

    const result = getProjectLastActivity(project, {});

    expect(result.toISOString()).toBe('2024-01-15T00:00:00.000Z');
  });

  it('considers additional sessions for last activity', () => {
    const initial = [makeSession('s1', '2024-01-10T00:00:00Z')];
    const additional = [makeSession('s2', '2024-01-20T00:00:00Z')];
    const project = makeProject('p1', initial);

    const result = getProjectLastActivity(project, { p1: additional });

    expect(result.toISOString()).toBe('2024-01-20T00:00:00.000Z');
  });
});

// ---------------------------------------------------------------------------
// sortProjects
// ---------------------------------------------------------------------------

describe('sortProjects', () => {
  const noStars = () => false;
  const noAdditional: Record<string, SessionListItem[]> = {};

  it('puts AI Master project first', () => {
    const aiMaster = makeAIMasterProject('ai-master');
    const regular = makeProject('my-project');

    const result = sortProjects([regular, aiMaster], 'name', noStars, noAdditional);

    expect(isAIMasterProject(result[0])).toBe(true);
  });

  it('sorts starred projects before unstarred', () => {
    const starred = makeProject('beta');
    const unstarred = makeProject('alpha');

    const result = sortProjects(
      [unstarred, starred],
      'name',
      (name) => name === 'beta',
      noAdditional
    );

    expect(result[0].name).toBe('beta');
  });

  it('sorts by name alphabetically (name order)', () => {
    const projects = [makeProject('cherry'), makeProject('apple'), makeProject('banana')];

    const result = sortProjects(projects, 'name', noStars, noAdditional);

    expect(result.map((p) => p.name)).toEqual(['apple', 'banana', 'cherry']);
  });

  it('sorts by date (most recent first) when date order selected', () => {
    const old = makeProject('old', [makeSession('s1', '2024-01-01T00:00:00Z')]);
    const recent = makeProject('recent', [makeSession('s2', '2024-01-15T00:00:00Z')]);

    const result = sortProjects([old, recent], 'date', noStars, noAdditional);

    expect(result[0].name).toBe('recent');
  });

  it('uses displayName for name sorting when available', () => {
    const p1 = makeProject('z-internal', [], { displayName: 'Alpha' });
    const p2 = makeProject('a-internal', [], { displayName: 'Beta' });

    const result = sortProjects([p2, p1], 'name', noStars, noAdditional);

    expect(result[0].displayName).toBe('Alpha');
  });

  it('does not mutate the original array', () => {
    const projects = [makeProject('b'), makeProject('a')];
    const original = [...projects];

    sortProjects(projects, 'name', noStars, noAdditional);

    expect(projects).toEqual(original);
  });
});

// ---------------------------------------------------------------------------
// filterProjects
// ---------------------------------------------------------------------------

describe('filterProjects', () => {
  const projects = [
    makeProject('react-app', [], { displayName: 'React Application' }),
    makeProject('node-backend'),
    makeProject('vue-frontend', [], { displayName: 'Vue.js App' }),
  ];

  it('returns all projects for empty search string', () => {
    expect(filterProjects(projects, '')).toHaveLength(3);
  });

  it('returns all projects for whitespace-only search', () => {
    expect(filterProjects(projects, '   ')).toHaveLength(3);
  });

  it('filters by display name (case-insensitive)', () => {
    const result = filterProjects(projects, 'react');
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('react-app');
  });

  it('filters by project name/path (case-insensitive)', () => {
    const result = filterProjects(projects, 'backend');
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('node-backend');
  });

  it('returns empty array when no projects match', () => {
    const result = filterProjects(projects, 'angular');
    expect(result).toHaveLength(0);
  });

  it('matches partial strings', () => {
    const result = filterProjects(projects, 'app');
    // 'react-app' (name), 'React Application' (display), 'Vue.js App' (display)
    expect(result.length).toBeGreaterThan(0);
  });

  it('is case-insensitive', () => {
    const result = filterProjects(projects, 'REACT');
    expect(result).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// createTouchHandler
// ---------------------------------------------------------------------------

describe('createTouchHandler', () => {
  it('calls the callback when target is not inside a scroll container', () => {
    const callback = vi.fn();
    const handler = createTouchHandler(callback);

    // Create a mock touch event where target is a simple button (not scroll area)
    const mockTarget = document.createElement('button');
    const mockEvent = {
      target: mockTarget,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as React.TouchEvent;

    handler(mockEvent);

    expect(callback).toHaveBeenCalledOnce();
    expect(mockEvent.preventDefault).toHaveBeenCalled();
    expect(mockEvent.stopPropagation).toHaveBeenCalled();
  });

  it('does NOT call callback when target is inside overflow-y-auto container', () => {
    const callback = vi.fn();
    const handler = createTouchHandler(callback);

    // Create a scroll container with a child button
    const scrollContainer = document.createElement('div');
    scrollContainer.className = 'overflow-y-auto';
    const inner = document.createElement('button');
    scrollContainer.appendChild(inner);
    document.body.appendChild(scrollContainer);

    const mockEvent = {
      target: inner,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as React.TouchEvent;

    handler(mockEvent);

    expect(callback).not.toHaveBeenCalled();
    document.body.removeChild(scrollContainer);
  });

  it('does NOT call callback when target is inside data-scroll-container', () => {
    const callback = vi.fn();
    const handler = createTouchHandler(callback);

    const scrollContainer = document.createElement('div');
    scrollContainer.setAttribute('data-scroll-container', 'true');
    const inner = document.createElement('span');
    scrollContainer.appendChild(inner);
    document.body.appendChild(scrollContainer);

    const mockEvent = {
      target: inner,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as React.TouchEvent;

    handler(mockEvent);

    expect(callback).not.toHaveBeenCalled();
    document.body.removeChild(scrollContainer);
  });

  it('returns a function', () => {
    const handler = createTouchHandler(() => {});
    expect(typeof handler).toBe('function');
  });
});
