import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { useDeleteConfirmation } from '@/hooks/useDeleteConfirmation';
import { api } from '@/utils/api';

import type { DeleteMultiSessionsConfirmation, SessionDeleteConfirmation } from '@/types/hooks';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('@/utils/api', () => ({
  api: {
    deleteProject: vi.fn(),
  },
}));

// ---------------------------------------------------------------------------
// Test fixture types
// ---------------------------------------------------------------------------

// Build a minimal Project-like object (hook uses project.name, project.path, project.sessions)
function makeProject(
  overrides: {
    name?: string;
    path?: string;
    id?: string;
    sessions?: { id: string }[];
  } = {}
) {
  return {
    id: overrides.id ?? 'proj-1',
    name: overrides.name ?? 'my-project',
    displayName: 'My Project',
    path: overrides.path ?? '/path/to/project',
    type: 'local',
    created_at: '2024-01-01T00:00:00.000Z',
    sessions: overrides.sessions ?? [],
    sessionCount: overrides.sessions?.length ?? 0,
  };
}

function makeDeleteConfirmation(
  overrides?: Partial<DeleteMultiSessionsConfirmation>
): DeleteMultiSessionsConfirmation {
  return {
    project: makeProject() as unknown as DeleteMultiSessionsConfirmation['project'],
    sessionCount: 0,
    ...overrides,
  };
}

