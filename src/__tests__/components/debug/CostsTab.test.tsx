import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import CostsTab from '@/components/debug/CostsTab';
import { ThemeContext } from '@/contexts/useTheme';
import { authenticatedFetch } from '@/utils/api';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn(),
}));

vi.mock('@/components/debug/CostTrendChart', () => ({
  default: ({ data }: { data: unknown[] }) => (
    <div data-testid="cost-trend-chart" data-count={data.length} />
  ),
}));

vi.mock('@/components/debug/TokenTrendChart', () => ({
  default: ({ data }: { data: unknown[] }) => (
    <div data-testid="token-trend-chart" data-count={data.length} />
  ),
}));

const lightTheme = { isDarkMode: false, toggleDarkMode: vi.fn() };
const darkTheme = { isDarkMode: true, toggleDarkMode: vi.fn() };

const mockHistoryData = {
  from: '2024-01-01',
  to: '2024-01-30',
  totalTokens: 500_000,
  totalCostUsd: 5.25,
  totalRequests: 42,
  totalInputTokens: 300_000,
  totalOutputTokens: 200_000,
  totalCacheReadTokens: 50_000,
  totalCacheCreationTokens: 20_000,
  byModel: {
    'claude-sonnet-4-6-20250514': { tokens: 400_000, costUsd: 4.0 },
    'claude-haiku-4-5-20251001': { tokens: 100_000, costUsd: 1.25 },
  },
  timeline: [
    {
      date: '2024-01-01',
      totalTokens: 50_000,
      costUsd: 0.5,
      inputTokens: 30_000,
      outputTokens: 20_000,
      cacheReadTokens: 5_000,
      cacheCreationTokens: 2_000,
      requestCount: 5,
    },
    {
      date: '2024-01-02',
      totalTokens: 60_000,
      costUsd: 0.6,
      inputTokens: 36_000,
      outputTokens: 24_000,
      cacheReadTokens: 6_000,
      cacheCreationTokens: 2_400,
      requestCount: 6,
    },
  ],
};

function renderCostsTab(isDark = false) {
  return render(
    <ThemeContext.Provider value={isDark ? darkTheme : lightTheme}>
      <CostsTab />
    </ThemeContext.Provider>
  );
}

describe('CostsTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows loading state initially', () => {
    vi.mocked(authenticatedFetch).mockReturnValue(new Promise(() => {}));
    renderCostsTab();
    expect(screen.getByText('debug.costs.loading')).toBeInTheDocument();
  });

  it('renders time range buttons', () => {
    vi.mocked(authenticatedFetch).mockReturnValue(new Promise(() => {}));
    renderCostsTab();
    expect(screen.getByText('debug.costs.ranges.today')).toBeInTheDocument();
    expect(screen.getByText('debug.costs.ranges.7d')).toBeInTheDocument();
    expect(screen.getByText('debug.costs.ranges.30d')).toBeInTheDocument();
    expect(screen.getByText('debug.costs.ranges.all')).toBeInTheDocument();
  });

  it('shows no data message when data fetch returns null', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: false,
      status: 404,
      json: vi.fn(),
    } as unknown as Response);

    renderCostsTab();

    await waitFor(() => {
      expect(screen.getByText('debug.costs.noData')).toBeInTheDocument();
    });
  });

  it('renders summary stats after data loads', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockHistoryData),
    } as unknown as Response);

    renderCostsTab();

    // These strings appear as text nodes within a div that has other children,
    // so we use regex (partial) matching
    await waitFor(() => {
      expect(screen.getByText(/debug\.costs\.totalCost/)).toBeInTheDocument();
      expect(screen.getByText(/debug\.costs\.totalTokens/)).toBeInTheDocument();
      expect(screen.getByText(/debug\.costs\.requests/)).toBeInTheDocument();
    });
  });

  it('shows total cost value', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockHistoryData),
    } as unknown as Response);

    renderCostsTab();

    await waitFor(() => {
      expect(screen.getByText('$5.25')).toBeInTheDocument();
    });
  });

  it('shows request count', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockHistoryData),
    } as unknown as Response);

    renderCostsTab();

    await waitFor(() => {
      expect(screen.getByText('42')).toBeInTheDocument();
    });
  });

  it('shows cost trend chart when timeline has 2+ entries', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockHistoryData),
    } as unknown as Response);

    renderCostsTab();

    await waitFor(() => {
      expect(screen.getByTestId('cost-trend-chart')).toBeInTheDocument();
    });
  });

  it('shows token trend chart when timeline has 2+ entries', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockHistoryData),
    } as unknown as Response);

    renderCostsTab();

    await waitFor(() => {
      expect(screen.getByTestId('token-trend-chart')).toBeInTheDocument();
    });
  });

  it('does not show trend charts when timeline has fewer than 2 entries', async () => {
    const dataWithShortTimeline = {
      ...mockHistoryData,
      timeline: [mockHistoryData.timeline[0]],
    };

    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(dataWithShortTimeline),
    } as unknown as Response);

    renderCostsTab();

    await waitFor(() => {
      expect(screen.getByText(/debug\.costs\.totalCost/)).toBeInTheDocument();
    });

    expect(screen.queryByTestId('cost-trend-chart')).not.toBeInTheDocument();
  });

  it('shows token breakdown section', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockHistoryData),
    } as unknown as Response);

    renderCostsTab();

    await waitFor(() => {
      expect(screen.getByText('debug.costs.tokenBreakdown')).toBeInTheDocument();
      expect(screen.getByText('debug.costs.input')).toBeInTheDocument();
      expect(screen.getByText('debug.costs.output')).toBeInTheDocument();
    });
  });

  it('shows cache read tokens section', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockHistoryData),
    } as unknown as Response);

    renderCostsTab();

    await waitFor(() => {
      expect(screen.getByText('debug.costs.cacheRead')).toBeInTheDocument();
    });
  });

  it('shows by-model section', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockHistoryData),
    } as unknown as Response);

    renderCostsTab();

    await waitFor(() => {
      expect(screen.getByText('debug.costs.byModel')).toBeInTheDocument();
    });
  });

  it('re-fetches when range button is clicked', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockHistoryData),
    } as unknown as Response);

    renderCostsTab();

    await waitFor(() => {
      expect(screen.getByText('debug.costs.ranges.7d')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('debug.costs.ranges.7d'));

    await waitFor(() => {
      expect(authenticatedFetch).toHaveBeenCalledTimes(2);
    });
  });

  it('renders in dark mode without crashing', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockHistoryData),
    } as unknown as Response);

    renderCostsTab(true);

    await waitFor(() => {
      expect(screen.getByText(/debug\.costs\.totalCost/)).toBeInTheDocument();
    });
  });

  it('shows timeline section', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockHistoryData),
    } as unknown as Response);

    renderCostsTab();

    await waitFor(() => {
      expect(screen.getByText('debug.costs.timeline')).toBeInTheDocument();
      expect(screen.getByText('2024-01-01')).toBeInTheDocument();
    });
  });
});
