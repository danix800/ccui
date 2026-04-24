import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import StressTestTab from '@/components/debug/StressTestTab';
import { ThemeContext } from '@/contexts/useTheme';

import type { StressTestResult } from '@/hooks/useMemoryDebug';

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

const mockResults: StressTestResult[] = [
  {
    scenario: 'burst-http',
    before: { rss: 100_000_000, heapUsed: 50_000_000 },
    after: { rss: 105_000_000, heapUsed: 52_000_000 },
    delta: { rss: 5_000_000, heapUsed: 2_000_000 },
    duration: 1500,
  },
  {
    scenario: 'ws-churn',
    before: { rss: 102_000_000, heapUsed: 51_000_000 },
    after: { rss: 101_000_000, heapUsed: 50_500_000 },
    delta: { rss: -1_000_000, heapUsed: -500_000 },
    duration: 800,
  },
];

const defaultProps = {
  results: [] as StressTestResult[],
  running: null as string | null,
  onRunScenario: vi.fn() as (scenario: string) => void,
  onRunAll: vi.fn() as () => void,
  onClear: vi.fn() as () => void,
};

function renderWithTheme(props: typeof defaultProps, isDark = false) {
  return render(
    <ThemeContext.Provider value={isDark ? darkTheme : lightTheme}>
      <StressTestTab {...props} />
    </ThemeContext.Provider>
  );
}

describe('StressTestTab', () => {
  it('renders scenario buttons', () => {
    renderWithTheme({ ...defaultProps, results: [] });
    expect(screen.getByText('debug.stress.scenarios.burstHttp')).toBeInTheDocument();
    expect(screen.getByText('debug.stress.scenarios.wsChurn')).toBeInTheDocument();
    expect(screen.getByText('debug.stress.scenarios.hammer')).toBeInTheDocument();
  });

  it('renders Run All button', () => {
    renderWithTheme({ ...defaultProps, results: [] });
    expect(screen.getByText('debug.stress.runAll')).toBeInTheDocument();
  });

  it('calls onRunScenario with correct id when scenario button clicked', () => {
    const onRunScenario = vi.fn() as (scenario: string) => void;
    renderWithTheme({ ...defaultProps, results: [], onRunScenario });
    fireEvent.click(screen.getByText('debug.stress.scenarios.burstHttp'));
    expect(onRunScenario).toHaveBeenCalledWith('burst-http');
  });

  it('calls onRunAll when Run All button is clicked', () => {
    const onRunAll = vi.fn() as () => void;
    renderWithTheme({ ...defaultProps, results: [], onRunAll });
    fireEvent.click(screen.getByText('debug.stress.runAll'));
    expect(onRunAll).toHaveBeenCalledTimes(1);
  });

  it('disables all scenario buttons when running is set', () => {
    renderWithTheme({ ...defaultProps, results: [], running: 'burst-http' });
    const wsChurnBtn = screen.getByText('debug.stress.scenarios.wsChurn').closest('button');
    expect(wsChurnBtn).toBeDisabled();
  });

  it('disables Run All button when running is set', () => {
    renderWithTheme({ ...defaultProps, results: [], running: 'burst-http' });
    const runAllBtn = screen.getByText('debug.stress.runAll').closest('button');
    expect(runAllBtn).toBeDisabled();
  });

  it('shows empty hint when there are no results', () => {
    renderWithTheme({ ...defaultProps, results: [] });
    expect(screen.getByText('debug.stress.emptyHint')).toBeInTheDocument();
  });

  it('shows results table when results are provided', () => {
    renderWithTheme({ ...defaultProps, results: mockResults });
    expect(screen.getByText('debug.stress.scenario')).toBeInTheDocument();
    expect(screen.getByText('debug.stress.rssDelta')).toBeInTheDocument();
    expect(screen.getByText('debug.stress.heapDelta')).toBeInTheDocument();
    expect(screen.getByText('debug.stress.duration')).toBeInTheDocument();
  });

  it('shows duration in results table', () => {
    renderWithTheme({ ...defaultProps, results: mockResults });
    expect(screen.getByText('1500ms')).toBeInTheDocument();
    expect(screen.getByText('800ms')).toBeInTheDocument();
  });

  it('shows Clear button when results are present', () => {
    renderWithTheme({ ...defaultProps, results: mockResults });
    expect(screen.getByText('debug.stress.clear')).toBeInTheDocument();
  });

  it('does not show Clear button when results are empty', () => {
    renderWithTheme({ ...defaultProps, results: [] });
    expect(screen.queryByText('debug.stress.clear')).not.toBeInTheDocument();
  });

  it('calls onClear when Clear button is clicked', () => {
    const onClear = vi.fn() as () => void;
    renderWithTheme({ ...defaultProps, results: mockResults, onClear });
    fireEvent.click(screen.getByText('debug.stress.clear'));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('renders scenario label for known scenario', () => {
    renderWithTheme({ ...defaultProps, results: mockResults });
    // burst-http maps to debug.stress.scenarios.burstHttp
    expect(screen.getAllByText('debug.stress.scenarios.burstHttp').length).toBeGreaterThanOrEqual(
      1
    );
  });

  it('renders unknown scenario name as-is', () => {
    const unknownResults: StressTestResult[] = [
      {
        scenario: 'custom-test',
        before: { rss: 100_000_000, heapUsed: 50_000_000 },
        after: { rss: 100_000_000, heapUsed: 50_000_000 },
        delta: { rss: 0, heapUsed: 0 },
        duration: 100,
      },
    ];
    renderWithTheme({ ...defaultProps, results: unknownResults });
    expect(screen.getByText('custom-test')).toBeInTheDocument();
  });

  it('renders in dark mode without crashing', () => {
    renderWithTheme({ ...defaultProps, results: [] }, true);
    expect(screen.getByText('debug.stress.runAll')).toBeInTheDocument();
  });
});
