import { renderHook } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import { useSessionData } from '@/components/sidebar/hooks/useSessionData';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

const makeProject = (name = 'my-project') => ({
  name,
  displayName: name,
  path: `/path/${name}`,
  sessionMeta: { totalCount: 5, hasMore: true },
});

const makeSession = (overrides: Record<string, unknown> = {}) => ({
  id: 'sess-1',
  session_id: 'sess-1',
  provider: 'claude',
  summary: 'My session',
  lastActivity: new Date().toISOString(),
  messageCount: 10,
  projectPath: '/path/my-project',
  projectName: 'my-project',
  ...overrides,
});

describe('useSessionData', () => {
  const currentTime = new Date('2024-01-15T12:00:00Z');

  describe('projectActiveSessions', () => {
    it('returns empty when no sessions match activeSessions', () => {
      const project = makeProject();
      const getAllSessions = vi.fn().mockReturnValue([makeSession()]);
      const { result } = renderHook(() =>
        useSessionData(project as never, getAllSessions, {}, currentTime)
      );
      expect(result.current.projectActiveSessions).toHaveLength(0);
    });

    it('returns active sessions when session ids match', () => {
      const project = makeProject();
      const session = makeSession({ id: 'sess-abc', session_id: 'sess-abc' });
      const getAllSessions = vi.fn().mockReturnValue([session]);
      const activeSessions = { 'sess-abc': { status: 'running' } };
      const { result } = renderHook(() =>
        useSessionData(project as never, getAllSessions, activeSessions as never, currentTime)
      );
      expect(result.current.projectActiveSessions).toHaveLength(1);
    });

    it('filters out idle sessions', () => {
      const project = makeProject();
      const session = makeSession({ id: 'sess-x', session_id: 'sess-x' });
      const getAllSessions = vi.fn().mockReturnValue([session]);
      const activeSessions = { 'sess-x': { status: 'idle' } };
      const { result } = renderHook(() =>
        useSessionData(project as never, getAllSessions, activeSessions as never, currentTime)
      );
      expect(result.current.projectActiveSessions).toHaveLength(0);
    });

    it('handles array-style activeSessions', () => {
      const project = makeProject();
      const session = makeSession({ id: 'sess-arr', session_id: 'sess-arr' });
      const getAllSessions = vi.fn().mockReturnValue([session]);
      const { result } = renderHook(() =>
        useSessionData(project as never, getAllSessions, ['sess-arr'], currentTime)
      );
      expect(result.current.projectActiveSessions).toHaveLength(1);
      expect(result.current.projectActiveSessions[0].status).toBe('running');
    });
  });

  describe('projectStatus', () => {
    it('returns null when no active sessions', () => {
      const project = makeProject();
      const getAllSessions = vi.fn().mockReturnValue([]);
      const { result } = renderHook(() =>
        useSessionData(project as never, getAllSessions, {}, currentTime)
      );
      expect(result.current.projectStatus).toBeNull();
    });

    it('returns "waiting_input" when a session is waiting for input', () => {
      const project = makeProject();
      const session = makeSession({ id: 'sess-w', session_id: 'sess-w' });
      const getAllSessions = vi.fn().mockReturnValue([session]);
      const activeSessions = { 'sess-w': { status: 'waiting_input' } };
      const { result } = renderHook(() =>
        useSessionData(project as never, getAllSessions, activeSessions as never, currentTime)
      );
      expect(result.current.projectStatus).toBe('waiting_input');
    });

    it('returns "running" when a session is running', () => {
      const project = makeProject();
      const session = makeSession({ id: 'sess-r', session_id: 'sess-r' });
      const getAllSessions = vi.fn().mockReturnValue([session]);
      const activeSessions = { 'sess-r': { status: 'running' } };
      const { result } = renderHook(() =>
        useSessionData(project as never, getAllSessions, activeSessions as never, currentTime)
      );
      expect(result.current.projectStatus).toBe('running');
    });
  });

  describe('processSessionData', () => {
    it('processes a Claude session correctly', () => {
      const project = makeProject();
      const session = makeSession({
        provider: 'claude',
        summary: 'My Claude session',
        messageCount: 5,
      });
      const getAllSessions = vi.fn().mockReturnValue([session]);
      const { result } = renderHook(() =>
        useSessionData(project as never, getAllSessions, {}, currentTime)
      );
      const data = result.current.processSessionData(session as never);
      expect(data.isCursorSession).toBe(false);
      expect(data.isCodexSession).toBe(false);
      expect(data.isOpencodeSession).toBe(false);
      expect(data.sessionName).toBe('My Claude session');
      expect(data.messageCount).toBe(5);
    });

    it('identifies cursor sessions', () => {
      const project = makeProject();
      const session = makeSession({ provider: 'cursor', summary: 'Cursor' });
      const getAllSessions = vi.fn().mockReturnValue([session]);
      const { result } = renderHook(() =>
        useSessionData(project as never, getAllSessions, {}, currentTime)
      );
      const data = result.current.processSessionData(session as never);
      expect(data.isCursorSession).toBe(true);
    });

    it('identifies codex sessions', () => {
      const project = makeProject();
      const session = makeSession({ provider: 'codex', summary: '' });
      const getAllSessions = vi.fn().mockReturnValue([session]);
      const { result } = renderHook(() =>
        useSessionData(project as never, getAllSessions, {}, currentTime)
      );
      const data = result.current.processSessionData(session as never);
      expect(data.isCodexSession).toBe(true);
      expect(data.sessionName).toBe('projects.codexSession');
    });

    it('identifies opencode sessions', () => {
      const project = makeProject();
      const session = makeSession({ provider: 'opencode', summary: '' });
      const getAllSessions = vi.fn().mockReturnValue([session]);
      const { result } = renderHook(() =>
        useSessionData(project as never, getAllSessions, {}, currentTime)
      );
      const data = result.current.processSessionData(session as never);
      expect(data.isOpencodeSession).toBe(true);
      expect(data.sessionName).toBe('projects.opencodeSession');
    });

    it('uses fallback session name when summary is empty', () => {
      const project = makeProject();
      const session = makeSession({ provider: 'claude', summary: '' });
      const getAllSessions = vi.fn().mockReturnValue([session]);
      const { result } = renderHook(() =>
        useSessionData(project as never, getAllSessions, {}, currentTime)
      );
      const data = result.current.processSessionData(session as never);
      expect(data.sessionName).toBe('projects.newSession');
    });

    it('marks session as active when in activeSessions', () => {
      const project = makeProject();
      const session = makeSession({ id: 'active-sess', session_id: 'active-sess' });
      const getAllSessions = vi.fn().mockReturnValue([session]);
      const activeSessions = { 'active-sess': { status: 'running' } };
      const { result } = renderHook(() =>
        useSessionData(project as never, getAllSessions, activeSessions as never, currentTime)
      );
      const data = result.current.processSessionData(session as never);
      expect(data.hasActiveStatus).toBe(true);
      expect(data.sessionStatus).toBe('running');
    });
  });

  describe('getSessionCountDisplay', () => {
    it('returns count with + when hasMore and count >= 5', () => {
      const project = makeProject();
      const sessions = Array.from({ length: 5 }, (_, i) => makeSession({ id: `s${i}` }));
      const getAllSessions = vi.fn().mockReturnValue(sessions);
      const { result } = renderHook(() =>
        useSessionData(project as never, getAllSessions, {}, currentTime)
      );
      const display = result.current.getSessionCountDisplay();
      expect(display).toContain('+');
    });

    it('returns exact count without + when hasMore is false', () => {
      const project = { ...makeProject(), sessionMeta: { totalCount: 3, hasMore: false } };
      const sessions = Array.from({ length: 3 }, (_, i) => makeSession({ id: `s${i}` }));
      const getAllSessions = vi.fn().mockReturnValue(sessions);
      const { result } = renderHook(() =>
        useSessionData(project as never, getAllSessions, {}, currentTime)
      );
      const display = result.current.getSessionCountDisplay();
      expect(display).toBe('3 sessions');
    });

    it('returns "1 session" (singular) for single session', () => {
      const project = { ...makeProject(), sessionMeta: { totalCount: 1, hasMore: false } };
      const getAllSessions = vi.fn().mockReturnValue([makeSession()]);
      const { result } = renderHook(() =>
        useSessionData(project as never, getAllSessions, {}, currentTime)
      );
      expect(result.current.getSessionCountDisplay()).toBe('1 session');
    });
  });
});