function makeSessionDeleteConfirmation(
  overrides?: Partial<SessionDeleteConfirmation>
): SessionDeleteConfirmation {
  return {
    projectName: 'my-project',
    sessionId: 'session-abc',
    sessionTitle: 'Test Session',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Default hook props factory
// ---------------------------------------------------------------------------
function makeProps(overrides: Partial<Parameters<typeof useDeleteConfirmation>[0]> = {}) {
  const deleteConfirmation = overrides.deleteConfirmation ?? null;
  const setDeleteConfirmation = overrides.setDeleteConfirmation ?? vi.fn();
  const sessionDeleteConfirmation = overrides.sessionDeleteConfirmation ?? null;
  const setSessionDeleteConfirmation = overrides.setSessionDeleteConfirmation ?? vi.fn();
  const deleteAllSessionsConfirmation = overrides.deleteAllSessionsConfirmation ?? null;
  const setDeleteAllSessionsConfirmation = overrides.setDeleteAllSessionsConfirmation ?? vi.fn();
  const deletingProjects = overrides.deletingProjects ?? new Set<string>();
  const setDeletingProjects = overrides.setDeletingProjects ?? vi.fn();
  const onProjectDelete = overrides.onProjectDelete;
  const onSessionDelete = overrides.onSessionDelete ?? vi.fn().mockResolvedValue(undefined);
  const t = overrides.t ?? ((key: string) => key);

  return {
    deleteConfirmation,
    setDeleteConfirmation,
    sessionDeleteConfirmation,
    setSessionDeleteConfirmation,
    deleteAllSessionsConfirmation,
    setDeleteAllSessionsConfirmation,
    deletingProjects,
    setDeletingProjects,
    onProjectDelete,
    onSessionDelete,
    t,
  };
}

describe('useDeleteConfirmation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('alert', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('return shape', () => {
    it('returns all 6 callback functions', () => {
      const { result } = renderHook(() => useDeleteConfirmation(makeProps()));

      expect(typeof result.current.confirmDeleteProject).toBe('function');
      expect(typeof result.current.confirmDeleteSession).toBe('function');
      expect(typeof result.current.confirmDeleteAllSessions).toBe('function');
      expect(typeof result.current.cancelDeleteProject).toBe('function');
      expect(typeof result.current.cancelDeleteSession).toBe('function');
      expect(typeof result.current.cancelDeleteAllSessions).toBe('function');
    });
  });

  // ---------------------------------------------------------------------------
  // confirmDeleteProject
  // ---------------------------------------------------------------------------
  describe('confirmDeleteProject', () => {
    it('does nothing when deleteConfirmation is null', async () => {
      const setDeleteConfirmation = vi.fn();
      const { result } = renderHook(() =>
        useDeleteConfirmation(makeProps({ deleteConfirmation: null, setDeleteConfirmation }))
      );

      await act(async () => {
        await result.current.confirmDeleteProject();
      });

      expect(setDeleteConfirmation).not.toHaveBeenCalled();
    });

    it('clears deleteConfirmation before making API call', async () => {
      const mockApiDeleteProject = vi.mocked(api.deleteProject);
      mockApiDeleteProject.mockResolvedValue({ ok: true } as unknown as Response);

      const setDeleteConfirmation = vi.fn();
      const deleteConfirmation = makeDeleteConfirmation({ sessionCount: 0 });

      const { result } = renderHook(() =>
        useDeleteConfirmation(makeProps({ deleteConfirmation, setDeleteConfirmation }))
      );

      await act(async () => {
        await result.current.confirmDeleteProject();
      });

      expect(setDeleteConfirmation).toHaveBeenCalledWith(null);
    });

    it('calls api.deleteProject with force=false when sessionCount=0', async () => {
      const mockApiDeleteProject = vi.mocked(api.deleteProject);
      mockApiDeleteProject.mockResolvedValue({ ok: true } as unknown as Response);

      const deleteConfirmation = makeDeleteConfirmation({ sessionCount: 0 });

      const { result } = renderHook(() => useDeleteConfirmation(makeProps({ deleteConfirmation })));

      await act(async () => {
        await result.current.confirmDeleteProject();
      });

      expect(mockApiDeleteProject).toHaveBeenCalledWith(deleteConfirmation.project.path, false);
    });

    it('calls api.deleteProject with force=true when sessionCount>0', async () => {
      const mockApiDeleteProject = vi.mocked(api.deleteProject);
      mockApiDeleteProject.mockResolvedValue({ ok: true } as unknown as Response);

      const deleteConfirmation = makeDeleteConfirmation({ sessionCount: 3 });

      const { result } = renderHook(() => useDeleteConfirmation(makeProps({ deleteConfirmation })));

      await act(async () => {
        await result.current.confirmDeleteProject();
      });

      expect(mockApiDeleteProject).toHaveBeenCalledWith(deleteConfirmation.project.path, true);
    });

    it('calls onProjectDelete with project when API succeeds', async () => {
      const mockApiDeleteProject = vi.mocked(api.deleteProject);
      mockApiDeleteProject.mockResolvedValue({ ok: true } as unknown as Response);

      const onProjectDelete = vi.fn();
      const deleteConfirmation = makeDeleteConfirmation();

      const { result } = renderHook(() =>
        useDeleteConfirmation(makeProps({ deleteConfirmation, onProjectDelete }))
      );

      await act(async () => {
        await result.current.confirmDeleteProject();
      });

      expect(onProjectDelete).toHaveBeenCalledWith(deleteConfirmation.project);
    });

    it('does not call onProjectDelete when not provided', async () => {
      const mockApiDeleteProject = vi.mocked(api.deleteProject);
      mockApiDeleteProject.mockResolvedValue({ ok: true } as unknown as Response);

      const deleteConfirmation = makeDeleteConfirmation();

      const { result } = renderHook(() =>
        useDeleteConfirmation(makeProps({ deleteConfirmation, onProjectDelete: undefined }))
      );

      await act(async () => {
        await result.current.confirmDeleteProject();
      });

      // No error means onProjectDelete wasn't called (no spy to check)
      expect(true).toBe(true);
    });

    it('shows alert when API returns ok=false', async () => {
      const mockApiDeleteProject = vi.mocked(api.deleteProject);
      mockApiDeleteProject.mockResolvedValue({
        ok: false,
        json: vi.fn().mockResolvedValue({ error: 'Project not found' }),
      } as unknown as Response);

      const deleteConfirmation = makeDeleteConfirmation();

      const { result } = renderHook(() => useDeleteConfirmation(makeProps({ deleteConfirmation })));

      await act(async () => {
        await result.current.confirmDeleteProject();
      });

      expect(alert).toHaveBeenCalledWith('Project not found');
    });

    it('shows fallback alert when API error has no message', async () => {
      const mockApiDeleteProject = vi.mocked(api.deleteProject);
      mockApiDeleteProject.mockResolvedValue({
        ok: false,
        json: vi.fn().mockResolvedValue({}),
      } as unknown as Response);

      const t = vi.fn((key: string) => `translated:${key}`);
      const deleteConfirmation = makeDeleteConfirmation();

      const { result } = renderHook(() =>
        useDeleteConfirmation(makeProps({ deleteConfirmation, t }))
      );

      await act(async () => {
        await result.current.confirmDeleteProject();
      });

      expect(alert).toHaveBeenCalledWith('translated:messages.deleteProjectFailed');
    });

    it('shows error alert on network exception', async () => {
      const mockApiDeleteProject = vi.mocked(api.deleteProject);
      mockApiDeleteProject.mockRejectedValue(new Error('Network error'));

      const t = vi.fn((key: string) => `translated:${key}`);
      const deleteConfirmation = makeDeleteConfirmation();

      const { result } = renderHook(() =>
        useDeleteConfirmation(makeProps({ deleteConfirmation, t }))
      );

      await act(async () => {
        await result.current.confirmDeleteProject();
      });

      expect(alert).toHaveBeenCalledWith('translated:messages.deleteProjectError');
    });

    it('removes project from deletingProjects in finally block', async () => {
      const mockApiDeleteProject = vi.mocked(api.deleteProject);
      mockApiDeleteProject.mockResolvedValue({ ok: true } as unknown as Response);

      const setDeletingProjects = vi.fn();
      const deleteConfirmation = makeDeleteConfirmation();

      const { result } = renderHook(() =>
        useDeleteConfirmation(makeProps({ deleteConfirmation, setDeletingProjects }))
      );

      await act(async () => {
        await result.current.confirmDeleteProject();
      });

      // setDeletingProjects called twice: once to add, once in finally to remove
      expect(setDeletingProjects).toHaveBeenCalledTimes(2);

      // The finally callback should produce a Set without the project
      const finallyCallback = setDeletingProjects.mock.calls[1][0];
      const resultSet = finallyCallback(new Set(['my-project', 'other-project']));
      expect(resultSet.has('my-project')).toBe(false);
      expect(resultSet.has('other-project')).toBe(true);
    });
  });

  // ---------------------------------------------------------------------------
  // confirmDeleteSession
  // ---------------------------------------------------------------------------
  describe('confirmDeleteSession', () => {
    it('does nothing when sessionDeleteConfirmation is null', async () => {
      const onSessionDelete = vi.fn().mockResolvedValue(undefined);
      const { result } = renderHook(() =>
        useDeleteConfirmation(makeProps({ sessionDeleteConfirmation: null, onSessionDelete }))
      );

      await act(async () => {
        await result.current.confirmDeleteSession();
      });

      expect(onSessionDelete).not.toHaveBeenCalled();
    });

    it('clears sessionDeleteConfirmation and calls onSessionDelete', async () => {
      const onSessionDelete = vi.fn().mockResolvedValue(undefined);
      const setSessionDeleteConfirmation = vi.fn();
      const sessionDeleteConfirmation = makeSessionDeleteConfirmation();

      const { result } = renderHook(() =>
        useDeleteConfirmation(
          makeProps({ sessionDeleteConfirmation, setSessionDeleteConfirmation, onSessionDelete })
        )
      );

      await act(async () => {
        await result.current.confirmDeleteSession();
      });

      expect(setSessionDeleteConfirmation).toHaveBeenCalledWith(null);
      expect(onSessionDelete).toHaveBeenCalledWith('session-abc', 'my-project');
    });

    it('handles onSessionDelete rejection gracefully', async () => {
      const onSessionDelete = vi.fn().mockRejectedValue(new Error('Delete failed'));
      const sessionDeleteConfirmation = makeSessionDeleteConfirmation();

      const { result } = renderHook(() =>
        useDeleteConfirmation(makeProps({ sessionDeleteConfirmation, onSessionDelete }))
      );

      await act(async () => {
        // Should not throw
        await result.current.confirmDeleteSession();
      });

      expect(true).toBe(true); // reached here without throwing
    });
  });

  // ---------------------------------------------------------------------------
  // confirmDeleteAllSessions
  // ---------------------------------------------------------------------------
  describe('confirmDeleteAllSessions', () => {
    it('does nothing when deleteAllSessionsConfirmation is null', async () => {
      const onSessionDelete = vi.fn().mockResolvedValue(undefined);
      const { result } = renderHook(() =>
        useDeleteConfirmation(makeProps({ deleteAllSessionsConfirmation: null, onSessionDelete }))
      );

      await act(async () => {
        await result.current.confirmDeleteAllSessions();
      });

      expect(onSessionDelete).not.toHaveBeenCalled();
    });

    it('clears deleteAllSessionsConfirmation', async () => {
      const onSessionDelete = vi.fn().mockResolvedValue(undefined);
      const setDeleteAllSessionsConfirmation = vi.fn();
      const project = makeProject({ sessions: [{ id: 'sess-1' }, { id: 'sess-2' }] });
      const deleteAllSessionsConfirmation = makeDeleteConfirmation({
        project: project as unknown as DeleteMultiSessionsConfirmation['project'],
        sessionCount: 2,
      });

      const { result } = renderHook(() =>
        useDeleteConfirmation(
          makeProps({
            deleteAllSessionsConfirmation,
            setDeleteAllSessionsConfirmation,
            onSessionDelete,
          })
        )
      );

      await act(async () => {
        await result.current.confirmDeleteAllSessions();
      });

      expect(setDeleteAllSessionsConfirmation).toHaveBeenCalledWith(null);
    });

    it('calls onSessionDelete for each session in the project', async () => {
      const onSessionDelete = vi.fn().mockResolvedValue(undefined);
      const project = makeProject({
        name: 'test-proj',
        sessions: [{ id: 'sess-1' }, { id: 'sess-2' }, { id: 'sess-3' }],
      });
      const deleteAllSessionsConfirmation = makeDeleteConfirmation({
        project: project as unknown as DeleteMultiSessionsConfirmation['project'],
        sessionCount: 3,
      });

      const { result } = renderHook(() =>
        useDeleteConfirmation(makeProps({ deleteAllSessionsConfirmation, onSessionDelete }))
      );

      await act(async () => {
        await result.current.confirmDeleteAllSessions();
      });

      expect(onSessionDelete).toHaveBeenCalledTimes(3);
      expect(onSessionDelete).toHaveBeenCalledWith('sess-1', 'test-proj');
      expect(onSessionDelete).toHaveBeenCalledWith('sess-2', 'test-proj');
      expect(onSessionDelete).toHaveBeenCalledWith('sess-3', 'test-proj');
    });

    it('handles project with no sessions gracefully', async () => {
      const onSessionDelete = vi.fn().mockResolvedValue(undefined);
      const project = makeProject({ sessions: [] });
      const deleteAllSessionsConfirmation = makeDeleteConfirmation({
        project: project as unknown as DeleteMultiSessionsConfirmation['project'],
        sessionCount: 0,
      });

      const { result } = renderHook(() =>
        useDeleteConfirmation(makeProps({ deleteAllSessionsConfirmation, onSessionDelete }))
      );

      await act(async () => {
        await result.current.confirmDeleteAllSessions();
      });

      expect(onSessionDelete).not.toHaveBeenCalled();
    });

    it('handles onSessionDelete errors gracefully', async () => {
      const onSessionDelete = vi.fn().mockRejectedValue(new Error('Deletion error'));
      const project = makeProject({ sessions: [{ id: 'sess-1' }] });
      const deleteAllSessionsConfirmation = makeDeleteConfirmation({
        project: project as unknown as DeleteMultiSessionsConfirmation['project'],
        sessionCount: 1,
      });

      const { result } = renderHook(() =>
        useDeleteConfirmation(makeProps({ deleteAllSessionsConfirmation, onSessionDelete }))
      );

      await act(async () => {
        await result.current.confirmDeleteAllSessions();
      });

      expect(true).toBe(true); // did not throw
    });
  });

  // ---------------------------------------------------------------------------
  // Cancel handlers
  // ---------------------------------------------------------------------------
  describe('cancelDeleteProject', () => {
    it('calls setDeleteConfirmation with null', () => {
      const setDeleteConfirmation = vi.fn();
      const { result } = renderHook(() =>
        useDeleteConfirmation(makeProps({ setDeleteConfirmation }))
      );

      act(() => {
        result.current.cancelDeleteProject();
      });

      expect(setDeleteConfirmation).toHaveBeenCalledWith(null);
    });
  });

  describe('cancelDeleteSession', () => {
    it('calls setSessionDeleteConfirmation with null', () => {
      const setSessionDeleteConfirmation = vi.fn();
      const { result } = renderHook(() =>
        useDeleteConfirmation(makeProps({ setSessionDeleteConfirmation }))
      );

      act(() => {
        result.current.cancelDeleteSession();
      });

      expect(setSessionDeleteConfirmation).toHaveBeenCalledWith(null);
    });
  });

  describe('cancelDeleteAllSessions', () => {
    it('calls setDeleteAllSessionsConfirmation with null', () => {
      const setDeleteAllSessionsConfirmation = vi.fn();
      const { result } = renderHook(() =>
        useDeleteConfirmation(makeProps({ setDeleteAllSessionsConfirmation }))
      );

      act(() => {
        result.current.cancelDeleteAllSessions();
      });

      expect(setDeleteAllSessionsConfirmation).toHaveBeenCalledWith(null);
    });
  });

  // ---------------------------------------------------------------------------
  // Translation function
  // ---------------------------------------------------------------------------
  describe('translation function', () => {
    it('uses t() for error messages', async () => {
      const mockApiDeleteProject = vi.mocked(api.deleteProject);
      mockApiDeleteProject.mockRejectedValue(new Error('fail'));

      const t = vi.fn().mockReturnValue('custom error message');

      const deleteConfirmation = makeDeleteConfirmation();

      const { result } = renderHook(() =>
        useDeleteConfirmation(makeProps({ deleteConfirmation, t }))
      );

      await act(async () => {
        await result.current.confirmDeleteProject();
      });

      expect(t).toHaveBeenCalledWith('messages.deleteProjectError');
      expect(alert).toHaveBeenCalledWith('custom error message');
    });
  });
});
