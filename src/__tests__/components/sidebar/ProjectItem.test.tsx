import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import ProjectItem from '@/components/sidebar/ProjectItem';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('@/components/sidebar/components/DesktopProjectHeader', () => ({
  default: ({
    project,
    onToggleProject,
  }: {
    project: { name: string };
    onToggleProject: (n: string) => void;
  }) => (
    <div data-testid="desktop-header" onClick={() => onToggleProject(project.name)}>
      Desktop: {project.name}
    </div>
  ),
}));

vi.mock('@/components/sidebar/components/MobileProjectHeader', () => ({
  default: ({ project }: { project: { name: string } }) => (
    <div data-testid="mobile-header">Mobile: {project.name}</div>
  ),
}));

vi.mock('@/components/sidebar/components/SessionsList', () => ({
  default: ({ project }: { project: { name: string } }) => (
    <div data-testid="sessions-list">Sessions for: {project.name}</div>
  ),
}));

vi.mock('@/components/sidebar/hooks/useProjectDisplay', () => ({
  useProjectDisplay: () => ({ isAIMaster: false, displayName: 'My Project' }),
  formatTimeAgo: () => '5 mins ago',
}));

vi.mock('@/components/sidebar/hooks/useSessionData', () => ({
  useSessionData: () => ({
    projectStatus: null,
    processSessionData: vi.fn().mockReturnValue({
      isCursorSession: false,
      isCodexSession: false,
      isOpencodeSession: false,
      sessionName: 'Session',
      sessionTime: new Date().toISOString(),
      sessionStatus: undefined,
      hasActiveStatus: false,
      messageCount: 0,
      diffInMinutes: 5,
      sessionDate: new Date(),
    }),
    projectActiveSessions: [],
    hasActiveSessions: false,
    getSessionCountDisplay: () => '0 sessions',
  }),
}));

const makeProject = (overrides: Record<string, unknown> = {}) => ({
  name: 'proj-1',
  displayName: 'My Project',
  path: '/path/proj-1',
  sessionMeta: { totalCount: 0, hasMore: false },
  ...overrides,
});

const defaultProps = {
  project: makeProject() as never,
  isExpanded: false,
  isSelected: false,
  isStarred: false,
  isSessionFiltered: false,
  isDeleting: false,
  editingProject: null,
  editingName: null,
  editingSession: null,
  editingSessionName: '',
  activeSessions: {},
  selectedSession: null,
  tasksEnabled: false,
  mcpServerStatus: {},
  currentTime: new Date(),
  getAllSessions: vi.fn().mockReturnValue([]),
  isPinned: vi.fn().mockReturnValue(false),
  onToggleProject: vi.fn(),
  onProjectSelect: vi.fn(),
  onSessionClick: vi.fn(),
  onEditingNameChange: vi.fn(),
  onSaveProjectName: vi.fn(),
  onCancelEditing: vi.fn(),
  onToggleStarProject: vi.fn(),
  onTogglePin: vi.fn(),
  onDeleteProject: vi.fn(),
  onStartEditing: vi.fn(),
  onContextMenu: vi.fn(),
  handleTouchClick: undefined as never,
  onNewSession: vi.fn(),
  loadingSessions: {},
  pinnedMap: {},
  showDeleteSessionConfirmation: vi.fn(),
  initialSessionsLoaded: {},
  loadMoreSessions: vi.fn(),
  onEditingSessionNameChange: vi.fn(),
  onUpdateSessionSummary: vi.fn(),
  onStartEditingSession: vi.fn(),
  onCancelEditingSession: vi.fn(),
  selectedProject: null,
  isMobile: false,
};

describe('ProjectItem', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the desktop and mobile project headers', () => {
    render(<ProjectItem {...defaultProps} />);
    expect(screen.getByTestId('desktop-header')).toBeInTheDocument();
    expect(screen.getByTestId('mobile-header')).toBeInTheDocument();
  });

  it('does not render sessions list when not expanded', () => {
    render(<ProjectItem {...defaultProps} isExpanded={false} />);
    expect(screen.queryByTestId('sessions-list')).not.toBeInTheDocument();
  });

  it('renders sessions list when expanded', () => {
    render(<ProjectItem {...defaultProps} isExpanded={true} />);
    expect(screen.getByTestId('sessions-list')).toBeInTheDocument();
  });

  it('has reduced opacity when isDeleting is true', () => {
    const { container } = render(<ProjectItem {...defaultProps} isDeleting={true} />);
    const projectEl = container.querySelector('[data-testid="project-item"]');
    expect(projectEl?.className).toContain('opacity-50');
  });

  it('has pointer-events-none when isDeleting', () => {
    const { container } = render(<ProjectItem {...defaultProps} isDeleting={true} />);
    const projectEl = container.querySelector('[data-testid="project-item"]');
    expect(projectEl?.className).toContain('pointer-events-none');
  });

  it('renders with correct project name', () => {
    render(<ProjectItem {...defaultProps} />);
    expect(screen.getByText('Desktop: proj-1')).toBeInTheDocument();
  });
});
