import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock i18n
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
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
    size: { width: 700, height: 450 },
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

// Mock hooks
vi.mock('@/hooks/useFeatureLists', () => ({
  useFeatureLists: () => ({
    featureLists: [],
    total: 0,
    loading: false,
    error: null,
    refresh: vi.fn(),
  }),
}));

vi.mock('@/hooks/useHarnessData', () => ({
  useHarnessData: () => ({
    featureList: null,
    featureStats: null,
    cycleSummary: null,
    reports: [],
    events: [],
    sessions: [],
    isLoading: false,
    error: null,
    hasData: false,
    refresh: vi.fn(),
  }),
}));

// Mock Badge component
vi.mock('@/components/ui/badge', () => ({
  Badge: ({ children, variant }: { children: React.ReactNode; variant?: string }) => (
    <span data-testid="badge" data-variant={variant}>
      {children}
    </span>
  ),
}));

// Mock lucide-react icons
vi.mock('lucide-react', () => ({
  CheckCircle: () => <span data-testid="icon-check-circle" />,
  ClipboardList: () => <span data-testid="icon-clipboard-list" />,
  Clock: () => <span data-testid="icon-clock" />,
  ExternalLink: () => <span data-testid="icon-external-link" />,
  Link2: () => <span data-testid="icon-link2" />,
  Loader2: () => <span data-testid="icon-loader" />,
  Maximize2: () => <span data-testid="icon-maximize" />,
  Minimize2: () => <span data-testid="icon-minimize" />,
  Minus: () => <span data-testid="icon-minus" />,
  Users: () => <span data-testid="icon-users" />,
  X: () => <span data-testid="icon-x" />,
  XCircle: () => <span data-testid="icon-x-circle" />,
}));

import FloatingHarness, {
  ProgressBar,
  FeatureItemRow,
  FeaturesTab,
  PGECycleSummaryCard,
} from '@/components/FloatingHarness';

import type { FeatureItem, FeatureStats, CycleSummary } from '@shared/types/harness';

// ── ProgressBar ──────────────────────────────────────────────────────────────

describe('ProgressBar', () => {
  const baseStats: FeatureStats = {
    total: 10,
    completed: 6,
    inProgress: 2,
    pending: 1,
    blocked: 1,
    skipped: 0,
  };

  it('renders without crashing', () => {
    const { container } = render(<ProgressBar stats={baseStats} />);
    expect(container.firstChild).toBeTruthy();
  });

  it('renders completed segment with correct width', () => {
    const { container } = render(<ProgressBar stats={baseStats} />);
    const segments = container.querySelectorAll('.bg-green-500');
    expect(segments.length).toBe(1);
    expect((segments[0] as HTMLElement).style.width).toBe('60.0%');
  });

  it('renders inProgress segment', () => {
    const { container } = render(<ProgressBar stats={baseStats} />);
    const segments = container.querySelectorAll('.bg-blue-500');
    expect(segments.length).toBe(1);
  });

  it('renders blocked segment', () => {
    const { container } = render(<ProgressBar stats={baseStats} />);
    const segments = container.querySelectorAll('.bg-red-500');
    expect(segments.length).toBe(1);
  });

  it('does not render completed segment when count is 0', () => {
    const stats = { ...baseStats, completed: 0 };
    const { container } = render(<ProgressBar stats={stats} />);
    expect(container.querySelectorAll('.bg-green-500').length).toBe(0);
  });

  it('handles total=0 without division by zero', () => {
    const stats: FeatureStats = {
      total: 0,
      completed: 0,
      inProgress: 0,
      pending: 0,
      blocked: 0,
      skipped: 0,
    };
    const { container } = render(<ProgressBar stats={stats} />);
    expect(container.firstChild).toBeTruthy();
  });
});

// ── FeatureItemRow ────────────────────────────────────────────────────────────

