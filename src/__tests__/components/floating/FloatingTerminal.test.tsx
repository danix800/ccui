import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock drag/resize hooks
vi.mock('@/hooks/useDraggable', () => ({
  useDraggable: () => ({
    isDragging: false,
    position: { x: 100, y: 100 },
    setPosition: vi.fn(),
    handlePointerDown: vi.fn(),
    adjustPositionForViewport: vi.fn(),
    ensureWithinViewport: vi.fn((pos) => pos),
  }),
  useResizable: () => ({
    isResizing: false,
    size: { width: 700, height: 400 },
    setSize: vi.fn(),
    resizeDirection: '',
    handleResizePointerDown: vi.fn(),
    handleResizeMove: vi.fn(),
  }),
}));

// Mock windowZIndex
vi.mock('@/utils/windowZIndex', () => ({
  bringToFront: () => 100,
}));

// Mock StandaloneShell - it requires a real terminal backend
vi.mock('@/components/StandaloneShell', () => ({
  default: ({ _project, isPlainShell }: { _project?: unknown; isPlainShell?: boolean }) => (
    <div data-testid="standalone-shell" data-plain={String(isPlainShell)}>
      StandaloneShell
    </div>
  ),
}));

// Mock lucide-react icons
vi.mock('lucide-react', () => ({
  X: () => <span data-testid="icon-x" />,
  Minimize2: () => <span data-testid="icon-minimize" />,
  Maximize2: () => <span data-testid="icon-maximize" />,
  Terminal: () => <span data-testid="icon-terminal" />,
}));

import FloatingTerminal from '@/components/FloatingTerminal';

import type { ProjectViewModel } from '@shared/models';

const mockProject = {
  id: 'proj-1',
  name: 'test-project',
  displayName: 'Test Project',
  path: '/projects/test',
  type: 'local',
  created_at: '2024-01-01T00:00:00Z',
  sessions: [],
} as unknown as ProjectViewModel;

describe('FloatingTerminal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('renders nothing when visible=false', () => {
    const { container } = render(
      <FloatingTerminal visible={false} project={mockProject} onClose={vi.fn()} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders the terminal when visible=true', () => {
    const { container } = render(
      <FloatingTerminal visible={true} project={mockProject} onClose={vi.fn()} />
    );
    expect(container.firstChild).toBeTruthy();
  });

  it('displays default title "Claude CLI" for session terminal', () => {
    render(<FloatingTerminal visible={true} project={mockProject} onClose={vi.fn()} />);
    expect(screen.getByText('Claude CLI')).toBeInTheDocument();
  });

  it('displays "Terminal" for plain shell mode', () => {
    render(
      <FloatingTerminal
        visible={true}
        project={mockProject}
        onClose={vi.fn()}
        isPlainShell={true}
      />
    );
    expect(screen.getByText('Terminal')).toBeInTheDocument();
  });

  it('displays custom title when provided', () => {
    render(
      <FloatingTerminal
        visible={true}
        project={mockProject}
        onClose={vi.fn()}
        title="My Custom Shell"
      />
    );
    expect(screen.getByText('My Custom Shell')).toBeInTheDocument();
  });

  it('calls onClose when close button is clicked', () => {
    const onClose = vi.fn();
    render(<FloatingTerminal visible={true} project={mockProject} onClose={onClose} />);
    const closeBtn = screen.getAllByTitle('Close')[0];
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('toggles minimize on minimize button click', () => {
    render(<FloatingTerminal visible={true} project={mockProject} onClose={vi.fn()} />);
    const minimizeBtn = screen.getAllByTitle('Minimize')[0];
    fireEvent.click(minimizeBtn);
    expect(screen.getByText(/Terminal minimized/)).toBeInTheDocument();
  });

  it('renders StandaloneShell when not minimized', () => {
    render(<FloatingTerminal visible={true} project={mockProject} onClose={vi.fn()} />);
    expect(screen.getByTestId('standalone-shell')).toBeInTheDocument();
  });

  it('hides StandaloneShell when minimized', () => {
    render(<FloatingTerminal visible={true} project={mockProject} onClose={vi.fn()} />);
    const minimizeBtn = screen.getAllByTitle('Minimize')[0];
    fireEvent.click(minimizeBtn);
    expect(screen.queryByTestId('standalone-shell')).not.toBeInTheDocument();
  });

  it('displays project name in title bar', () => {
    render(<FloatingTerminal visible={true} project={mockProject} onClose={vi.fn()} />);
    // The terminal shows `- {project.name || project.displayName}`
    expect(screen.getByText(/test-project/)).toBeInTheDocument();
  });

  it('renders without project', () => {
    const { container } = render(<FloatingTerminal visible={true} onClose={vi.fn()} />);
    expect(container.firstChild).toBeTruthy();
  });
});
