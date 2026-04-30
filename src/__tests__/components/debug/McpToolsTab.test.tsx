import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import McpToolsTab from '@/components/debug/McpToolsTab';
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

const lightTheme = { isDarkMode: false, toggleDarkMode: vi.fn() };
const darkTheme = { isDarkMode: true, toggleDarkMode: vi.fn() };

const mockRawStatsData = {
  stats: [
    {
      toolName: 'mcp__claude-code-ui__get_knowledge',
      callCount: 28,
      avgBytes: 3072,
      medianBytes: 2048,
      p90Bytes: 5120,
      maxBytes: 8192,
      totalBytes: 86016,
    },
    {
      toolName: 'mcp__claude-code-ui__get_notebook',
      callCount: 5,
      avgBytes: 9830,
      medianBytes: 8192,
      p90Bytes: 14336,
      maxBytes: 16384,
      totalBytes: 49152,
    },
    {
      toolName: 'mcp__claude-code-ui__save_knowledge',
      callCount: 12,
      avgBytes: 512,
      medianBytes: 400,
      p90Bytes: 800,
      maxBytes: 1024,
      totalBytes: 6144,
    },
  ],
  meta: {
    totalCalls: 45,
    totalFiles: 20,
    from: '2024-01-01',
    to: '2024-01-07',
  },
};

const mockActionStatsData = {
  stats: [
    {
      action: 'session_msgs',
      callCount: 50,
      errorCount: 2,
      errorRate: 0.04,
      avgBytes: 4096,
      medianBytes: 3000,
      p90Bytes: 8000,
      maxBytes: 12000,
      totalBytes: 204800,
    },
    {
      action: 'mem_save',
      callCount: 30,
      errorCount: 0,
      errorRate: 0,
      avgBytes: 512,
      medianBytes: 400,
      p90Bytes: 800,
      maxBytes: 1024,
      totalBytes: 15360,
    },
  ],
  meta: { totalCalls: 80, days: 7 },
};

function renderTab(isDark = false) {
  return render(
    <ThemeContext.Provider value={isDark ? darkTheme : lightTheme}>
      <McpToolsTab />
    </ThemeContext.Provider>
  );
}

