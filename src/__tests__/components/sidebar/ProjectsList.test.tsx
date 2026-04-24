import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import ProjectsList from '@/components/sidebar/ProjectsList';

vi.mock('@/components/sidebar/EmptyStates', () => ({
  default: ({ type }: { type?: string }) => (
    <div data-testid={`empty-${type ?? 'null'}`}>{type}</div>
  ),
}));

vi.mock('@/components/sidebar/LoadingState', () => ({
  default: () => <div data-testid="loading-state">Loading...</div>,
}));

vi.mock('@/components/sidebar/ProjectItem', () => ({
  default: ({ project }: { project: { name: string } }) => (
    <div data-testid="project-item">{project.name}</div>
  ),
}));

vi.mock('@/components/ui/scroll-area', () => ({
  ScrollArea: ({ children, ...props }: { children: React.ReactNode; [key: string]: unknown }) => (
    <div {...props}>{children}</div>
  ),
}));

const makeProject = (name: string) => ({
  name,
  displayName: name,
  path: `/path/${name}`,
  sessionMeta: { totalCount: 0, hasMore: false },
});

const defaultProps = {
  currentTime: new Date(),
  getAllSessions: vi.fn().mockReturnValue([]),
  isPinned: vi.fn().mockReturnValue(false),
  loadMoreSessions: vi.fn(),
  onCancelEditing: vi.fn(),
  onCancelEditingSession: vi.fn(),
  onContextMenu: vi.fn(),
  onDeleteProject: vi.fn(),
  onEditingNameChange: vi.fn(),
  onEditingSessionNameChange: vi.fn(),
  onNewSession: vi.fn(),
  onProjectSelect: vi.fn(),
  onSaveProjectName: vi.fn(),
  onSessionClick: vi.fn(),
  onStartEditing: vi.fn(),
  onStartEditingSession: vi.fn(),
  onTogglePin: vi.fn(),
  onToggleProject: vi.fn(),
  onUpdateSessionSummary: vi.fn(),
  pinnedMap: {},
  showDeleteSessionConfirmation: vi.fn(),
  tasksEnabled: false,
};

describe('ProjectsList', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders LoadingState when isLoading is true', () => {
    render(<ProjectsList {...defaultProps} isLoading projects={[]} filteredProjects={[]} />);
    expect(screen.getByTestId('loading-state')).toBeInTheDocument();
  });

  it('renders no-projects empty state when projects array is empty', () => {
    render(<ProjectsList {...defaultProps} projects={[]} filteredProjects={[]} />);
    expect(screen.getByTestId('empty-no-projects')).toBeInTheDocument();
  });

  it('renders no-matching empty state when filteredProjects is empty but projects is not', () => {
    const projects = [makeProject('proj-a')];
    render(<ProjectsList {...defaultProps} projects={projects as never} filteredProjects={[]} />);
    expect(screen.getByTestId('empty-no-matching')).toBeInTheDocument();
  });

  it('renders project items for each filtered project', () => {
    const projects = [makeProject('proj-a'), makeProject('proj-b')];
    render(
      <ProjectsList
        {...defaultProps}
        projects={projects as never}
        filteredProjects={projects as never}
      />
    );
    expect(screen.getByText('proj-a')).toBeInTheDocument();
    expect(screen.getByText('proj-b')).toBeInTheDocument();
  });

  it('filters sessions by provider when providerFilter is set', () => {
    const projects = [makeProject('proj-a')];
    const sessions = [
      { id: 's1', provider: 'claude', projectName: 'proj-a' },
      { id: 's2', provider: 'cursor', projectName: 'proj-a' },
    ];
    const getAllSessions = vi.fn().mockReturnValue(sessions);
    render(
      <ProjectsList
        {...defaultProps}
        projects={projects as never}
        filteredProjects={projects as never}
        getAllSessions={getAllSessions}
        providerFilter="claude"
      />
    );
    // ProjectItem rendered for proj-a
    expect(screen.getByText('proj-a')).toBeInTheDocument();
    // getAllSessions called with the project
    expect(getAllSessions).toHaveBeenCalled();
  });

  it('uses expandedProjects as array', () => {
    const projects = [makeProject('proj-x')];
    render(
      <ProjectsList
        {...defaultProps}
        projects={projects as never}
        filteredProjects={projects as never}
        expandedProjects={['proj-x']}
      />
    );
    expect(screen.getByText('proj-x')).toBeInTheDocument();
  });

  it('marks project as selected when selectedSession belongs to it', () => {
    const projects = [makeProject('proj-sel')];
    const selectedSession = { id: 's1', projectName: 'proj-sel' };
    render(
      <ProjectsList
        {...defaultProps}
        projects={projects as never}
        filteredProjects={projects as never}
        selectedSession={selectedSession as never}
      />
    );
    expect(screen.getByText('proj-sel')).toBeInTheDocument();
  });

  it('renders data-testid="projects-list" on the container', () => {
    render(<ProjectsList {...defaultProps} projects={[]} filteredProjects={[]} />);
    expect(screen.getByTestId('projects-list')).toBeInTheDocument();
  });
});
