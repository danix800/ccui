import { renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { useURLManagement } from '@/hooks/useURLManagement';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

// Mutable state for router mocks
let mockSessionId: string | undefined = undefined;
let mockSearchParams: URLSearchParams = new URLSearchParams();

vi.mock('react-router-dom', () => ({
  useParams: () => ({ sessionId: mockSessionId }),
  useSearchParams: () => [mockSearchParams],
}));

// Mock sessionStorage
const sessionStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: vi.fn((key: string) => store[key] ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value;
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key];
    }),
    clear: vi.fn(() => {
      store = {};
    }),
  };
})();

Object.defineProperty(window, 'sessionStorage', { value: sessionStorageMock });

const makeProject = (overrides = {}) => ({
  name: 'my-project',
  path: '/home/user/my-project',
  sessions: [] as Array<{
    id: string;
    session_id: string;
    provider_session_id: null;
    provider: string;
    summary: string;
    lastActivity: string;
    messageCount: number;
    projectPath: string;
    projectName: string;
  }>,
  ...overrides,
});

const makeSession = (overrides = {}) => ({
  id: 'session-1',
  session_id: 'session-1',
  provider_session_id: null,
  provider: 'claude' as const,
  summary: 'Test session',
  lastActivity: new Date().toISOString(),
  messageCount: 5,
  projectPath: '/home/user/my-project',
  projectName: 'my-project',
  ...overrides,
});

const makeProps = (overrides = {}) => ({
  projects: [] as ReturnType<typeof makeProject>[],
  selectedProject: null as ReturnType<typeof makeProject> | null,
  setSelectedProject: vi.fn(),
  setSelectedSession: vi.fn(),
  selectedSession: null as ReturnType<typeof makeSession> | null,
  setActiveTab: vi.fn(),
  additionalSessions: {} as Record<string, ReturnType<typeof makeSession>[]>,
  ...overrides,
});

