/**
 * Regression: SessionRefBadge click MUST switch to the referenced session's
 * project before navigating to /session/:id. Otherwise useURLManagement falls
 * back to the currently selected project and the wrong session loads.
 *
 * Root cause (pre-fix): useMainContentProps's onNavigateToSession discarded
 * the projectId argument and only called navigate(`/session/${id}`).
 */
import { renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { useMainContentProps } from '@/hooks/useMainContentProps';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

type Project = {
  name: string;
  path: string;
  sessions: unknown[];
};

const makeProject = (overrides: Partial<Project> = {}): Project => ({
  name: 'current-project',
  path: '/Users/u/current-project',
  sessions: [],
  ...overrides,
});

function makeParams(overrides: Record<string, unknown> = {}) {
  return {
    projects: [] as Project[],
    selectedProject: null as Project | null,
    selectedSession: null,
    activeTab: 'chat',
    setActiveTab: vi.fn(),
    ws: null,
    sendMessage: vi.fn(),
    messages: [],
    isMobile: false,
    isPWA: false,
    setSidebarOpen: vi.fn(),
    setSelectedProject: vi.fn(),
    isLoadingProjects: false,
    setIsInputFocused: vi.fn(),
    markSessionAsActive: vi.fn(),
    markSessionAsInactive: vi.fn(),
    markSessionAsProcessing: vi.fn(),
    markSessionAsNotProcessing: vi.fn(),
    processingSessions: new Set<string>(),
    replaceTemporarySession: vi.fn(),
    setShowSettings: vi.fn(),
    autoExpandTools: false,
    showRawParameters: false,
    showBashOutput: false,
    showThinking: false,
    autoScrollToBottom: true,
    sendByCtrlEnter: false,
    externalMessageUpdate: 0,
    isSplitEnabled: false,
    setIsSplitEnabled: vi.fn(),
    externalProjectSelect: null,
    externalSessionSelect: null,
    clearExternalSelection: vi.fn(),
    ...overrides,
  } as unknown as Parameters<typeof useMainContentProps>[0];
}

describe('useMainContentProps.onNavigateToSession (session ref cross-project)', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
  });

  it('switches selectedProject when projectId matches a project by path, then navigates', () => {
    const current = makeProject({ name: 'current', path: '/Users/u/current' });
    const target = makeProject({ name: 'target', path: '/Users/u/target' });
    const setSelectedProject = vi.fn();

    const { result } = renderHook(() =>
      useMainContentProps(
        makeParams({
          projects: [current, target],
          selectedProject: current,
          setSelectedProject,
        })
      )
    );

    result.current.mainContentProps.onNavigateToSession('/Users/u/target', 'app-xyz');

    expect(setSelectedProject).toHaveBeenCalledTimes(1);
    expect(setSelectedProject).toHaveBeenCalledWith(target);
    expect(mockNavigate).toHaveBeenCalledWith('/session/app-xyz');
  });

  it('matches project by name when path lookup fails', () => {
    const current = makeProject({ name: 'current', path: '/Users/u/current' });
    const target = makeProject({ name: 'aliased-target', path: '/Users/u/target' });
    const setSelectedProject = vi.fn();

    const { result } = renderHook(() =>
      useMainContentProps(
        makeParams({
          projects: [current, target],
          selectedProject: current,
          setSelectedProject,
        })
      )
    );

    result.current.mainContentProps.onNavigateToSession('aliased-target', 'app-xyz');

    expect(setSelectedProject).toHaveBeenCalledWith(target);
    expect(mockNavigate).toHaveBeenCalledWith('/session/app-xyz');
  });

  it('does NOT call setSelectedProject when target project is already selected', () => {
    const current = makeProject({ name: 'current', path: '/Users/u/current' });
    const setSelectedProject = vi.fn();

    const { result } = renderHook(() =>
      useMainContentProps(
        makeParams({
          projects: [current],
          selectedProject: current,
          setSelectedProject,
        })
      )
    );

    result.current.mainContentProps.onNavigateToSession('/Users/u/current', 'app-xyz');

    expect(setSelectedProject).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith('/session/app-xyz');
  });

  it('does NOT call setSelectedProject when projectId does not match any registered project', () => {
    const current = makeProject({ name: 'current', path: '/Users/u/current' });
    const setSelectedProject = vi.fn();

    const { result } = renderHook(() =>
      useMainContentProps(
        makeParams({
          projects: [current],
          selectedProject: current,
          setSelectedProject,
        })
      )
    );

    result.current.mainContentProps.onNavigateToSession('/Users/u/unknown', 'app-xyz');

    expect(setSelectedProject).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith('/session/app-xyz');
  });

  it('legacy callers passing empty projectId keep navigating without touching project state', () => {
    const current = makeProject({ name: 'current', path: '/Users/u/current' });
    const setSelectedProject = vi.fn();

    const { result } = renderHook(() =>
      useMainContentProps(
        makeParams({
          projects: [current],
          selectedProject: current,
          setSelectedProject,
        })
      )
    );

    result.current.mainContentProps.onNavigateToSession('', 'app-xyz');

    expect(setSelectedProject).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith('/session/app-xyz');
  });
});