describe('FeatureItemRow', () => {
  const t = (key: string, fallback: string) => fallback;

  const baseItem: FeatureItem = {
    id: 'fl-abc-1',
    name: 'Test Feature',
    status: 'pending',
    seq: 1,
    description: null,
    acceptanceCriteria: null,
    notes: null,
    brief: null,
    scopeFiles: null,
    assignedSessionId: null,
    lockedBy: null,
    lockedAt: null,
    budgetClass: null,
    createdAt: '2024-01-01T00:00:00Z',
    completedAt: null,
    featureListId: 'fl-abc',
  };

  it('renders the feature name', () => {
    render(<FeatureItemRow item={baseItem} t={t} />);
    expect(screen.getByText('Test Feature')).toBeInTheDocument();
  });

  it('renders a badge with the correct status', () => {
    render(<FeatureItemRow item={baseItem} t={t} />);
    const badge = screen.getByTestId('badge');
    expect(badge).toBeInTheDocument();
  });

  it('renders notes when present', () => {
    const item = { ...baseItem, notes: 'Some note about this feature' };
    render(<FeatureItemRow item={item} t={t} />);
    expect(screen.getByText('Some note about this feature')).toBeInTheDocument();
  });

  it('does not render notes paragraph when notes is null', () => {
    render(<FeatureItemRow item={baseItem} t={t} />);
    expect(screen.queryByText('Some note')).not.toBeInTheDocument();
  });

  it('renders time ago for completed items with completedAt', () => {
    const item: FeatureItem = {
      ...baseItem,
      status: 'completed',
      completedAt: '2024-01-01T00:00:00Z',
    };
    const { container } = render(<FeatureItemRow item={item} t={t} />);
    // Should have some time display element
    expect(container.querySelector('.text-\\[10px\\]')).toBeTruthy();
  });

  it('expands a brief-only item and renders its multi-line brief text', () => {
    const item: FeatureItem = {
      ...baseItem,
      brief: 'Brief line 1\nBrief line 2',
    };
    const { container } = render(<FeatureItemRow item={item} t={t} />);

    // hasDetails should be true → expand caret rendered (parent row has cursor-pointer)
    const expandable = container.querySelector('.cursor-pointer');
    expect(expandable).toBeTruthy();

    // Brief content not visible until expanded
    expect(screen.queryByText('Brief')).not.toBeInTheDocument();

    fireEvent.click(expandable!);

    // After expansion, "Brief" heading + paragraph with the raw multi-line text exists
    expect(screen.getByText('Brief')).toBeInTheDocument();
    const paragraphs = Array.from(container.querySelectorAll('p.whitespace-pre-wrap'));
    const briefPara = paragraphs.find((p) => p.textContent === 'Brief line 1\nBrief line 2');
    expect(briefPara).toBeDefined();
  });
});

// ── FeaturesTab ───────────────────────────────────────────────────────────────

