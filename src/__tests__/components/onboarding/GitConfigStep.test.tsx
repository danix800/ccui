import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import GitConfigStep from '@/components/onboarding/GitConfigStep';

describe('GitConfigStep', () => {
  const defaultProps = {
    gitName: '',
    setGitName: vi.fn(),
    gitEmail: '',
    setGitEmail: vi.fn(),
  };

  it('renders "Git Configuration" heading', () => {
    render(<GitConfigStep {...defaultProps} />);
    expect(screen.getByText('Git Configuration')).toBeInTheDocument();
  });

  it('renders description text', () => {
    render(<GitConfigStep {...defaultProps} />);
    expect(screen.getByText(/Configure your git identity/)).toBeInTheDocument();
  });

  it('renders Git Name input with label', () => {
    render(<GitConfigStep {...defaultProps} />);
    expect(screen.getByLabelText(/Git Name/)).toBeInTheDocument();
  });

  it('renders Git Email input with label', () => {
    render(<GitConfigStep {...defaultProps} />);
    expect(screen.getByLabelText(/Git Email/)).toBeInTheDocument();
  });

  it('shows current gitName value in input', () => {
    render(<GitConfigStep {...defaultProps} gitName="John Doe" />);
    expect(screen.getByDisplayValue('John Doe')).toBeInTheDocument();
  });

  it('shows current gitEmail value in input', () => {
    render(<GitConfigStep {...defaultProps} gitEmail="john@example.com" />);
    expect(screen.getByDisplayValue('john@example.com')).toBeInTheDocument();
  });

  it('calls setGitName when name input changes', () => {
    const setGitName = vi.fn();
    render(<GitConfigStep {...defaultProps} setGitName={setGitName} />);
    fireEvent.change(screen.getByLabelText(/Git Name/), { target: { value: 'Jane Doe' } });
    expect(setGitName).toHaveBeenCalledWith('Jane Doe');
  });

  it('calls setGitEmail when email input changes', () => {
    const setGitEmail = vi.fn();
    render(<GitConfigStep {...defaultProps} setGitEmail={setGitEmail} />);
    fireEvent.change(screen.getByLabelText(/Git Email/), { target: { value: 'jane@test.com' } });
    expect(setGitEmail).toHaveBeenCalledWith('jane@test.com');
  });

  it('disables inputs when isSubmitting is true', () => {
    render(<GitConfigStep {...defaultProps} isSubmitting={true} />);
    const nameInput = screen.getByLabelText(/Git Name/) as HTMLInputElement;
    const emailInput = screen.getByLabelText(/Git Email/) as HTMLInputElement;
    expect(nameInput.disabled).toBe(true);
    expect(emailInput.disabled).toBe(true);
  });

  it('enables inputs when isSubmitting is false', () => {
    render(<GitConfigStep {...defaultProps} isSubmitting={false} />);
    const nameInput = screen.getByLabelText(/Git Name/) as HTMLInputElement;
    expect(nameInput.disabled).toBe(false);
  });

  it('shows help text for git name', () => {
    render(<GitConfigStep {...defaultProps} />);
    expect(screen.getByText(/git config --global user.name/)).toBeInTheDocument();
  });

  it('shows help text for git email', () => {
    render(<GitConfigStep {...defaultProps} />);
    expect(screen.getByText(/git config --global user.email/)).toBeInTheDocument();
  });

  it('shows required marker for both fields', () => {
    render(<GitConfigStep {...defaultProps} />);
    const requiredMarkers = screen.getAllByText('*');
    expect(requiredMarkers.length).toBeGreaterThanOrEqual(2);
  });
});
