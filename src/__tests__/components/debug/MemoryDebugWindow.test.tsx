import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import MemoryDebugWindow from '@/components/debug/MemoryDebugWindow';
import { ThemeContext } from '@/contexts/useTheme';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('@/hooks/useMemoryDebug', () => ({
  useMemoryDebug: () => ({
    snapshot: null,
    samples: [],
    refreshInterval: 0,
    setRefreshInterval: vi.fn(),
    fetchMemory: vi.fn(),
  }),
  useGCActions: () => ({
    gcResult: null,
    snapshotResult: null,
    gcLoading: false,
    snapshotLoading: false,
    error: null,
    triggerGC: vi.fn(),
    takeHeapSnapshot: vi.fn(),
  }),
  useEventListeners: () => ({
    stats: null,
    loading: false,
    refresh: vi.fn(),
  }),
  useStressTest: () => ({
    results: [],
    running: null,
    runScenario: vi.fn(),
    runAll: vi.fn(),
    clearResults: vi.fn(),
  }),
  formatBytes: (bytes: number) => `${bytes}B`,
}));

vi.mock('@/utils/windowZIndex', () => ({
  bringToFront: () => 100,
}));

// Mock child tab components to simplify rendering
vi.mock('@/components/debug/MemoryTab', () => ({
  default: () => <div data-testid="memory-tab" />,
}));
vi.mock('@/components/debug/GCTab', () => ({
  default: () => <div data-testid="gc-tab" />,
}));
vi.mock('@/components/debug/ListenersTab', () => ({
  default: () => <div data-testid="listeners-tab" />,
}));
vi.mock('@/components/debug/StressTestTab', () => ({
  default: () => <div data-testid="stress-tab" />,
}));
vi.mock('@/components/debug/DevTab', () => ({
  default: () => <div data-testid="dev-tab" />,
}));
vi.mock('@/components/debug/CostsTab', () => ({
  default: () => <div data-testid="costs-tab" />,
}));

const lightTheme = { isDarkMode: false, toggleDarkMode: vi.fn() };

function renderWindow(onClose = vi.fn()) {
  return render(
    <ThemeContext.Provider value={lightTheme}>
      <MemoryDebugWindow onClose={onClose} />
    </ThemeContext.Provider>
  );
}

describe('MemoryDebugWindow', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders the debug title', () => {
    renderWindow();
    expect(screen.getByText('debug.title')).toBeInTheDocument();
  });

  it('renders all tab buttons', () => {
    renderWindow();
    expect(screen.getByText('debug.tabs.dev')).toBeInTheDocument();
    expect(screen.getByText('debug.tabs.memory')).toBeInTheDocument();
    expect(screen.getByText('debug.tabs.gc')).toBeInTheDocument();
    expect(screen.getByText('debug.tabs.listeners')).toBeInTheDocument();
    expect(screen.getByText('debug.tabs.stress')).toBeInTheDocument();
    expect(screen.getByText('debug.tabs.costs')).toBeInTheDocument();
  });

  it('shows dev tab by default', () => {
    renderWindow();
    expect(screen.getByTestId('dev-tab')).toBeInTheDocument();
  });

  it('switches to memory tab when clicked', () => {
    renderWindow();
    fireEvent.click(screen.getByText('debug.tabs.memory'));
    expect(screen.getByTestId('memory-tab')).toBeInTheDocument();
  });

  it('switches to gc tab when clicked', () => {
    renderWindow();
    fireEvent.click(screen.getByText('debug.tabs.gc'));
    expect(screen.getByTestId('gc-tab')).toBeInTheDocument();
  });

  it('switches to listeners tab when clicked', () => {
    renderWindow();
    fireEvent.click(screen.getByText('debug.tabs.listeners'));
    expect(screen.getByTestId('listeners-tab')).toBeInTheDocument();
  });

  it('switches to stress tab when clicked', () => {
    renderWindow();
    fireEvent.click(screen.getByText('debug.tabs.stress'));
    expect(screen.getByTestId('stress-tab')).toBeInTheDocument();
  });

  it('switches to costs tab when clicked', () => {
    renderWindow();
    fireEvent.click(screen.getByText('debug.tabs.costs'));
    expect(screen.getByTestId('costs-tab')).toBeInTheDocument();
  });

  it('calls onClose when close button (X) in title bar is clicked', () => {
    const onClose = vi.fn();
    renderWindow(onClose);
    const closeButtons = screen.getAllByTitle('debug.window.close');
    fireEvent.click(closeButtons[0]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders minimize button', () => {
    renderWindow();
    const minimizeButtons = screen.getAllByTitle(/debug\.window\.minimize/);
    expect(minimizeButtons.length).toBeGreaterThan(0);
  });

  it('minimizes window when minimize button is clicked', () => {
    renderWindow();
    const minimizeButton = screen.getAllByTitle(/debug\.window\.minimize/)[0];
    fireEvent.click(minimizeButton);
    // After minimizing, tabs should be hidden (content is hidden when minimized)
    expect(screen.queryByTestId('dev-tab')).not.toBeInTheDocument();
  });

  it('restores window after double-clicking when minimized', () => {
    renderWindow();
    // Minimize first
    const minimizeButton = screen.getAllByTitle(/debug\.window\.minimize/)[0];
    fireEvent.click(minimizeButton);

    // Click expand button
    const expandButtons = screen.getAllByTitle(/debug\.window\.expand/);
    fireEvent.click(expandButtons[0]);

    // Content should be visible again
    expect(screen.getByTestId('dev-tab')).toBeInTheDocument();
  });

  it('renders maximize button', () => {
    renderWindow();
    const maximizeButtons = screen.getAllByTitle(/debug\.window\.maximize/);
    expect(maximizeButtons.length).toBeGreaterThan(0);
  });

  it('has a resize handle when not minimized or maximized', () => {
    const { container } = renderWindow();
    const resizeHandle = container.querySelector('.cursor-nwse-resize');
    expect(resizeHandle).toBeInTheDocument();
  });

  it('does not show resize handle when minimized', () => {
    const { container } = renderWindow();
    const minimizeButton = screen.getAllByTitle(/debug\.window\.minimize/)[0];
    fireEvent.click(minimizeButton);
    const resizeHandle = container.querySelector('.cursor-nwse-resize');
    expect(resizeHandle).not.toBeInTheDocument();
  });

  it('saves tab selection to localStorage', () => {
    renderWindow();
    fireEvent.click(screen.getByText('debug.tabs.memory'));
    expect(localStorage.getItem('memory-debug-window-tab')).toBe('memory');
  });

  it('restores tab from localStorage', () => {
    localStorage.setItem('memory-debug-window-tab', 'gc');
    renderWindow();
    expect(screen.getByTestId('gc-tab')).toBeInTheDocument();
  });
});
