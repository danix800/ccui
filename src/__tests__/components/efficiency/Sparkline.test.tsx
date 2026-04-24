import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';

import { Sparkline } from '@/components/efficiency/Sparkline';

describe('Sparkline', () => {
  const sampleData = [1, 3, 2, 5, 4, 6];

  it('renders an SVG element', () => {
    render(<Sparkline data={sampleData} />);
    expect(screen.getByRole('img')).toBeInTheDocument();
  });

  it('has aria-label "Sparkline chart" by default', () => {
    render(<Sparkline data={sampleData} />);
    expect(screen.getByRole('img', { name: 'Sparkline chart' })).toBeInTheDocument();
  });

  it('shows trend up label when trend is up', () => {
    render(<Sparkline data={sampleData} trend="up" />);
    expect(screen.getByRole('img', { name: 'Trend up' })).toBeInTheDocument();
  });

  it('shows trend down label when trend is down', () => {
    render(<Sparkline data={sampleData} trend="down" />);
    expect(screen.getByRole('img', { name: 'Trend down' })).toBeInTheDocument();
  });

  it('shows trend neutral label when trend is neutral', () => {
    render(<Sparkline data={sampleData} trend="neutral" />);
    expect(screen.getByRole('img', { name: 'Trend neutral' })).toBeInTheDocument();
  });

  it('displays last value by default', () => {
    render(<Sparkline data={[10, 20, 30]} />);
    expect(screen.getByText('30')).toBeInTheDocument();
  });

  it('does not display last value when showLastValue is false', () => {
    render(<Sparkline data={[10, 20, 30]} showLastValue={false} />);
    expect(screen.queryByText('30')).not.toBeInTheDocument();
  });

  it('uses custom formatValue for last value display', () => {
    render(<Sparkline data={[100]} formatValue={(v) => `${v}%`} />);
    expect(screen.getByText('100%')).toBeInTheDocument();
  });

  it('renders with empty data without crashing', () => {
    render(<Sparkline data={[]} />);
    expect(screen.getByRole('img')).toBeInTheDocument();
  });

  it('renders with single data point', () => {
    render(<Sparkline data={[42]} />);
    expect(screen.getByRole('img')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
  });

  it('renders dots when showDots is true', () => {
    const { container } = render(<Sparkline data={sampleData} showDots={true} />);
    const circles = container.querySelectorAll('circle');
    expect(circles.length).toBe(sampleData.length);
  });

  it('does not render dots by default', () => {
    const { container } = render(<Sparkline data={sampleData} />);
    const circles = container.querySelectorAll('circle');
    expect(circles.length).toBe(0);
  });

  it('uses green color for up trend', () => {
    const { container } = render(<Sparkline data={sampleData} trend="up" />);
    const paths = container.querySelectorAll('path[stroke]');
    // At least one path should use green stroke color
    const hasGreen = Array.from(paths).some((p) => p.getAttribute('stroke') === '#22c55e');
    expect(hasGreen).toBe(true);
  });

  it('uses red color for down trend', () => {
    const { container } = render(<Sparkline data={sampleData} trend="down" />);
    const paths = container.querySelectorAll('path[stroke]');
    const hasRed = Array.from(paths).some((p) => p.getAttribute('stroke') === '#ef4444');
    expect(hasRed).toBe(true);
  });

  it('renders with custom height', () => {
    const { container } = render(<Sparkline data={sampleData} height={80} />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('viewBox')).toContain('80');
  });

  it('renders with custom width in viewBox', () => {
    const { container } = render(<Sparkline data={sampleData} width={400} />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('viewBox')).toContain('400');
  });
});
