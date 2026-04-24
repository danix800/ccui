import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import SetupForm from '@/components/SetupForm';

const mockRegister = vi.fn();

vi.mock('@/contexts/useAuth', () => ({
  useAuth: () => ({
    register: mockRegister,
  }),
}));

vi.mock('@/components/ClaudeLogo', () => ({
  default: ({ className }: { className?: string }) => (
    <div data-testid="claude-logo" className={className} />
  ),
}));

describe('SetupForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRegister.mockResolvedValue({ success: true });
  });

  it('renders the setup form', () => {
    render(<SetupForm />);
    expect(screen.getByText('Welcome to Claude Code UI')).toBeInTheDocument();
  });

  it('renders username input', () => {
    render(<SetupForm />);
    expect(screen.getByLabelText('Username')).toBeInTheDocument();
  });

  it('renders password input', () => {
    render(<SetupForm />);
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });

  it('renders confirm password input', () => {
    render(<SetupForm />);
    expect(screen.getByLabelText('Confirm Password')).toBeInTheDocument();
  });

  it('renders "Create Account" button', () => {
    render(<SetupForm />);
    expect(screen.getByText('Create Account')).toBeInTheDocument();
  });

  it('shows error when passwords do not match', async () => {
    render(<SetupForm />);
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'testuser' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password1' } });
    fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'different' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Create Account' }).closest('form')!);
    await waitFor(() => {
      expect(screen.getByText('Passwords do not match')).toBeInTheDocument();
    });
  });

  it('shows error when username is too short', async () => {
    render(<SetupForm />);
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ab' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password1' } });
    fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'password1' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Create Account' }).closest('form')!);
    await waitFor(() => {
      expect(screen.getByText('Username must be at least 3 characters long')).toBeInTheDocument();
    });
  });

  it('shows error when password is too short', async () => {
    render(<SetupForm />);
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'validuser' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: '123' } });
    fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: '123' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Create Account' }).closest('form')!);
    await waitFor(() => {
      expect(screen.getByText('Password must be at least 6 characters long')).toBeInTheDocument();
    });
  });

  it('calls register with valid credentials', async () => {
    render(<SetupForm />);
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'validuser' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'validpass' } });
    fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'validpass' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Create Account' }).closest('form')!);
    await waitFor(() => {
      expect(mockRegister).toHaveBeenCalledWith('validuser', 'validpass');
    });
  });

  it('shows register error on failure', async () => {
    mockRegister.mockResolvedValue({ success: false, error: 'User already exists' });
    render(<SetupForm />);
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'validuser' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'validpass' } });
    fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'validpass' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Create Account' }).closest('form')!);
    await waitFor(() => {
      expect(screen.getByText('User already exists')).toBeInTheDocument();
    });
  });

  it('shows "Setting up..." while loading', async () => {
    mockRegister.mockReturnValue(new Promise(() => {}));
    render(<SetupForm />);
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'validuser' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'validpass' } });
    fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'validpass' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Create Account' }).closest('form')!);
    await waitFor(() => {
      expect(screen.getByText('Setting up...')).toBeInTheDocument();
    });
  });

  it('renders single-user system note', () => {
    render(<SetupForm />);
    expect(screen.getByText(/This is a single-user system/)).toBeInTheDocument();
  });
});
