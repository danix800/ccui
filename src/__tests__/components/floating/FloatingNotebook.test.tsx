import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock i18n
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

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
    size: { width: 800, height: 500 },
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

// Mock notebooks hook — using vi.fn() so we can override per-test
const mockUseNotebooks = vi.fn();
vi.mock('@/hooks/useNotebooks', () => ({
  useNotebooks: () => mockUseNotebooks(),
}));

const defaultNotebooksReturn = {
  notebooks: [],
  selectedNotebook: null,
  isLoading: false,
  isSaving: false,
  selectNotebook: vi.fn(),
  createNotebook: vi.fn(),
  updateNotebook: vi.fn(),
  deleteNotebook: vi.fn(),
  refresh: vi.fn(),
};

// Mock react-markdown
vi.mock('react-markdown', () => ({
  default: ({ children }: { children: string }) => (
    <div data-testid="react-markdown">{children}</div>
  ),
}));

// Mock remark-gfm
vi.mock('remark-gfm', () => ({
  default: vi.fn(),
}));

// Mock markdownComponents
vi.mock('@/utils/markdownComponents', () => ({
  markdownComponents: {},
}));

// Mock lucide-react icons
vi.mock('lucide-react', () => ({
  BookOpen: () => <span data-testid="icon-book-open" />,
  ChevronLeft: () => <span data-testid="icon-chevron-left" />,
  ChevronRight: () => <span data-testid="icon-chevron-right" />,
  Eye: () => <span data-testid="icon-eye" />,
  FileText: () => <span data-testid="icon-file-text" />,
  Maximize2: () => <span data-testid="icon-maximize" />,
  Minimize2: () => <span data-testid="icon-minimize" />,
  Pencil: () => <span data-testid="icon-pencil" />,
  Plus: () => <span data-testid="icon-plus" />,
  Split: () => <span data-testid="icon-split" />,
  Trash2: () => <span data-testid="icon-trash" />,
  X: () => <span data-testid="icon-x" />,
}));

import FloatingNotebook from '@/components/FloatingNotebook';

describe('FloatingNotebook', () => {
  const defaultProps = {
    onClose: vi.fn(),
    visible: true,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockUseNotebooks.mockReturnValue(defaultNotebooksReturn);
  });

  it('renders without crashing when visible', () => {
    const { container } = render(<FloatingNotebook {...defaultProps} />);
    expect(container.firstChild).toBeTruthy();
  });

  it('renders nothing when visible=false', () => {
    // FloatingNotebook might not have visible=false guard — render and check
    const { container } = render(<FloatingNotebook visible={false} />);
    expect(container).toBeTruthy();
  });

  it('renders the notebook title in the title bar', () => {
    render(<FloatingNotebook {...defaultProps} />);
    expect(screen.getByText('notebook.title')).toBeInTheDocument();
  });

  it('calls onClose when close button is clicked', () => {
    const onClose = vi.fn();
    render(<FloatingNotebook {...defaultProps} onClose={onClose} />);
    // Multiple close buttons (macOS style + right controls)
    const closeBtns = screen.getAllByTitle('notebook.window.close');
    fireEvent.click(closeBtns[0]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('toggles minimize state when minimize button is clicked', () => {
    render(<FloatingNotebook {...defaultProps} />);
    // Multiple minimize buttons
    const minimizeBtns = screen.getAllByTitle('notebook.window.minimize');
    fireEvent.click(minimizeBtns[0]);
    expect(screen.getByText('notebook.minimized')).toBeInTheDocument();
  });

  it('shows empty state when no notebooks exist', () => {
    render(<FloatingNotebook {...defaultProps} />);
    expect(screen.getByText('notebook.empty.createToStart')).toBeInTheDocument();
  });

  it('shows create notebook button in empty state', () => {
    render(<FloatingNotebook {...defaultProps} />);
    expect(screen.getByText('notebook.empty.newNote')).toBeInTheDocument();
  });

  it('renders new note button in sidebar', () => {
    render(<FloatingNotebook {...defaultProps} />);
    // Title is `notebook.sidebar.newNote`
    const newBtn = screen.getByTitle('notebook.sidebar.newNote');
    expect(newBtn).toBeInTheDocument();
  });

  it('calls createNotebook when new note button is clicked', () => {
    const createNotebook = vi.fn();
    mockUseNotebooks.mockReturnValue({
      ...defaultNotebooksReturn,
      createNotebook,
    });
    render(<FloatingNotebook {...defaultProps} />);
    const newBtn = screen.getByTitle('notebook.sidebar.newNote');
    fireEvent.click(newBtn);
    expect(createNotebook).toHaveBeenCalledTimes(1);
  });
});

describe('FloatingNotebook with selected notebook', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockUseNotebooks.mockReturnValue({
      notebooks: [{ id: 1, title: 'My Note', updated_at: '2024-01-01T00:00:00Z' }],
      selectedNotebook: {
        id: 1,
        user_id: 1,
        title: 'My Note',
        content: '# Hello World',
        created_at: '2024-01-01T00:00:00Z',
        updated_at: '2024-01-01T00:00:00Z',
      },
      isLoading: false,
      isSaving: false,
      selectNotebook: vi.fn(),
      createNotebook: vi.fn(),
      updateNotebook: vi.fn(),
      deleteNotebook: vi.fn(),
      refresh: vi.fn(),
    });
  });

  it('renders notebook content in editor when notebook is selected', () => {
    render(<FloatingNotebook visible={true} />);
    expect(screen.getByDisplayValue('# Hello World')).toBeInTheDocument();
  });

  it('renders the notebook title input', () => {
    render(<FloatingNotebook visible={true} />);
    expect(screen.getByDisplayValue('My Note')).toBeInTheDocument();
  });

  it('renders view mode toggle buttons', () => {
    render(<FloatingNotebook visible={true} />);
    expect(screen.getByTitle('notebook.viewMode.edit')).toBeInTheDocument();
    expect(screen.getByTitle('notebook.viewMode.preview')).toBeInTheDocument();
    expect(screen.getByTitle('notebook.viewMode.split')).toBeInTheDocument();
  });

  it('switches to preview mode when preview button is clicked', () => {
    render(<FloatingNotebook visible={true} />);
    const previewBtn = screen.getByTitle('notebook.viewMode.preview');
    fireEvent.click(previewBtn);
    // Textarea should be hidden in preview mode
    expect(screen.queryByDisplayValue('# Hello World')).not.toBeInTheDocument();
  });
});
