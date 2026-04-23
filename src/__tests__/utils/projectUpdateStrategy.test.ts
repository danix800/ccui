import { describe, it, expect } from 'vitest';

import {
  isUpdateAdditive,
  hasActiveSession,
  createUpdateStrategy,
} from '@/utils/projectUpdateStrategy';

import type { SessionListItem, ProjectViewModel } from '@shared/models';

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

const makeSession = (id: string, overrides: Partial<SessionListItem> = {}): SessionListItem => ({
  id,
  session_id: id,
  provider: 'claude',
  summary: '',
  lastActivity: '2024-01-15T12:00:00Z',
  messageCount: 0,
  projectPath: '/path',
  projectName: 'project',
  ...overrides,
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
  created_at: '2024-01-01T00:00:00Z',
  sessions,
  sessionMeta: { hasMore: false, totalCount: sessions.length },
  ...overrides,
});

// ---------------------------------------------------------------------------
// isUpdateAdditive
// ---------------------------------------------------------------------------

describe('isUpdateAdditive', () => {
  it('returns true when no selected project (no active session to protect)', () => {
    const current = [makeProject('p1')];
    const updated = [makeProject('p1')];

    expect(isUpdateAdditive(current, updated, null, null)).toBe(true);
  });

  it('returns true when no selected session', () => {
    const project = makeProject('p1');

    expect(isUpdateAdditive([project], [project], project, null)).toBe(true);
  });

  it('returns true when selected session is unchanged between current and updated', () => {
    const session = makeSession('s1', {
      lastActivity: '2024-01-15T12:00:00Z',
    });
    const currentProject = makeProject('p1', [session]);
    const updatedProject = makeProject('p1', [session]); // same session

    expect(isUpdateAdditive([currentProject], [updatedProject], currentProject, session)).toBe(
      true
    );
  });

  it('returns true when other sessions are added but selected session unchanged', () => {
    const session = makeSession('s1');
    const newSession = makeSession('s2');
    const currentProject = makeProject('p1', [session]);
    const updatedProject = makeProject('p1', [session, newSession]);

    expect(isUpdateAdditive([currentProject], [updatedProject], currentProject, session)).toBe(
      true
    );
  });

  it('returns false when selected project is missing from updated list', () => {
    const session = makeSession('s1');
    const project = makeProject('p1', [session]);

    expect(isUpdateAdditive([project], [], project, session)).toBe(false);
  });

  it('returns false when selected project is missing from current list', () => {
    const session = makeSession('s1');
    const project = makeProject('p1', [session]);

    expect(isUpdateAdditive([], [project], project, session)).toBe(false);
  });

  it('returns false when selected session is missing from updated project', () => {
    const session = makeSession('s1');
    const currentProject = makeProject('p1', [session]);
    const updatedProject = makeProject('p1', []); // session removed

    expect(isUpdateAdditive([currentProject], [updatedProject], currentProject, session)).toBe(
      false
    );
  });

  it('returns false when session lastActivity has changed (modified)', () => {
    const selectedSession = makeSession('s1', { lastActivity: '2024-01-15T10:00:00Z' });
    const updatedSession = makeSession('s1', { lastActivity: '2024-01-15T12:00:00Z' }); // changed
    const currentProject = makeProject('p1', [selectedSession]);
    const updatedProject = makeProject('p1', [updatedSession]);

    expect(
      isUpdateAdditive([currentProject], [updatedProject], currentProject, selectedSession)
    ).toBe(false);
  });

  it('handles null/undefined projects arrays gracefully', () => {
    const session = makeSession('s1');
    const project = makeProject('p1', [session]);

    // null current projects
    expect(isUpdateAdditive(null, [project], project, session)).toBe(false);
    // null updated projects
    expect(isUpdateAdditive([project], null, project, session)).toBe(false);
  });

  it('finds session by session_id field', () => {
    // session_id is used as primary ID by getSessionId helper
    const session = makeSession('s1', { session_id: 's1' });
    const currentProject = makeProject('p1', [session]);
    const updatedProject = makeProject('p1', [session]);

    expect(isUpdateAdditive([currentProject], [updatedProject], currentProject, session)).toBe(
      true
    );
  });
});

// ---------------------------------------------------------------------------
// hasActiveSession
// ---------------------------------------------------------------------------

