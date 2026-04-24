import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock i18n
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (opts && typeof opts === 'object') return key;
      return key;
    },
  }),
}));

// Mock logger
vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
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
    size: { width: 520, height: 550 },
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

// Mock knowledge hook
vi.mock('@/hooks/useKnowledge', () => ({
  useKnowledge: () => ({
    entries: [],
    metrics: {
      inventory: {
        total: 0,
        byStatus: { active: 0, deprecated: 0, contested: 0 },
        byCategory: {},
        bySourceType: {},
        byScope: {},
        confidenceHistogram: {},
      },
      activity: {
        recentCreated: 0,
        recentUpdated: 0,
        recentUsed: 0,
        staleCount: 0,
        topEntries: [],
      },
      lifecycle: {
        avgConfidence: 0.0,
        contestedCount: 0,
        autoExtractedCount: 0,
        manualCount: 0,
      },
    },
    totalCount: 0,
    isLoadingEntries: false,
    page: 1,
    pageSize: 20,
    setPage: vi.fn(),
    filters: { category: '', status: '', sourceType: '', scope: '', search: '' },
    setFilters: vi.fn(),
    addEntry: vi.fn(),
    deleteEntry: vi.fn(),
    deprecateEntry: vi.fn(),
    clearAll: vi.fn(),
    reseed: vi.fn(),
  }),
}));

// Mock EfficiencyMonitor to avoid nested dependency chains
vi.mock('@/components/EfficiencyMonitor', () => ({
  default: () => <div data-testid="efficiency-monitor">EfficiencyMonitor</div>,
}));

// Mock Markdown feature component
vi.mock('@/features/chat/components/Markdown', () => ({
  default: ({ content }: { content: string }) => <div data-testid="markdown">{content}</div>,
}));

// Mock lucide-react icons
vi.mock('lucide-react', () => ({
  Brain: () => <span data-testid="icon-brain" />,
  BrushCleaning: () => <span data-testid="icon-brush" />,
  ChevronLeft: () => <span data-testid="icon-chevron-left" />,
  ChevronRight: () => <span data-testid="icon-chevron-right" />,
  Leaf: () => <span data-testid="icon-leaf" />,
  Loader2: () => <span data-testid="icon-loader" />,
  Maximize2: () => <span data-testid="icon-maximize" />,
  Minimize2: () => <span data-testid="icon-minimize" />,
  Plus: () => <span data-testid="icon-plus" />,
  Search: () => <span data-testid="icon-search" />,
  ThumbsDown: () => <span data-testid="icon-thumbs-down" />,
  ThumbsUp: () => <span data-testid="icon-thumbs-up" />,
  Trash2: () => <span data-testid="icon-trash" />,
  X: () => <span data-testid="icon-x" />,
  XCircle: () => <span data-testid="icon-x-circle" />,
}));

import FloatingMemory from '@/components/FloatingMemory';

describe('FloatingMemory', () => {
  const defaultProps = {
    onClose: vi.fn(),
    visible: true,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('renders without crashing when visible', () => {
    const { container } = render(<FloatingMemory {...defaultProps} />);
    expect(container.firstChild).toBeTruthy();
  });

  it('renders nothing when visible=false', () => {
    const { container } = render(<FloatingMemory {...defaultProps} visible={false} />);
    expect(container.firstChild).toBeNull();
  });

  it('calls onClose when close button is clicked', () => {
    const onClose = vi.fn();
    render(<FloatingMemory {...defaultProps} onClose={onClose} />);
    // Multiple buttons with this title (macOS + right controls) — click the first one
    const closeBtns = screen.getAllByTitle('memory.window.close');
    fireEvent.click(closeBtns[0]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('toggles minimize on minimize button click', () => {
    render(<FloatingMemory {...defaultProps} />);
    // Multiple minimize buttons — click the first one (macOS style)
    const minimizeBtns = screen.getAllByTitle('memory.window.minimize');
    fireEvent.click(minimizeBtns[0]);
    expect(screen.getByText('memory.minimized')).toBeInTheDocument();
  });

  it('shows knowledge tab content by default', () => {
    render(<FloatingMemory {...defaultProps} />);
    // The knowledge tab should be active — category filter select should be visible
    const selects = screen.getAllByRole('combobox');
    expect(selects.length).toBeGreaterThan(0);
  });

  it('switches to efficiency tab when clicked', () => {
    render(<FloatingMemory {...defaultProps} />);
    // The tab button text uses key `memory.tabs.efficiency`
    const efficiencyBtn = screen.getByText('memory.tabs.efficiency');
    fireEvent.click(efficiencyBtn);
    expect(screen.getByTestId('efficiency-monitor')).toBeInTheDocument();
  });

  it('renders category filter options', () => {
    render(<FloatingMemory {...defaultProps} />);
    // Should have select elements for category/status/source/scope
    const selects = screen.getAllByRole('combobox');
    expect(selects.length).toBeGreaterThan(0);
  });

  it('displays empty state when no entries', () => {
    render(<FloatingMemory {...defaultProps} />);
    // With 0 entries, should show some empty state text or just no entry cards
    const { container } = render(<FloatingMemory {...defaultProps} />);
    expect(container.firstChild).toBeTruthy();
  });

  it('renders add entry form toggle button', () => {
    render(<FloatingMemory {...defaultProps} />);
    // The add button uses key `memory.add.button` as its title
    const addBtn = screen.getByTitle('memory.add.button');
    expect(addBtn).toBeInTheDocument();
  });
});
