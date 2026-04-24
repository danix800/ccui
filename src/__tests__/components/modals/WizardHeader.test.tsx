import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import WizardHeader from '@/components/WizardHeader';

describe('WizardHeader', () => {
  const steps = [
    { id: 1, title: 'Step 1', description: 'Configure project' },
    { id: 2, title: 'Step 2', description: 'Set up tasks' },
    { id: 3, title: 'Step 3', description: 'Review & confirm' },
  ];

  it('renders "TaskMaster Setup Wizard" title', () => {
    render(<WizardHeader currentStep={1} totalSteps={3} steps={steps} />);
    expect(screen.getByText('TaskMaster Setup Wizard')).toBeInTheDocument();
  });

  it('shows current step and total steps', () => {
    render(<WizardHeader currentStep={2} totalSteps={3} steps={steps} />);
    expect(screen.getByText(/Step 2 of 3/)).toBeInTheDocument();
  });

  it('shows step description for current step', () => {
    render(<WizardHeader currentStep={2} totalSteps={3} steps={steps} />);
    expect(screen.getByText(/Set up tasks/)).toBeInTheDocument();
  });

  it('renders close button', () => {
    render(<WizardHeader currentStep={1} totalSteps={3} steps={steps} onClose={vi.fn()} />);
    // Close button has title "Close"
    expect(screen.getByTitle('Close')).toBeInTheDocument();
  });

  it('calls onClose when close button clicked', () => {
    const onClose = vi.fn();
    render(<WizardHeader currentStep={1} totalSteps={3} steps={steps} onClose={onClose} />);
    fireEvent.click(screen.getByTitle('Close'));
    expect(onClose).toHaveBeenCalled();
  });

  it('renders Sparkles icon', () => {
    const { container } = render(<WizardHeader currentStep={1} totalSteps={3} steps={steps} />);
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  it('renders without crashing when steps is undefined', () => {
    render(<WizardHeader currentStep={1} totalSteps={1} />);
    expect(screen.getByText('TaskMaster Setup Wizard')).toBeInTheDocument();
  });
});
