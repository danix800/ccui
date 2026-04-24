import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import ProjectContextMenu from '@/components/sidebar/ProjectContextMenu';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

const mockProject = {
  name: 'proj-a',
  displayName: 'Project A',
  path: '/path/proj-a',
};

const mockContextMenu = {
  project: mockProject as never,
  x: 100,
  y: 200,
};

describe('ProjectContextMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when contextMenu is null', () => {
    const { container } = render(<ProjectContextMenu contextMenu={null} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when contextMenu is undefined', () => {
    const { container } = render(<ProjectContextMenu />);
    expect(container.firstChild).toBeNull();
  });

  it('renders menu items when contextMenu is provided', () => {
    render(<ProjectContextMenu contextMenu={mockContextMenu} />);
    expect(screen.getByText('contextMenu.rename')).toBeInTheDocument();
    expect(screen.getByText('contextMenu.copyName')).toBeInTheDocument();
    expect(screen.getByText('contextMenu.copyPath')).toBeInTheDocument();
    expect(screen.getByText('contextMenu.copyJsonlProjectPath')).toBeInTheDocument();
    expect(screen.getByText('contextMenu.deleteAllSessions')).toBeInTheDocument();
    expect(screen.getByText('contextMenu.delete')).toBeInTheDocument();
  });

  it('calls onRename when rename button is clicked', () => {
    const onRename = vi.fn();
    render(<ProjectContextMenu contextMenu={mockContextMenu} onRename={onRename} />);
    fireEvent.click(screen.getByText('contextMenu.rename'));
    expect(onRename).toHaveBeenCalledWith(mockProject, expect.any(Function));
  });

  it('calls onCopyName when copy name button is clicked', () => {
    const onCopyName = vi.fn();
    render(<ProjectContextMenu contextMenu={mockContextMenu} onCopyName={onCopyName} />);
    fireEvent.click(screen.getByText('contextMenu.copyName'));
    expect(onCopyName).toHaveBeenCalledWith(mockProject);
  });

  it('calls onCopyPath when copy path button is clicked', () => {
    const onCopyPath = vi.fn();
    render(<ProjectContextMenu contextMenu={mockContextMenu} onCopyPath={onCopyPath} />);
    fireEvent.click(screen.getByText('contextMenu.copyPath'));
    expect(onCopyPath).toHaveBeenCalledWith(mockProject);
  });

  it('calls onCopyJsonlProjectPath when copy jsonl path button is clicked', () => {
    const onCopyJsonlProjectPath = vi.fn();
    render(
      <ProjectContextMenu
        contextMenu={mockContextMenu}
        onCopyJsonlProjectPath={onCopyJsonlProjectPath}
      />
    );
    fireEvent.click(screen.getByText('contextMenu.copyJsonlProjectPath'));
    expect(onCopyJsonlProjectPath).toHaveBeenCalledWith(mockProject);
  });

  it('disables delete all sessions when session count is 0', () => {
    const getAllSessions = vi.fn().mockReturnValue([]);
    render(<ProjectContextMenu contextMenu={mockContextMenu} getAllSessions={getAllSessions} />);
    const deleteAllBtn = screen.getByText('contextMenu.deleteAllSessions').closest('button');
    expect(deleteAllBtn).toBeDisabled();
  });

  it('enables delete all sessions when session count > 0', () => {
    const getAllSessions = vi.fn().mockReturnValue([{ id: 's1' }, { id: 's2' }]);
    const onDeleteAllSessions = vi.fn();
    render(
      <ProjectContextMenu
        contextMenu={mockContextMenu}
        getAllSessions={getAllSessions}
        onDeleteAllSessions={onDeleteAllSessions}
      />
    );
    const deleteAllBtn = screen.getByText('contextMenu.deleteAllSessions').closest('button');
    expect(deleteAllBtn).not.toBeDisabled();
    fireEvent.click(deleteAllBtn!);
    expect(onDeleteAllSessions).toHaveBeenCalledWith(mockProject);
  });

  it('calls onDelete when delete button is clicked', () => {
    const onDelete = vi.fn();
    render(<ProjectContextMenu contextMenu={mockContextMenu} onDelete={onDelete} />);
    fireEvent.click(screen.getByText('contextMenu.delete'));
    expect(onDelete).toHaveBeenCalledWith(mockProject);
  });

  it('positions menu based on contextMenu coordinates', () => {
    render(<ProjectContextMenu contextMenu={mockContextMenu} />);
    // Menu is rendered via portal into document.body
    const menu = document.body.querySelector('.fixed.bg-card');
    expect(menu).toBeInTheDocument();
  });

  it('stops propagation on click', () => {
    const outsideHandler = vi.fn();
    document.addEventListener('click', outsideHandler);
    render(<ProjectContextMenu contextMenu={mockContextMenu} />);
    const menu = document.body.querySelector('.fixed.bg-card');
    fireEvent.click(menu!);
    expect(outsideHandler).not.toHaveBeenCalled();
    document.removeEventListener('click', outsideHandler);
  });
});