describe('FeaturesTab', () => {
  const t = (key: string, fallback: string) => fallback;

  const stats: FeatureStats = {
    total: 4,
    completed: 2,
    inProgress: 1,
    pending: 1,
    blocked: 0,
    skipped: 0,
  };

  const items: FeatureItem[] = [
    {
      id: 'fl-1',
      name: 'Feature 1',
      status: 'completed',
      seq: 1,
      description: null,
      acceptanceCriteria: null,
      notes: null,
      brief: null,
      scopeFiles: null,
      assignedSessionId: null,
      lockedBy: null,
      lockedAt: null,
      budgetClass: null,
      createdAt: '2024-01-01T00:00:00Z',
      completedAt: '2024-01-02T00:00:00Z',
      featureListId: 'fl-abc',
    },
    {
      id: 'fl-2',
      name: 'Feature 2',
      status: 'in_progress',
      seq: 2,
      description: null,
      acceptanceCriteria: null,
      notes: 'in flight',
      brief: null,
      scopeFiles: null,
      assignedSessionId: null,
      lockedBy: null,
      lockedAt: null,
      budgetClass: null,
      createdAt: '2024-01-01T00:00:00Z',
      completedAt: null,
      featureListId: 'fl-abc',
    },
  ];

  it('renders null when stats is null', () => {
    const { container } = render(
      <FeaturesTab items={items} stats={null} featureList={null} t={t} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders the progress bar when stats is provided', () => {
    const { container } = render(
      <FeaturesTab items={items} stats={stats} featureList={null} t={t} />
    );
    // ProgressBar should exist inside
    expect(container.firstChild).toBeTruthy();
  });

  it('displays completed/total count', () => {
    render(<FeaturesTab items={items} stats={stats} featureList={null} t={t} />);
    expect(screen.getByText(/2\/4/)).toBeInTheDocument();
  });

  it('renders all feature items', () => {
    render(<FeaturesTab items={items} stats={stats} featureList={null} t={t} />);
    expect(screen.getByText('Feature 1')).toBeInTheDocument();
    expect(screen.getByText('Feature 2')).toBeInTheDocument();
  });

  it('shows inProgress count when > 0', () => {
    render(<FeaturesTab items={items} stats={stats} featureList={null} t={t} />);
    expect(screen.getByText(/1 in progress/)).toBeInTheDocument();
  });
});

// ── PGECycleSummaryCard ───────────────────────────────────────────────────────

describe('PGECycleSummaryCard', () => {
  const baseSummary: CycleSummary = {
    featureListId: 'fl-abc',
    cycleStartedAt: '2024-01-01T00:00:00Z',
    cycleEndedAt: '2024-01-01T00:01:30Z',
    cycleDurationMs: 90000,
    iterationCount: 3,
    timeoutCount: 0,
    rejectionCount: 0,
    trueIterationCount: 3,
    outcome: 'approve',
    featureStats: { total: 5, completed: 4, inProgress: 0, pending: 1, blocked: 0, skipped: 0 },
    evaluatorIssues: { high: 0, medium: 1, low: 2 },
  };

  it('renders without crashing', () => {
    render(<PGECycleSummaryCard summary={baseSummary} />);
    expect(screen.getByText('PGE Cycle Summary')).toBeInTheDocument();
  });

  it('displays iteration count', () => {
    render(<PGECycleSummaryCard summary={baseSummary} />);
    expect(screen.getByText(/Iterations:/).closest('div')).toHaveTextContent('3');
  });

  it('displays feature completion stats', () => {
    render(<PGECycleSummaryCard summary={baseSummary} />);
    expect(screen.getByText(/4\/5 completed/)).toBeInTheDocument();
  });

  it('displays issue counts', () => {
    render(<PGECycleSummaryCard summary={baseSummary} />);
    expect(screen.getByText(/0 high/)).toBeInTheDocument();
    expect(screen.getByText(/1 med/)).toBeInTheDocument();
    expect(screen.getByText(/2 low/)).toBeInTheDocument();
  });

  it('shows duration when cycleDurationMs is provided', () => {
    render(<PGECycleSummaryCard summary={baseSummary} />);
    // 90000ms = 1m 30s
    expect(screen.getByText(/1m 30s/)).toBeInTheDocument();
  });

  it('shows dash when cycleDurationMs is null', () => {
    const summary = { ...baseSummary, cycleDurationMs: null };
    render(<PGECycleSummaryCard summary={summary} />);
    expect(screen.getByText(/Duration:/).closest('div')).toBeTruthy();
  });

  it('handles require_fix outcome', () => {
    const summary = { ...baseSummary, outcome: 'require_fix' };
    render(<PGECycleSummaryCard summary={summary} />);
    expect(screen.getByText(/require_fix/)).toBeInTheDocument();
  });
});

// ── FloatingHarness (main) ────────────────────────────────────────────────────

describe('FloatingHarness', () => {
  const defaultProps = {
    onClose: vi.fn(),
    visible: true,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('renders the title bar when visible', () => {
    render(<FloatingHarness {...defaultProps} />);
    expect(screen.getByText('PGE Workbench')).toBeInTheDocument();
  });

  it('renders nothing when visible=false', () => {
    const { container } = render(<FloatingHarness {...defaultProps} visible={false} />);
    expect(container.firstChild).toBeNull();
  });

  it('calls onClose when close button is clicked', () => {
    const onClose = vi.fn();
    render(<FloatingHarness {...defaultProps} onClose={onClose} />);
    // There are two Close buttons (macOS style + right controls); click the first one
    const closeBtns = screen.getAllByTitle('Close');
    fireEvent.click(closeBtns[0]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('toggles minimize on minimize button click', () => {
    render(<FloatingHarness {...defaultProps} />);
    // Initially not minimized
    const minimizeBtn = screen.getAllByTitle('Minimize')[0];
    fireEvent.click(minimizeBtn);
    // Should show minimized placeholder
    expect(screen.getByText(/minimized/i)).toBeInTheDocument();
  });

  it('renders the link session toggle button', () => {
    render(<FloatingHarness {...defaultProps} />);
    expect(screen.getByTitle('Link to current session')).toBeInTheDocument();
  });

  it('toggles linked state when link button is clicked', () => {
    render(<FloatingHarness {...defaultProps} />);
    const linkBtn = screen.getByTitle('Link to current session');
    fireEvent.click(linkBtn);
    // Button title changes when linked
    expect(screen.getByTitle('Unlink from current session')).toBeInTheDocument();
  });

  it('renders the empty detail panel by default', () => {
    render(<FloatingHarness {...defaultProps} />);
    expect(screen.getByText(/Select a Feature List/i)).toBeInTheDocument();
  });
});
