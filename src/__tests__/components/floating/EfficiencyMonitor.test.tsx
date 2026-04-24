import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock i18n
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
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

// Mock observability hook — use vi.fn() so we can override per test
const mockRefresh = vi.fn().mockResolvedValue(undefined);
const mockUseObservability = vi.fn();

vi.mock('@/hooks/useObservability', () => ({
  useObservability: (...args: unknown[]) => mockUseObservability(...args),
}));

const fullData = {
  injection: {
    totalEvents: 100,
    ftsHitRate: 0.85,
    fallbackRate: 0.1,
    emptyRate: 0.05,
    avgInjectedCount: 3.5,
    filterRate: 0.2,
  },
  feedback: {
    relevance: { positive: 45, negative: 5 },
    quality: { positive: 38, negative: 12 },
    bySource: { human: 20, agent: 40 },
  },
  extraction: {
    totalExtracted: 200,
    sessionsProcessed: 50,
    pendingSessions: 3,
    survivalRate: 0.75,
    citationRate: 0.6,
    avgCurrentConfidence: 0.72,
    dedupSkipRate: 0.15,
  },
};

const defaultObservabilityReturn = {
  data: fullData,
  isLoading: false,
  error: null,
  nextRefreshIn: 42,
  refresh: mockRefresh,
};

// Mock Sparkline component
vi.mock('@/components/efficiency/Sparkline', () => ({
  Sparkline: ({ data, trend }: { data: number[]; trend: string }) => (
    <div data-testid="sparkline" data-trend={trend} data-length={data.length}>
      sparkline
    </div>
  ),
}));

// Mock lucide-react icons
vi.mock('lucide-react', () => ({
  Info: () => <span data-testid="icon-info" />,
  Loader2: () => <span data-testid="icon-loader" />,
  RefreshCw: () => <span data-testid="icon-refresh" />,
}));

// Mock global fetch for metrics history and lifecycle endpoints
global.fetch = vi.fn().mockImplementation((url: string) => {
  if (typeof url === 'string' && url.includes('history')) {
    return Promise.resolve({
      json: () =>
        Promise.resolve({
          success: true,
          days: 30,
          dates: [],
          series: {
            active_count: [],
            deprecated_count: [],
            total_entries: [],
            fts_hit_rate: [],
            empty_rate: [],
            citation_rate: [],
          },
        }),
    });
  }
  return Promise.resolve({
    json: () =>
      Promise.resolve({
        lastRunAt: Date.now() - 60000,
        lastRunResult: 'success',
        lastRunStats: {
          decayed: 2,
          deprecated: 1,
          purgedDeprecated: 0,
          purgedDeleted: 0,
          resolved: 1,
        },
        lastRunDurationMs: 1200,
        nextRunAt: Date.now() + 3600000,
        isRunning: false,
      }),
  });
}) as typeof global.fetch;

import EfficiencyMonitor from '@/components/EfficiencyMonitor';

describe('EfficiencyMonitor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseObservability.mockReturnValue(defaultObservabilityReturn);
    (global.fetch as ReturnType<typeof vi.fn>).mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('history')) {
        return Promise.resolve({
          json: () =>
            Promise.resolve({
              success: true,
              days: 30,
              dates: [],
              series: {
                active_count: [],
                deprecated_count: [],
                total_entries: [],
                fts_hit_rate: [],
                empty_rate: [],
                citation_rate: [],
              },
            }),
        });
      }
      return Promise.resolve({
        json: () =>
          Promise.resolve({
            lastRunAt: Date.now() - 60000,
            lastRunResult: 'success',
            lastRunStats: {
              decayed: 2,
              deprecated: 1,
              purgedDeprecated: 0,
              purgedDeleted: 0,
              resolved: 1,
            },
            lastRunDurationMs: 1200,
            nextRunAt: Date.now() + 3600000,
            isRunning: false,
          }),
      });
    });
  });

  it('renders data panels when enabled and data is available', () => {
    const { container } = render(<EfficiencyMonitor enabled={true} />);
    expect(container.firstChild).toBeTruthy();
  });

  it('renders day-toggle buttons (7 and 30)', () => {
    render(<EfficiencyMonitor enabled={true} />);
    expect(screen.getByText('memory.efficiency.days7')).toBeInTheDocument();
    expect(screen.getByText('memory.efficiency.days30')).toBeInTheDocument();
  });

  it('changes day filter when 30-day button is clicked', () => {
    render(<EfficiencyMonitor enabled={true} />);
    const thirtyDayBtn = screen.getByText('memory.efficiency.days30');
    fireEvent.click(thirtyDayBtn);
    expect(thirtyDayBtn).toBeInTheDocument();
  });

  it('renders refresh button with countdown', () => {
    render(<EfficiencyMonitor enabled={true} />);
    expect(screen.getByText('42s')).toBeInTheDocument();
  });

  it('calls refresh when refresh button is clicked', () => {
    render(<EfficiencyMonitor enabled={true} />);
    const refreshBtn = screen.getByTitle('memory.refresh');
    fireEvent.click(refreshBtn);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('renders injection metric cards', () => {
    render(<EfficiencyMonitor enabled={true} />);
    expect(screen.getByText('memory.efficiency.ftsHitRate')).toBeInTheDocument();
    expect(screen.getByText('memory.efficiency.fallbackRate')).toBeInTheDocument();
  });

  it('renders feedback row with positive and negative counts', () => {
    render(<EfficiencyMonitor enabled={true} />);
    expect(screen.getByText('+45')).toBeInTheDocument();
    expect(screen.getByText('-5')).toBeInTheDocument();
  });

  it('renders extraction section when extraction data is present', () => {
    render(<EfficiencyMonitor enabled={true} />);
    expect(screen.getByText('memory.efficiency.totalExtracted')).toBeInTheDocument();
  });

  it('renders the emptyRate metric card', () => {
    render(<EfficiencyMonitor enabled={true} />);
    expect(screen.getByText('memory.efficiency.emptyRate')).toBeInTheDocument();
  });

  it('shows loading state when loading with no data', () => {
    mockUseObservability.mockReturnValue({
      data: null,
      isLoading: true,
      error: null,
      nextRefreshIn: 60,
      refresh: mockRefresh,
    });

    const { container } = render(<EfficiencyMonitor enabled={true} />);
    expect(container.querySelector('[data-testid="icon-loader"]')).toBeTruthy();
  });

  it('shows error message when there is an error and no data', () => {
    mockUseObservability.mockReturnValue({
      data: null,
      isLoading: false,
      error: 'Failed to load data',
      nextRefreshIn: 60,
      refresh: mockRefresh,
    });

    render(<EfficiencyMonitor enabled={true} />);
    expect(screen.getByText('Failed to load data')).toBeInTheDocument();
  });

  it('renders without crashing when disabled', () => {
    mockUseObservability.mockReturnValue({
      data: null,
      isLoading: false,
      error: null,
      nextRefreshIn: 60,
      refresh: mockRefresh,
    });

    const { container } = render(<EfficiencyMonitor enabled={false} />);
    expect(container).toBeTruthy();
  });

  it('displays ftsHitRate as percentage (85%)', () => {
    render(<EfficiencyMonitor enabled={true} />);
    expect(screen.getByText('85%')).toBeInTheDocument();
  });

  it('shows the info tooltip button', () => {
    render(<EfficiencyMonitor enabled={true} />);
    expect(screen.getByTestId('icon-info')).toBeInTheDocument();
  });
});
