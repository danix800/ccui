import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import NavigationButtons from '@/components/onboarding/NavigationButtons';

describe('NavigationButtons', () => {
  const defaultProps = {
    currentStep: 1,
    stepsLength: 3,
    isStepValid: true,
    isSubmitting: false,
    onPrevStep: vi.fn(),
    onNextStep: vi.fn(),
    onFinish: vi.fn(),
  };

  it('renders Previous button', () => {
    render(<NavigationButtons {...defaultProps} />);
    expect(screen.getByText('Previous')).toBeInTheDocument();
  });

  it('disables Previous button on first step (step 0)', () => {
    render(<NavigationButtons {...defaultProps} currentStep={0} />);
    const prevBtn = screen.getByText('Previous').closest('button')!;
    expect(prevBtn.disabled).toBe(true);
  });

  it('enables Previous button after first step', () => {
    render(<NavigationButtons {...defaultProps} currentStep={1} />);
    const prevBtn = screen.getByText('Previous').closest('button')!;
    expect(prevBtn.disabled).toBe(false);
  });

  it('calls onPrevStep when Previous is clicked', () => {
    const onPrevStep = vi.fn();
    render(<NavigationButtons {...defaultProps} currentStep={1} onPrevStep={onPrevStep} />);
    fireEvent.click(screen.getByText('Previous'));
    expect(onPrevStep).toHaveBeenCalled();
  });

  it('shows "Next" button when not on last step', () => {
    render(<NavigationButtons {...defaultProps} currentStep={0} stepsLength={3} />);
    expect(screen.getByText('Next')).toBeInTheDocument();
  });

  it('shows "Complete Setup" button on last step', () => {
    render(<NavigationButtons {...defaultProps} currentStep={2} stepsLength={3} />);
    expect(screen.getByText('Complete Setup')).toBeInTheDocument();
  });

  it('calls onNextStep when Next is clicked', () => {
    const onNextStep = vi.fn();
    render(<NavigationButtons {...defaultProps} currentStep={0} onNextStep={onNextStep} />);
    fireEvent.click(screen.getByText('Next'));
    expect(onNextStep).toHaveBeenCalled();
  });

  it('calls onFinish when Complete Setup is clicked', () => {
    const onFinish = vi.fn();
    render(
      <NavigationButtons {...defaultProps} currentStep={2} stepsLength={3} onFinish={onFinish} />
    );
    fireEvent.click(screen.getByText('Complete Setup'));
    expect(onFinish).toHaveBeenCalled();
  });

  it('disables Next button when isStepValid is false', () => {
    render(<NavigationButtons {...defaultProps} currentStep={0} isStepValid={false} />);
    const nextBtn = screen.getByText('Next').closest('button')!;
    expect(nextBtn.disabled).toBe(true);
  });

  it('disables buttons when isSubmitting is true', () => {
    render(<NavigationButtons {...defaultProps} currentStep={0} isSubmitting={true} />);
    const prevBtn = screen.getByText('Previous').closest('button')!;
    expect(prevBtn.disabled).toBe(true);
  });

  it('shows "Saving..." in Next button when submitting', () => {
    render(<NavigationButtons {...defaultProps} currentStep={0} isSubmitting={true} />);
    expect(screen.getByText('Saving...')).toBeInTheDocument();
  });

  it('shows "Completing..." in Complete button when submitting on last step', () => {
    render(
      <NavigationButtons {...defaultProps} currentStep={2} stepsLength={3} isSubmitting={true} />
    );
    expect(screen.getByText('Completing...')).toBeInTheDocument();
  });
});