describe('hasActiveSession', () => {
  it('returns false when selectedSession is null', () => {
    const activeSessions = new Set(['s1']);
    expect(hasActiveSession(null, activeSessions)).toBe(false);
  });

  it('returns false when activeSessions is empty', () => {
    const session = makeSession('s1');
    expect(hasActiveSession(session, new Set())).toBe(false);
  });

  it('returns true when session_id is in activeSessions', () => {
    const session = makeSession('s1');
    const activeSessions = new Set(['s1', 's2']);

    expect(hasActiveSession(session, activeSessions)).toBe(true);
  });

  it('returns false when session_id is NOT in activeSessions', () => {
    const session = makeSession('s1');
    const activeSessions = new Set(['s2', 's3']);

    expect(hasActiveSession(session, activeSessions)).toBe(false);
  });

  it('returns true when there is a new-session-* identifier in activeSessions', () => {
    // New sessions before real ID is received use temporary identifiers
    const session = makeSession('s1');
    const activeSessions = new Set(['new-session-abc123']);

    expect(hasActiveSession(session, activeSessions)).toBe(true);
  });

  it('does not match partial session IDs', () => {
    const session = makeSession('s1');
    const activeSessions = new Set(['s10']); // starts with 's1' but not exact match

    expect(hasActiveSession(session, activeSessions)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// createUpdateStrategy
// ---------------------------------------------------------------------------

describe('createUpdateStrategy', () => {
  const makeStrategy = (
    selectedProject: ProjectViewModel | null,
    selectedSession: SessionListItem | null,
    activeSessions: Set<string> = new Set()
  ) =>
    createUpdateStrategy({
      selectedProject,
      selectedSession,
      activeSessions,
    });

  // --- shouldAllowUpdate ---

  describe('shouldAllowUpdate', () => {
    it('returns { shouldUpdate: true } when no active session', () => {
      const strategy = makeStrategy(null, null, new Set());
      const result = strategy.shouldAllowUpdate([], []);
      expect(result.shouldUpdate).toBe(true);
    });

    it('allows update when session is active but update is additive', () => {
      const session = makeSession('s1');
      const project = makeProject('p1', [session]);
      const activeSessions = new Set(['s1']);

      const strategy = makeStrategy(project, session, activeSessions);
      const result = strategy.shouldAllowUpdate([project], [project]);

      expect(result.shouldUpdate).toBe(true);
    });

    it('blocks update when session is active and update modifies selected session', () => {
      const session = makeSession('s1', { lastActivity: '2024-01-10T00:00:00Z' });
      const project = makeProject('p1', [session]);
      const modifiedSession = makeSession('s1', { lastActivity: '2024-01-15T00:00:00Z' });
      const updatedProject = makeProject('p1', [modifiedSession]);
      const activeSessions = new Set(['s1']);

      const strategy = makeStrategy(project, session, activeSessions);
      const result = strategy.shouldAllowUpdate([project], [updatedProject]);

      expect(result.shouldUpdate).toBe(false);
      expect(result.reason).toBeDefined();
    });

    it('returns reason string when blocking', () => {
      const session = makeSession('s1', { lastActivity: '2024-01-10T00:00:00Z' });
      const project = makeProject('p1', [session]);
      const modifiedSession = makeSession('s1', { lastActivity: '2024-01-15T00:00:00Z' });
      const updatedProject = makeProject('p1', [modifiedSession]);

      const strategy = makeStrategy(project, session, new Set(['s1']));
      const result = strategy.shouldAllowUpdate([project], [updatedProject]);

      expect(typeof result.reason).toBe('string');
      expect(result.reason!.length).toBeGreaterThan(0);
    });
  });

  // --- hasActiveSession ---

  describe('strategy.hasActiveSession()', () => {
    it('returns false when no active sessions', () => {
      const session = makeSession('s1');
      const project = makeProject('p1', [session]);
      const strategy = makeStrategy(project, session, new Set());

      expect(strategy.hasActiveSession()).toBe(false);
    });

    it('returns true when session is in activeSessions', () => {
      const session = makeSession('s1');
      const project = makeProject('p1', [session]);
      const strategy = makeStrategy(project, session, new Set(['s1']));

      expect(strategy.hasActiveSession()).toBe(true);
    });

    it('returns false when selectedSession is null', () => {
      const strategy = makeStrategy(null, null, new Set(['s1']));
      expect(strategy.hasActiveSession()).toBe(false);
    });
  });

  // --- isAdditive ---

  describe('strategy.isAdditive()', () => {
    it('returns true when no selected session', () => {
      const strategy = makeStrategy(null, null);
      expect(strategy.isAdditive([], [])).toBe(true);
    });

    it('returns true when update only adds new sessions', () => {
      const session = makeSession('s1');
      const newSession = makeSession('s2');
      const project = makeProject('p1', [session]);
      const updatedProject = makeProject('p1', [session, newSession]);

      const strategy = makeStrategy(project, session);
      expect(strategy.isAdditive([project], [updatedProject])).toBe(true);
    });

    it('returns false when selected session is modified', () => {
      const session = makeSession('s1', { lastActivity: '2024-01-10T00:00:00Z' });
      const modifiedSession = makeSession('s1', { lastActivity: '2024-01-15T00:00:00Z' });
      const project = makeProject('p1', [session]);
      const updatedProject = makeProject('p1', [modifiedSession]);

      const strategy = makeStrategy(project, session);
      expect(strategy.isAdditive([project], [updatedProject])).toBe(false);
    });
  });
});
