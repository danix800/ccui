import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import CostTrendChart from '@/components/debug/CostTrendChart';

// Mock recharts to avoid SVG rendering issues in tests
vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="responsive-container">{children}</div>
  ),
  AreaChart: ({ children, data }: { children: React.ReactNode; data: unknown[] }) => (
    <div data-testid="area-chart" data-count={data.length}>
      {children}
    </div>
  ),
  Area: ({ dataKey }: { dataKey: string }) => <div data-testid={`area-${dataKey}`} />,
  CartesianGrid: () => <div data-testid="cartesian-grid" />,
  XAxis: ({ dataKey }: { dataKey: string }) => <div data-testid={`xaxis-${dataKey}`} />,
  YAxis: () => <div data-testid="yaxis" />,
  Tooltip: () => <div data-testid="tooltip" />,
  defs: ({ children }: { children: React.ReactNode }) => <defs>{children}</defs>,
  linearGradient: ({ children }: { children: React.ReactNode; id: string }) => (
    <linearGradient>{children}</linearGradient>
  ),
  stop: () => null,
}));

const sampleData = [
  { date: '2024-01-01', costUsd: 1.5 },
  { date: '2024-01-02', costUsd: 2.3 },
  { date: '2024-01-03', costUsd: 0.8 },
];

describe('CostTrendChart', () => {
  it('renders without crashing with valid data', () => {
    render(<CostTrendChart data={sampleData} isDarkMode={false} />);
    expect(screen.getByTestId('responsive-container')).toBeInTheDocument();
  });

  it('renders AreaChart with correct data count', () => {
    render(<CostTrendChart data={sampleData} isDarkMode={false} />);
    const chart = screen.getByTestId('area-chart');
    expect(chart).toHaveAttribute('data-count', '3');
  });

  it('renders the cost area', () => {
    render(<CostTrendChart data={sampleData} isDarkMode={false} />);
    expect(screen.getByTestId('area-costUsd')).toBeInTheDocument();
  });

  it('renders XAxis with date key', () => {
    render(<CostTrendChart data={sampleData} isDarkMode={false} />);
    expect(screen.getByTestId('xaxis-date')).toBeInTheDocument();
  });

  it('renders with empty data without crashing', () => {
    render(<CostTrendChart data={[]} isDarkMode={false} />);
    expect(screen.getByTestId('responsive-container')).toBeInTheDocument();
  });

  it('renders in dark mode without crashing', () => {
    render(<CostTrendChart data={sampleData} isDarkMode={true} />);
    expect(screen.getByTestId('responsive-container')).toBeInTheDocument();
  });

  it('renders in light mode without crashing', () => {
    render(<CostTrendChart data={sampleData} isDarkMode={false} />);
    expect(screen.getByTestId('responsive-container')).toBeInTheDocument();
  });
});
