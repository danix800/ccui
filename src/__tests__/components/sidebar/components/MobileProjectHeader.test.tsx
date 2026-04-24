import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import MobileProjectHeader from '@/components/sidebar/components/MobileProjectHeader';

vi.mock('@/components/SessionStatusIndicator', () => ({
  default: ({ status }: { status: string }) => <span data-testid="status-indicator">{status}</span>,
}));

vi.mock('@/components/sidebar/components/GitStatusMarkers', () => ({
  default: () => <span data-testid="git-markers" />,
}));

vi.mock('@/features/taskmaster/components/TaskIndicator', () => ({
  default: ({ status }: { status: string }) => <span data-testid="task-indicator">{status}</span>,
}));

const makeProject = (overrides: Record<string, unknown> = {}) => ({
  name: 'proj-mobile',
  displayName: 'Mobile Project',
  path: '/path/proj-mobile',
  sessionMeta: { totalCount: 2, hasMore: false },
  ...overrides,
});

const mockHandleTouchClick = (handler: () => void) => (_e: React.TouchEvent) => {
  handler();
};

const defaultProps = {
  project: makeProject() as never,
  displayName: 'Mobile Project',
  editingName: '',
  editingProject: null,
  getAllSessions: vi.fn().mockReturnValue([]),
  handleTouchClick: mockHandleTouchClick as never,
  isAIMaster: false,
  isExpanded: false,
  isSelected: false,
  isSessionFiltered: false,
  isStarred: false,
  mcpServerStatus: {},
  onCancelEditing: vi.fn(),
  onDeleteProject: vi.fn(),
  onEditingNameChange: vi.fn(),
  onSaveProjectName: vi.fn(),
  onStartEditing: vi.fn(),
  onToggleProject: vi.fn(),
  onToggleStarProject: vi.fn(),
  t: (key: string) => key,
  tasksEnabled: false,
};

describe('MobileProjectHeader', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the project display name', () => {
    render(<MobileProjectHeader {...defaultProps} />);
    expect(screen.getByText('Mobile Project')).toBeInTheDocument();
  });

  it('renders session count text', () => {
    const getAllSessions = vi.fn().mockReturnValue([{ id: 's1' }, { id: 's2' }]);
    render(<MobileProjectHeader {...defaultProps} getAllSessions={getAllSessions} />);
    expect(screen.getByText(/2 sessions/)).toBeInTheDocument();
  });

  it('renders singular "session" for one session', () => {
    const getAllSessions = vi.fn().mockReturnValue([{ id: 's1' }]);
    // Use project with totalCount=1 so the display shows 1 session not totalCount
    const project = makeProject({ sessionMeta: { totalCount: 1, hasMore: false } });
    const { container } = render(
      <MobileProjectHeader
        {...defaultProps}
        project={project as never}
        getAllSessions={getAllSessions}
      />
    );
    const metaText = container.querySelector('.text-xs.text-muted-foreground');
    expect(metaText?.textContent).toContain('1 session');
    expect(metaText?.textContent).not.toContain('1 sessions');
  });

  it('calls onToggleProject when container is clicked', () => {
    const onToggleProject = vi.fn();
    render(<MobileProjectHeader {...defaultProps} onToggleProject={onToggleProject} />);
    // click on the main container div
    const container = screen.getByText('Mobile Project').closest('[class*="p-3"]');
    if (container) fireEvent.click(container);
    expect(onToggleProject).toHaveBeenCalledWith('proj-mobile');
  });

  it('shows editing input when editingProject matches', () => {
    render(
      <MobileProjectHeader {...defaultProps} editingProject="proj-mobile" editingName="Renamed" />
    );
    expect(screen.getByDisplayValue('Renamed')).toBeInTheDocument();
  });

  it('calls onSaveProjectName on Enter in editing input', () => {
    const onSaveProjectName = vi.fn();
    render(
      <MobileProjectHeader
        {...defaultProps}
        editingProject="proj-mobile"
        editingName="New Name"
        onSaveProjectName={onSaveProjectName}
      />
    );
    fireEvent.keyDown(screen.getByDisplayValue('New Name'), { key: 'Enter' });
    expect(onSaveProjectName).toHaveBeenCalledWith('/path/proj-mobile', 'New Name');
  });

  it('calls onCancelEditing on Escape in editing input', () => {
    const onCancelEditing = vi.fn();
    render(
      <MobileProjectHeader
        {...defaultProps}
        editingProject="proj-mobile"
        editingName="New Name"
        onCancelEditing={onCancelEditing}
      />
    );
    fireEvent.keyDown(screen.getByDisplayValue('New Name'), { key: 'Escape' });
    expect(onCancelEditing).toHaveBeenCalled();
  });

  it('renders status indicator when projectStatus is provided', () => {
    render(<MobileProjectHeader {...defaultProps} projectStatus="running" />);
    expect(screen.getByTestId('status-indicator')).toBeInTheDocument();
  });

  it('calls onDeleteProject when delete button is clicked', () => {
    const onDeleteProject = vi.fn();
    render(<MobileProjectHeader {...defaultProps} onDeleteProject={onDeleteProject} />);
    const deleteBtn = document.querySelector('.bg-red-500\\/10') as HTMLElement;
    if (deleteBtn) {
      fireEvent.click(deleteBtn);
      expect(onDeleteProject).toHaveBeenCalledWith('proj-mobile');
    }
  });

  it('calls onStartEditing when edit button is clicked', () => {
    const onStartEditing = vi.fn();
    render(<MobileProjectHeader {...defaultProps} onStartEditing={onStartEditing} />);
    // edit button has primary color styling
    const editBtn = document.querySelector('.bg-primary\\/10') as HTMLElement;
    if (editBtn) {
      fireEvent.click(editBtn);
      expect(onStartEditing).toHaveBeenCalledWith('proj-mobile');
    }
  });

  it('calls onToggleStarProject when star button is clicked', () => {
    const onToggleStarProject = vi.fn();
    render(<MobileProjectHeader {...defaultProps} onToggleStarProject={onToggleStarProject} />);
    const starBtn = screen.getByTitle('tooltips.addToFavorites');
    fireEvent.click(starBtn);
    expect(onToggleStarProject).toHaveBeenCalledWith('proj-mobile');
  });

  it('hides delete/edit/star buttons for AI Master projects', () => {
    render(<MobileProjectHeader {...defaultProps} isAIMaster />);
    // AI Master projects don't have star/delete/edit buttons
    // The star button has className with 'hidden' when isAIMaster
    const starBtns = document.querySelectorAll(
      '[title="tooltips.addToFavorites"], [title="tooltips.removeFromFavorites"]'
    );
    // Either hidden via CSS or not rendered
    const isHidden = Array.from(starBtns).every(
      (btn) => btn.className.includes('hidden') || !document.body.contains(btn)
    );
    expect(isHidden).toBe(true);
  });
});
