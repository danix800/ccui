import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import WizardFooter from '@/components/WizardFooter';

describe('WizardFooter', () => {
  it('renders Previous button', () => {
    render(<WizardFooter currentStep={2} totalSteps={3} />);
    expect(screen.getByText('Previous')).toBeInTheDocument();
  });

  it('renders "Next" button when not on last step', () => {
    render(<WizardFooter currentStep={1} totalSteps={3} />);
    expect(screen.getByText(/Next/)).toBeInTheDocument();
  });

  it('renders "Complete Setup" when on last step', () => {
    render(<WizardFooter currentStep={3} totalSteps={3} />);
    expect(screen.getByText(/Complete Setup/)).toBeInTheDocument();
  });

  it('disables Previous button on first step (step 1)', () => {
    render(<WizardFooter currentStep={1} totalSteps={3} />);
    const prevBtn = screen.getByText('Previous').closest('button')!;
    expect(prevBtn.disabled).toBe(true);
  });

  it('enables Previous button after first step', () => {
    render(<WizardFooter currentStep={2} totalSteps={3} />);
    const prevBtn = screen.getByText('Previous').closest('button')!;
    expect(prevBtn.disabled).toBe(false);
  });

  it('calls handlePrevious when Previous is clicked', () => {
    const handlePrevious = vi.fn();
    render(<WizardFooter currentStep={2} totalSteps={3} handlePrevious={handlePrevious} />);
    fireEvent.click(screen.getByText('Previous'));
    expect(handlePrevious).toHaveBeenCalled();
  });

  it('calls handleNext when Next is clicked', () => {
    const handleNext = vi.fn();
    render(<WizardFooter currentStep={1} totalSteps={3} handleNext={handleNext} />);
    fireEvent.click(screen.getByText(/Next/));
    expect(handleNext).toHaveBeenCalled();
  });

  it('disables Next button when loading', () => {
    render(<WizardFooter currentStep={1} totalSteps={3} loading={true} />);
    const nextBtn = screen.getByText(/Processing/).closest('button')!;
    expect(nextBtn.disabled).toBe(true);
  });

  it('shows "Processing..." when loading and not on last step', () => {
    render(<WizardFooter currentStep={1} totalSteps={3} loading={true} />);
    expect(screen.getByText('Processing...')).toBeInTheDocument();
  });

  it('shows "Setting up..." when loading on last step', () => {
    render(<WizardFooter currentStep={3} totalSteps={3} loading={true} />);
    expect(screen.getByText('Setting up...')).toBeInTheDocument();
  });

  it('shows current step counter', () => {
    render(<WizardFooter currentStep={2} totalSteps={5} />);
    expect(screen.getByText('2 of 5')).toBeInTheDocument();
  });
});