describe('McpToolsTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows loading state initially', () => {
    vi.mocked(authenticatedFetch).mockReturnValue(new Promise(() => {}));
    renderTab();
    expect(screen.getByText('debug.mcpTools.loading')).toBeInTheDocument();
  });

  it('renders time range buttons', () => {
    vi.mocked(authenticatedFetch).mockReturnValue(new Promise(() => {}));
    renderTab();
    expect(screen.getByText('debug.mcpTools.ranges.today')).toBeInTheDocument();
    expect(screen.getByText('debug.mcpTools.ranges.7d')).toBeInTheDocument();
    expect(screen.getByText('debug.mcpTools.ranges.30d')).toBeInTheDocument();
    expect(screen.getByText('debug.mcpTools.ranges.all')).toBeInTheDocument();
  });

  it('shows no data message when API returns empty stats', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ stats: [], meta: { totalCalls: 0, days: 7 } }),
    } as unknown as Response);

    renderTab();

    await waitFor(() => {
      expect(screen.getByText('debug.mcpTools.noData')).toBeInTheDocument();
    });
  });

  // --- CCUI Action tab (default) ---

  it('renders CCUI Action stats table after data loads', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockActionStatsData),
    } as unknown as Response);

    renderTab();

    await waitFor(() => {
      expect(screen.getByText('debug.mcpTools.colAction')).toBeInTheDocument();
      expect(screen.getByText('debug.mcpTools.colCalls')).toBeInTheDocument();
      expect(screen.getByText('debug.mcpTools.colErrors')).toBeInTheDocument();
      expect(screen.getByText('debug.mcpTools.colErrorRate')).toBeInTheDocument();
      expect(screen.getByText('debug.mcpTools.colTotal')).toBeInTheDocument();
    });
  });

  it('displays action names in CCUI tab', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockActionStatsData),
    } as unknown as Response);

    renderTab();

    await waitFor(() => {
      expect(screen.getByText('session_msgs')).toBeInTheDocument();
      expect(screen.getByText('mem_save')).toBeInTheDocument();
    });
  });

  it('shows summary info with total calls', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockActionStatsData),
    } as unknown as Response);

    renderTab();

    await waitFor(() => {
      // Summary line: "(80 debug.mcpTools.calls, 2 debug.mcpTools.actions)"
      const summary = screen.getByText(/80 debug\.mcpTools\.calls/);
      expect(summary).toBeInTheDocument();
    });
  });

  it('fetches action-usage/stats for default CCUI tab', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockActionStatsData),
    } as unknown as Response);

    renderTab();

    await waitFor(() => {
      expect(authenticatedFetch).toHaveBeenCalledTimes(1);
    });

    const firstCallUrl = vi.mocked(authenticatedFetch).mock.calls[0][0] as string;
    expect(firstCallUrl).toContain('/api/internal/action-usage/stats');
    expect(firstCallUrl).toContain('days=7');
  });

  // --- Raw MCP tab ---

  it('renders raw MCP stats table after switching tab', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockRawStatsData),
    } as unknown as Response);

    renderTab();

    fireEvent.click(screen.getByText('debug.mcpTools.tabRawMcp'));

    await waitFor(() => {
      expect(screen.getByText('debug.mcpTools.colTool')).toBeInTheDocument();
      expect(screen.getByText('debug.mcpTools.colCalls')).toBeInTheDocument();
      expect(screen.getByText('debug.mcpTools.colAvg')).toBeInTheDocument();
      expect(screen.getByText('debug.mcpTools.colMedian')).toBeInTheDocument();
      expect(screen.getByText('debug.mcpTools.colP90')).toBeInTheDocument();
      expect(screen.getByText('debug.mcpTools.colMax')).toBeInTheDocument();
      expect(screen.getByText('debug.mcpTools.colTotal')).toBeInTheDocument();
    });
  });

  it('displays shortened tool names in raw tab', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockRawStatsData),
    } as unknown as Response);

    renderTab();

    fireEvent.click(screen.getByText('debug.mcpTools.tabRawMcp'));

    await waitFor(() => {
      expect(screen.getByText('claude-code-ui/get_knowledge')).toBeInTheDocument();
      expect(screen.getByText('claude-code-ui/get_notebook')).toBeInTheDocument();
      expect(screen.getByText('claude-code-ui/save_knowledge')).toBeInTheDocument();
    });
  });

  it('re-fetches when range button is clicked', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockActionStatsData),
    } as unknown as Response);

    renderTab();

    await waitFor(() => {
      expect(screen.getByText('debug.mcpTools.colAction')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('debug.mcpTools.ranges.30d'));

    await waitFor(() => {
      expect(authenticatedFetch).toHaveBeenCalledTimes(2);
    });
  });

  it('renders in dark mode without crashing', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockActionStatsData),
    } as unknown as Response);

    renderTab(true);

    await waitFor(() => {
      expect(screen.getByText('debug.mcpTools.colAction')).toBeInTheDocument();
    });
  });

  it('handles fetch error gracefully', async () => {
    vi.mocked(authenticatedFetch).mockRejectedValue(new Error('Network error'));

    renderTab();

    // Should not crash — stays in non-loading state with no data
    await waitFor(() => {
      expect(screen.queryByText('debug.mcpTools.loading')).not.toBeInTheDocument();
    });
  });

  it('handles non-ok response without crashing', async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue({
      ok: false,
      status: 500,
      json: vi.fn(),
    } as unknown as Response);

    renderTab();

    await waitFor(() => {
      expect(screen.queryByText('debug.mcpTools.loading')).not.toBeInTheDocument();
    });
  });
});
