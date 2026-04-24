import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import TokenTrendChart from '@/components/debug/TokenTrendChart';

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="responsive-container">{children}</div>
  ),
  AreaChart: ({ children, data }: { children: React.ReactNode; data: unknown[] }) => (
    <div data-testid="area-chart" data-count={data.length}>
      {children}
    </div>
  ),
  Area: ({ dataKey, name }: { dataKey: string; name: string }) => (
    <div data-testid={`area-${dataKey}`} data-name={name} />
  ),
  CartesianGrid: () => <div data-testid="cartesian-grid" />,
  XAxis: ({ dataKey }: { dataKey: string }) => <div data-testid={`xaxis-${dataKey}`} />,
  YAxis: () => <div data-testid="yaxis" />,
  Tooltip: () => <div data-testid="tooltip" />,
  defs: ({ children }: { children: React.ReactNode }) => <defs>{children}</defs>,
  linearGradient: ({ children, id }: { children: React.ReactNode; id: string }) => (
    <linearGradient id={id}>{children}</linearGradient>
  ),
  stop: () => null,
}));

const sampleData = [
  {
    date: '2024-01-01',
    inputTokens: 1000,
    outputTokens: 500,
    cacheReadTokens: 200,
    cacheCreationTokens: 100,
  },
  {
    date: '2024-01-02',
    inputTokens: 1500,
    outputTokens: 700,
    cacheReadTokens: 300,
    cacheCreationTokens: 150,
  },
];

describe('TokenTrendChart', () => {
  it('renders without crashing', () => {
    render(<TokenTrendChart data={sampleData} isDarkMode={false} />);
    expect(screen.getByTestId('responsive-container')).toBeInTheDocument();
  });

  it('renders AreaChart with correct data count', () => {
    render(<TokenTrendChart data={sampleData} isDarkMode={false} />);
    const chart = screen.getByTestId('area-chart');
    expect(chart).toHaveAttribute('data-count', '2');
  });

  it('renders all four token areas', () => {
    render(<TokenTrendChart data={sampleData} isDarkMode={false} />);
    expect(screen.getByTestId('area-inputTokens')).toBeInTheDocument();
    expect(screen.getByTestId('area-outputTokens')).toBeInTheDocument();
    expect(screen.getByTestId('area-cacheReadTokens')).toBeInTheDocument();
    expect(screen.getByTestId('area-cacheCreationTokens')).toBeInTheDocument();
  });

  it('renders input area with "Input" name', () => {
    render(<TokenTrendChart data={sampleData} isDarkMode={false} />);
    const inputArea = screen.getByTestId('area-inputTokens');
    expect(inputArea).toHaveAttribute('data-name', 'Input');
  });

  it('renders output area with "Output" name', () => {
    render(<TokenTrendChart data={sampleData} isDarkMode={false} />);
    const outputArea = screen.getByTestId('area-outputTokens');
    expect(outputArea).toHaveAttribute('data-name', 'Output');
  });

  it('renders XAxis with date key', () => {
    render(<TokenTrendChart data={sampleData} isDarkMode={false} />);
    expect(screen.getByTestId('xaxis-date')).toBeInTheDocument();
  });

  it('renders with empty data without crashing', () => {
    render(<TokenTrendChart data={[]} isDarkMode={false} />);
    expect(screen.getByTestId('responsive-container')).toBeInTheDocument();
  });

  it('renders in dark mode without crashing', () => {
    render(<TokenTrendChart data={sampleData} isDarkMode={true} />);
    expect(screen.getByTestId('responsive-container')).toBeInTheDocument();
  });
});
