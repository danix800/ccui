import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import GCTab from '@/components/debug/GCTab';
import { ThemeContext } from '@/contexts/useTheme';

import type { GCResult, HeapSnapshotResult } from '@/hooks/useMemoryDebug';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('@/hooks/useMemoryDebug', async (importOriginal) => {
  const actual = await importOriginal<{ formatBytes: (bytes: number) => string }>();
  return {
    ...actual,
    formatBytes: (bytes: number) => `${bytes}B`,
  };
});

const lightTheme = { isDarkMode: false, toggleDarkMode: vi.fn() };
const darkTheme = { isDarkMode: true, toggleDarkMode: vi.fn() };

const mockGCResult = {
  before: { rss: 100_000_000, heapUsed: 50_000_000, heapTotal: 80_000_000 },
  after: { rss: 90_000_000, heapUsed: 40_000_000, heapTotal: 70_000_000 },
  freed: { rss: 10_000_000, heapUsed: 10_000_000, heapTotal: 10_000_000 },
};

const mockSnapshotResult = {
  filename: 'heap.heapsnapshot',
  path: '/tmp/heap.heapsnapshot',
  size: 5_000_000,
};

const defaultProps = {
  gcResult: null as GCResult | null,
  snapshotResult: null as HeapSnapshotResult | null,
  gcLoading: false,
  snapshotLoading: false,
  error: null as string | null,
  onTriggerGC: vi.fn(),
  onTakeSnapshot: vi.fn(),
};

function renderWithTheme(props = defaultProps, isDark = false) {
  return render(
    <ThemeContext.Provider value={isDark ? darkTheme : lightTheme}>
      <GCTab {...props} />
    </ThemeContext.Provider>
  );
}

describe('GCTab', () => {
  it('renders GC section header', () => {
    renderWithTheme();
    expect(screen.getByText('debug.gc.garbageCollection')).toBeInTheDocument();
  });

  it('renders heap snapshot section header', () => {
    renderWithTheme();
    expect(screen.getByText('debug.gc.heapSnapshot')).toBeInTheDocument();
  });

  it('renders Trigger GC button', () => {
    renderWithTheme();
    expect(screen.getByText('debug.gc.triggerGC')).toBeInTheDocument();
  });

  it('renders Take Snapshot button', () => {
    renderWithTheme();
    expect(screen.getByText('debug.gc.takeSnapshot')).toBeInTheDocument();
  });

  it('calls onTriggerGC when GC button is clicked', () => {
    const onTriggerGC = vi.fn();
    renderWithTheme({ ...defaultProps, onTriggerGC });
    fireEvent.click(screen.getByText('debug.gc.triggerGC'));
    expect(onTriggerGC).toHaveBeenCalledTimes(1);
  });

  it('calls onTakeSnapshot when snapshot button is clicked', () => {
    const onTakeSnapshot = vi.fn();
    renderWithTheme({ ...defaultProps, onTakeSnapshot });
    fireEvent.click(screen.getByText('debug.gc.takeSnapshot'));
    expect(onTakeSnapshot).toHaveBeenCalledTimes(1);
  });

  it('disables GC button when gcLoading is true', () => {
    renderWithTheme({ ...defaultProps, gcLoading: true });
    const button = screen.getByText('debug.gc.triggerGC').closest('button');
    expect(button).toBeDisabled();
  });

  it('disables snapshot button when snapshotLoading is true', () => {
    renderWithTheme({ ...defaultProps, snapshotLoading: true });
    const button = screen.getByText('debug.gc.takeSnapshot').closest('button');
    expect(button).toBeDisabled();
  });

  it('does not show GC results table when gcResult is null', () => {
    renderWithTheme();
    expect(screen.queryByText('debug.gc.before')).not.toBeInTheDocument();
  });

  it('shows GC results table when gcResult is provided', () => {
    renderWithTheme({ ...defaultProps, gcResult: mockGCResult });
    expect(screen.getByText('debug.gc.before')).toBeInTheDocument();
    expect(screen.getByText('debug.gc.after')).toBeInTheDocument();
    expect(screen.getByText('debug.gc.freed')).toBeInTheDocument();
  });

  it('shows RSS row in GC results', () => {
    renderWithTheme({ ...defaultProps, gcResult: mockGCResult });
    expect(screen.getByText('RSS')).toBeInTheDocument();
  });

  it('shows heap used row in GC results', () => {
    renderWithTheme({ ...defaultProps, gcResult: mockGCResult });
    expect(screen.getByText('debug.gc.heapUsed')).toBeInTheDocument();
  });

  it('shows heap total row in GC results', () => {
    renderWithTheme({ ...defaultProps, gcResult: mockGCResult });
    expect(screen.getByText('debug.gc.heapTotal')).toBeInTheDocument();
  });

  it('does not show snapshot result when snapshotResult is null', () => {
    renderWithTheme();
    expect(screen.queryByText('debug.gc.file')).not.toBeInTheDocument();
  });

  it('shows snapshot result when snapshotResult is provided', () => {
    renderWithTheme({ ...defaultProps, snapshotResult: mockSnapshotResult });
    expect(screen.getByText('debug.gc.file')).toBeInTheDocument();
    expect(screen.getByText('heap.heapsnapshot')).toBeInTheDocument();
  });

  it('shows snapshot file path', () => {
    renderWithTheme({ ...defaultProps, snapshotResult: mockSnapshotResult });
    expect(screen.getByText('/tmp/heap.heapsnapshot')).toBeInTheDocument();
  });

  it('does not show error when error is null', () => {
    renderWithTheme();
    expect(screen.queryByText(/error/i)).not.toBeInTheDocument();
  });

  it('shows error message when error is provided', () => {
    renderWithTheme({ ...defaultProps, error: 'GC failed: out of memory' });
    expect(screen.getByText('GC failed: out of memory')).toBeInTheDocument();
  });

  it('renders in dark mode without crashing', () => {
    renderWithTheme(defaultProps, true);
    expect(screen.getByText('debug.gc.garbageCollection')).toBeInTheDocument();
  });
});