describe('useURLManagement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorageMock.clear();
    mockSessionId = undefined;
    mockSearchParams = new URLSearchParams();
  });

  describe('return values', () => {
    it('returns sessionId and searchParams', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(result.current).toHaveProperty('sessionId');
      expect(result.current).toHaveProperty('searchParams');
    });

    it('returns sessionId from URL params', () => {
      mockSessionId = 'session-abc';
      const props = makeProps();
      const { result } = renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(result.current.sessionId).toBe('session-abc');
    });

    it('returns searchParams object', () => {
      const props = makeProps();
      const { result } = renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(result.current.searchParams).toBeInstanceOf(URLSearchParams);
    });
  });

  describe('URL search params: project and session', () => {
    it('selects project when project param matches project name', () => {
      mockSearchParams = new URLSearchParams({ project: 'my-project' });
      const project = makeProject();
      const props = makeProps({
        projects: [project],
      });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedProject).toHaveBeenCalledWith(project);
    });

    it('selects project when project param matches project path', () => {
      mockSearchParams = new URLSearchParams({ project: '/home/user/my-project' });
      const project = makeProject();
      const props = makeProps({
        projects: [project],
      });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedProject).toHaveBeenCalledWith(project);
    });

    it('does not select project when project param not found', () => {
      mockSearchParams = new URLSearchParams({ project: 'nonexistent-project' });
      const project = makeProject();
      const props = makeProps({ projects: [project] });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedProject).not.toHaveBeenCalled();
    });

    it('does nothing when projects list is empty', () => {
      mockSearchParams = new URLSearchParams({ project: 'my-project' });
      const props = makeProps({ projects: [] });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedProject).not.toHaveBeenCalled();
    });

    it('selects session when session param matches session in project', () => {
      const session = makeSession();
      const project = makeProject({ sessions: [session] });
      mockSearchParams = new URLSearchParams({
        project: 'my-project',
        session: 'session-1',
      });

      const props = makeProps({ projects: [project] });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedSession).toHaveBeenCalledWith(session);
    });

    it('creates placeholder session when session not found in project', () => {
      const project = makeProject();
      mockSearchParams = new URLSearchParams({
        project: 'my-project',
        session: 'unknown-session',
      });

      const props = makeProps({ projects: [project] });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedSession).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'unknown-session',
          summary: 'Loading...',
        })
      );
    });

    it('searches additionalSessions when session not in project.sessions', () => {
      const session = makeSession({ id: 'extra-session', session_id: 'extra-session' });
      const project = makeProject();
      mockSearchParams = new URLSearchParams({
        project: 'my-project',
        session: 'extra-session',
      });

      const props = makeProps({
        projects: [project],
        additionalSessions: { 'my-project': [session] },
      });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedSession).toHaveBeenCalledWith(session);
    });

    it('does not set session when no session param', () => {
      const project = makeProject();
      mockSearchParams = new URLSearchParams({ project: 'my-project' });

      const props = makeProps({ projects: [project] });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedProject).toHaveBeenCalled();
      expect(props.setSelectedSession).not.toHaveBeenCalled();
    });
  });

  describe('URL session ID routing', () => {
    it('selects project and session when sessionId is in URL path', () => {
      const session = makeSession({ id: 'session-path-1', session_id: 'session-path-1' });
      const project = makeProject({ sessions: [session] });
      mockSessionId = 'session-path-1';

      const props = makeProps({ projects: [project] });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedProject).toHaveBeenCalledWith(project);
      expect(props.setSelectedSession).toHaveBeenCalledWith(session);
      expect(props.setActiveTab).toHaveBeenCalledWith('chat');
    });

    it('searches across all projects for session', () => {
      const session = makeSession({
        id: 'session-in-project-2',
        session_id: 'session-in-project-2',
      });
      const project1 = makeProject({ name: 'project-1', path: '/project-1', sessions: [] });
      const project2 = makeProject({
        name: 'project-2',
        path: '/project-2',
        sessions: [session],
      });
      mockSessionId = 'session-in-project-2';

      const props = makeProps({ projects: [project1, project2] });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedProject).toHaveBeenCalledWith(project2);
      expect(props.setSelectedSession).toHaveBeenCalledWith(session);
    });

    it('skips session selection if already selected', () => {
      const session = makeSession({ id: 'session-1' });
      const project = makeProject({ sessions: [session] });
      mockSessionId = 'session-1';

      const props = makeProps({
        projects: [project],
        selectedSession: session,
      });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedSession).not.toHaveBeenCalled();
    });

    it('also searches additionalSessions for session in URL path', () => {
      const session = makeSession({ id: 'extra-1', session_id: 'extra-1' });
      const project = makeProject({ sessions: [] });
      mockSessionId = 'extra-1';

      const props = makeProps({
        projects: [project],
        additionalSessions: { 'my-project': [session] },
      });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedSession).toHaveBeenCalledWith(session);
    });

    it('clears selected session when no sessionId in URL', () => {
      const session = makeSession({ id: 'session-1' });
      const project = makeProject({ sessions: [session] });
      mockSessionId = undefined;

      const props = makeProps({
        projects: [project],
        selectedSession: session,
      });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedSession).toHaveBeenCalledWith(null);
    });

    it('does not clear session when projects list is empty', () => {
      mockSessionId = undefined;

      const session = makeSession();
      const props = makeProps({
        projects: [],
        selectedSession: session,
      });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedSession).not.toHaveBeenCalled();
    });
  });

  describe('new session handling (app- prefix)', () => {
    it('creates placeholder session for app- prefix session ID', () => {
      const project = makeProject();
      mockSessionId = 'app-new-session-123';
      sessionStorageMock.getItem.mockReturnValue('app-new-session-123');

      const props = makeProps({
        projects: [project],
        selectedProject: project,
      });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedSession).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'app-new-session-123',
          summary: 'New Session',
        })
      );
    });

    it('creates placeholder session for new-session- prefix', () => {
      const project = makeProject();
      mockSessionId = 'new-session-abc';

      const props = makeProps({
        projects: [project],
        selectedProject: project,
      });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedSession).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'new-session-abc',
          summary: 'New Session',
        })
      );
    });

    it('uses project param from searchParams when no selectedProject', () => {
      const project = makeProject();
      mockSessionId = 'app-session-xyz';
      mockSearchParams = new URLSearchParams({ project: 'my-project' });

      const props = makeProps({
        projects: [project],
        selectedProject: null,
      });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedSession).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'app-session-xyz',
        })
      );
    });

    it('does not create placeholder if session already selected', () => {
      const session = makeSession({ id: 'app-session-xyz' });
      const project = makeProject();
      mockSessionId = 'app-session-xyz';

      const props = makeProps({
        projects: [project],
        selectedProject: project,
        selectedSession: session,
      });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      // Already selected, should skip
      expect(props.setSelectedSession).not.toHaveBeenCalled();
    });
  });

  describe('placeholder session structure', () => {
    it('includes correct fields in placeholder session', () => {
      const project = makeProject();
      mockSearchParams = new URLSearchParams({
        project: 'my-project',
        session: 'not-found-session',
      });

      const props = makeProps({ projects: [project] });

      renderHook(() =>
        useURLManagement(props as unknown as Parameters<typeof useURLManagement>[0])
      );

      expect(props.setSelectedSession).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'not-found-session',
          session_id: 'not-found-session',
          provider_session_id: null,
          provider: 'claude',
          messageCount: 0,
          projectPath: '/home/user/my-project',
          projectName: 'my-project',
        })
      );
    });
  });
});
