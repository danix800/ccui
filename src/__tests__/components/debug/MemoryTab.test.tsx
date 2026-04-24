import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import MemoryTab from '@/components/debug/MemoryTab';
import { ThemeContext } from '@/contexts/useTheme';

import type { MemorySnapshot, MemorySample, RefreshInterval } from '@/hooks/useMemoryDebug';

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
    formatUptime: (seconds: number) => `${seconds}s`,
  };
});

// Mock recharts to avoid layout/resize issues
vi.mock('recharts', () => ({
  LineChart: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="line-chart">{children}</div>
  ),
  Line: ({ dataKey }: { dataKey: string }) => <div data-testid={`line-${dataKey}`} />,
  CartesianGrid: () => <div data-testid="cartesian-grid" />,
  XAxis: () => <div data-testid="xaxis" />,
  YAxis: () => <div data-testid="yaxis" />,
  Tooltip: () => <div data-testid="tooltip" />,
}));

const lightTheme = { isDarkMode: false, toggleDarkMode: vi.fn() };
const darkTheme = { isDarkMode: true, toggleDarkMode: vi.fn() };

const mockSnapshot: MemorySnapshot = {
  processMemory: {
    rss: 100_000_000,
    heapUsed: 50_000_000,
    heapTotal: 80_000_000,
    external: 5_000_000,
    arrayBuffers: 1_000_000,
  },
  v8Heap: {
    totalHeapSize: 80_000_000,
    totalHeapSizeExecutable: 2_000_000,
    totalPhysicalSize: 60_000_000,
    totalAvailableSize: 30_000_000,
    usedHeapSize: 50_000_000,
    heapSizeLimit: 200_000_000,
    mallocedMemory: 0,
    peakMallocedMemory: 0,
    numberOfNativeContexts: 1,
    numberOfDetachedContexts: 0,
  },
  uptime: 3600,
  timestamp: Date.now(),
};

const mockSamples: MemorySample[] = [
  { timestamp: Date.now() - 10000, rss: 95_000_000, heapUsed: 48_000_000, heapTotal: 78_000_000 },
  { timestamp: Date.now(), rss: 100_000_000, heapUsed: 50_000_000, heapTotal: 80_000_000 },
];

const defaultProps = {
  snapshot: null as MemorySnapshot | null,
  samples: [] as MemorySample[],
  refreshInterval: 0 as RefreshInterval,
  setRefreshInterval: vi.fn(),
  onRefresh: vi.fn(),
};

function renderWithTheme(props: Partial<typeof defaultProps> = {}, isDark = false) {
  return render(
    <ThemeContext.Provider value={isDark ? darkTheme : lightTheme}>
      <MemoryTab {...{ ...defaultProps, ...props }} />
    </ThemeContext.Provider>
  );
}

describe('MemoryTab', () => {
  it('renders loading state when snapshot is null', () => {
    renderWithTheme();
    expect(screen.getByText('debug.memory.loading')).toBeInTheDocument();
  });

  it('renders memory stats when snapshot is provided', () => {
    renderWithTheme({ snapshot: mockSnapshot });
    expect(screen.getByText('debug.memory.rss')).toBeInTheDocument();
    expect(screen.getByText('debug.memory.heapUsed')).toBeInTheDocument();
    expect(screen.getByText('debug.memory.heapTotal')).toBeInTheDocument();
    expect(screen.getByText('debug.memory.uptime')).toBeInTheDocument();
  });

  it('renders auto-refresh label', () => {
    renderWithTheme({ snapshot: mockSnapshot });
    expect(screen.getByText('debug.memory.autoRefresh')).toBeInTheDocument();
  });

  it('renders interval buttons', () => {
    renderWithTheme({ snapshot: mockSnapshot });
    // 0s off button, 5s, 10s, 30s
    expect(screen.getByText('debug.memory.off')).toBeInTheDocument();
    expect(screen.getByText('5s')).toBeInTheDocument();
    expect(screen.getByText('10s')).toBeInTheDocument();
    expect(screen.getByText('30s')).toBeInTheDocument();
  });

  it('renders Refresh Now button', () => {
    renderWithTheme({ snapshot: mockSnapshot });
    expect(screen.getByText('debug.memory.refreshNow')).toBeInTheDocument();
  });

  it('calls onRefresh when Refresh Now is clicked', () => {
    const onRefresh = vi.fn();
    renderWithTheme({ snapshot: mockSnapshot, onRefresh });
    fireEvent.click(screen.getByText('debug.memory.refreshNow'));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('calls setRefreshInterval with 5 when 5s button is clicked', () => {
    const setRefreshInterval = vi.fn();
    renderWithTheme({ snapshot: mockSnapshot, setRefreshInterval });
    fireEvent.click(screen.getByText('5s'));
    expect(setRefreshInterval).toHaveBeenCalledWith(5);
  });

  it('calls setRefreshInterval with 0 when off button is clicked', () => {
    const setRefreshInterval = vi.fn();
    renderWithTheme({ snapshot: mockSnapshot, setRefreshInterval });
    fireEvent.click(screen.getByText('debug.memory.off'));
    expect(setRefreshInterval).toHaveBeenCalledWith(0);
  });

  it('calls setRefreshInterval with 30 when 30s button is clicked', () => {
    const setRefreshInterval = vi.fn();
    renderWithTheme({ snapshot: mockSnapshot, setRefreshInterval });
    fireEvent.click(screen.getByText('30s'));
    expect(setRefreshInterval).toHaveBeenCalledWith(30);
  });

  it('renders in dark mode without crashing', () => {
    renderWithTheme({ snapshot: mockSnapshot }, true);
    expect(screen.getByText('debug.memory.rss')).toBeInTheDocument();
  });

  it('renders with samples data', () => {
    renderWithTheme({ snapshot: mockSnapshot, samples: mockSamples });
    // Should not crash with sample data
    expect(screen.getByText('debug.memory.rss')).toBeInTheDocument();
  });
});
