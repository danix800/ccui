import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import Sidebar from '@/components/Sidebar';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

// Mock all hooks
vi.mock('@/hooks/useSidebar', () => ({
  useSidebarState: () => ({
    expandedProjects: new Set(),
    setExpandedProjects: vi.fn(),
    editingProject: null,
    setEditingProject: vi.fn(),
    editingName: '',
    setEditingName: vi.fn(),
    showNewProject: false,
    setShowNewProject: vi.fn(),
    isRefreshing: false,
    setIsRefreshing: vi.fn(),
    projectSortOrder: 'name',
    setProjectSortOrder: vi.fn(),
    editingSession: null,
    setEditingSession: vi.fn(),
    editingSessionName: '',
    setEditingSessionName: vi.fn(),
    generatingSummary: {},
    setGeneratingSummary: vi.fn(),
    searchFilter: '',
    setSearchFilter: vi.fn(),
    deletingProjects: new Set(),
    setDeletingProjects: vi.fn(),
    deleteConfirmation: null,
    setDeleteConfirmation: vi.fn(),
    sessionDeleteConfirmation: null,
    setSessionDeleteConfirmation: vi.fn(),
    deleteAllSessionsConfirmation: null,
    setDeleteAllSessionsConfirmation: vi.fn(),
    contextMenu: null,
    setContextMenu: vi.fn(),
    copyToast: null,
    setCopyToast: vi.fn(),
    providerFilter: 'all',
    setProviderFilter: vi.fn(),
  }),
}));

vi.mock('@/hooks/useProjects', () => ({
  useStarredProjects: () => ({
    starredProjects: new Set(),
    isProjectStarred: vi.fn().mockReturnValue(false),
    toggleStarProject: vi.fn(),
  }),
  useProjectManagement: () => ({
    toggleProject: vi.fn(),
    startEditing: vi.fn(),
    cancelEditing: vi.fn(),
    saveProjectName: vi.fn(),
    deleteProject: vi.fn(),
  }),
}));

vi.mock('@/hooks/usePinnedSessions', () => ({
  usePinnedSessions: () => ({
    pinnedMap: {},
    isPinned: vi.fn().mockReturnValue(false),
    togglePin: vi.fn(),
  }),
}));

vi.mock('@/hooks/useMenuOperations', () => ({
  useContextMenu: () => ({
    handleContextMenu: vi.fn(),
    handleContextMenuRename: vi.fn(),
    handleContextMenuCopyName: vi.fn(),
    handleContextMenuCopyPath: vi.fn(),
    handleContextMenuCopyJsonlProjectPath: vi.fn(),
    handleContextMenuDeleteAllSessions: vi.fn(),
    handleContextMenuDelete: vi.fn(),
  }),
}));

vi.mock('@/hooks/useDeleteConfirmation', () => ({
  useDeleteConfirmation: () => ({
    cancelDeleteProject: vi.fn(),
    confirmDeleteProject: vi.fn(),
    cancelDeleteSession: vi.fn(),
    cancelDeleteAllSessions: vi.fn(),
    confirmDeleteAllSessions: vi.fn(),
  }),
}));

vi.mock('@/features/chat/hooks/useSessionManagement', () => ({
  useSessionManagement: () => ({
    handleSessionClick: vi.fn(),
    showDeleteSessionConfirmation: vi.fn(),
    updateSessionSummary: vi.fn(),
    confirmDeleteSession: vi.fn(),
  }),
}));

vi.mock('@/features/taskmaster/contexts/useTaskMaster', () => ({
  useTaskMaster: () => ({
    setCurrentProject: vi.fn(),
    mcpServerStatus: {},
  }),
}));

vi.mock('@/features/taskmaster/contexts/useTasksSettings', () => ({
  useTasksSettings: () => ({
    tasksEnabled: false,
  }),
}));

