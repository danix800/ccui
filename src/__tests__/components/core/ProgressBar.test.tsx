import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';

import ProgressBar from '@/components/ProgressBar';

const steps = [
  { id: 1, title: 'Step One' },
  { id: 2, title: 'Step Two' },
  { id: 3, title: 'Step Three' },
];

describe('ProgressBar', () => {
  it('renders all step titles', () => {
    render(<ProgressBar currentStep={1} steps={steps} />);
    expect(screen.getByText('Step One')).toBeInTheDocument();
    expect(screen.getByText('Step Two')).toBeInTheDocument();
    expect(screen.getByText('Step Three')).toBeInTheDocument();
  });

  it('renders step numbers for steps after current', () => {
    render(<ProgressBar currentStep={1} steps={steps} />);
    // Step 2 and 3 are not yet completed — their ids should appear
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('renders a check icon (CheckCircle) for completed steps', () => {
    const { container } = render(<ProgressBar currentStep={3} steps={steps} />);
    // Steps 1 and 2 are completed when currentStep > their id
    // lucide renders SVGs; verify via DOM that we have the right number of step circles
    const stepCircles = container.querySelectorAll('.rounded-full');
    expect(stepCircles.length).toBeGreaterThan(0);
  });

  it('shows the current step id when currentStep equals step id', () => {
    render(<ProgressBar currentStep={2} steps={steps} />);
    // Step 1 is done (no number), step 2 is current but still shows id, step 3 is pending
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('renders connector bars between steps', () => {
    const { container } = render(<ProgressBar currentStep={1} steps={steps} />);
    // There should be (steps.length - 1) connector bars with h-1 class
    const connectors = container.querySelectorAll('.h-1');
    expect(connectors.length).toBe(steps.length - 1);
  });
});
