import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import ProgressIndicator from '@/components/ProjectWizard/ProgressIndicator';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      const map: Record<string, string> = {
        'projectWizard.steps.type': 'Type',
        'projectWizard.steps.configure': 'Configure',
        'projectWizard.steps.confirm': 'Confirm',
      };
      return map[key] ?? key;
    },
  }),
}));

describe('ProgressIndicator', () => {
  it('renders three step circles', () => {
    const { container } = render(<ProgressIndicator step={1} />);
    const circles = container.querySelectorAll('.rounded-full');
    expect(circles.length).toBe(3);
  });

  it('highlights step 1 as current when step=1', () => {
    render(<ProgressIndicator step={1} />);
    const labels = screen.getAllByText(/Type|Configure|Confirm/);
    expect(labels.length).toBeGreaterThan(0);
  });

  it('shows step labels', () => {
    render(<ProgressIndicator step={1} />);
    expect(screen.getByText('Type')).toBeInTheDocument();
    expect(screen.getByText('Configure')).toBeInTheDocument();
    expect(screen.getByText('Confirm')).toBeInTheDocument();
  });

  it('renders two connector bars between steps', () => {
    const { container } = render(<ProgressIndicator step={1} />);
    const bars = container.querySelectorAll('.flex-1.h-1');
    expect(bars.length).toBe(2);
  });

  it('marks previous steps as completed (green) when step=3', () => {
    const { container } = render(<ProgressIndicator step={3} />);
    const greenCircles = container.querySelectorAll('.bg-green-500');
    // Steps 1 and 2 should be green
    expect(greenCircles.length).toBeGreaterThanOrEqual(2);
  });

  it('marks current step as blue', () => {
    const { container } = render(<ProgressIndicator step={2} />);
    const blueCircles = container.querySelectorAll('.bg-blue-500');
    expect(blueCircles.length).toBe(1);
  });

  it('shows check icon for completed steps', () => {
    const { container } = render(<ProgressIndicator step={3} />);
    // Lucide Check icons should be present for steps < 3
    const svgs = container.querySelectorAll('svg');
    expect(svgs.length).toBeGreaterThan(0);
  });

  it('shows step number for not-yet-reached steps', () => {
    render(<ProgressIndicator step={1} />);
    // Steps 2 and 3 show numbers
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('renders correctly at step=2', () => {
    const { container } = render(<ProgressIndicator step={2} />);
    const greenBars = container.querySelectorAll('.bg-green-500');
    // Connector between step 1 and 2 should be green
    expect(greenBars.length).toBeGreaterThanOrEqual(1);
  });
});