vi.mock('@/utils/sidebarUtils', () => ({
  getAllSessions: vi.fn().mockReturnValue([]),
  sortProjects: vi.fn().mockImplementation((projects) => projects),
  filterProjects: vi.fn().mockImplementation((projects) => projects),
  createTouchHandler: vi.fn().mockReturnValue(() => {}),
}));

// Mock child components to keep tests focused
vi.mock('@/components/sidebar/SidebarModals', () => ({
  default: () => <div data-testid="sidebar-modals" />,
}));

vi.mock('@/components/sidebar/SidebarHeader', () => ({
  default: () => <div data-testid="sidebar-header" />,
}));

vi.mock('@/components/sidebar/ActionButtons', () => ({
  default: () => <div data-testid="action-buttons" />,
}));

vi.mock('@/components/sidebar/SearchFilter', () => ({
  default: () => <div data-testid="search-filter" />,
}));

vi.mock('@/components/sidebar/ProjectsList', () => ({
  default: () => <div data-testid="projects-list" />,
}));

vi.mock('@/components/sidebar/SidebarSettings', () => ({
  default: () => <div data-testid="sidebar-settings" />,
}));

vi.mock('@/components/inbox/InboxSidebarEntry', () => ({
  default: () => null,
}));

const defaultProps = {
  projects: [],
  additionalSessions: {},
  loadingSessions: {},
  initialSessionsLoaded: {},
  currentTime: new Date(),
  loadMoreSessions: vi.fn(),
};

describe('Sidebar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the sidebar container', () => {
    render(<Sidebar {...defaultProps} />);
    expect(screen.getByTestId('sidebar')).toBeInTheDocument();
  });

  it('renders SidebarModals', () => {
    render(<Sidebar {...defaultProps} />);
    expect(screen.getByTestId('sidebar-modals')).toBeInTheDocument();
  });

  it('renders SidebarHeader', () => {
    render(<Sidebar {...defaultProps} />);
    expect(screen.getByTestId('sidebar-header')).toBeInTheDocument();
  });

  it('renders ActionButtons', () => {
    render(<Sidebar {...defaultProps} />);
    expect(screen.getByTestId('action-buttons')).toBeInTheDocument();
  });

  it('renders ProjectsList', () => {
    render(<Sidebar {...defaultProps} />);
    expect(screen.getByTestId('projects-list')).toBeInTheDocument();
  });

  it('renders SidebarSettings', () => {
    render(<Sidebar {...defaultProps} />);
    expect(screen.getByTestId('sidebar-settings')).toBeInTheDocument();
  });

  it('shows SearchFilter when projects exist', () => {
    const projects = [
      {
        name: 'p1',
        displayName: 'P1',
        path: '/p1',
        sessionMeta: { totalCount: 0, hasMore: false },
      },
    ];
    render(<Sidebar {...defaultProps} projects={projects as never} />);
    expect(screen.getByTestId('search-filter')).toBeInTheDocument();
  });

  it('does not show SearchFilter when projects is empty', () => {
    render(<Sidebar {...defaultProps} projects={[]} />);
    expect(screen.queryByTestId('search-filter')).not.toBeInTheDocument();
  });

  it('applies PWA padding when isPWA and isMobile are true', () => {
    const { container } = render(<Sidebar {...defaultProps} isPWA isMobile />);
    const sidebar = container.querySelector('[data-testid="sidebar"]') as HTMLElement;
    expect(sidebar.style.paddingTop).toBe('44px');
  });

  it('does not apply PWA padding when isPWA is false', () => {
    const { container } = render(<Sidebar {...defaultProps} isPWA={false} isMobile />);
    const sidebar = container.querySelector('[data-testid="sidebar"]') as HTMLElement;
    expect(sidebar.style.paddingTop).toBe('');
  });

  it('renders without crashing when all optional props are omitted', () => {
    expect(() => render(<Sidebar {...defaultProps} />)).not.toThrow();
  });
});
