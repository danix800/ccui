import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import LoginForm from '@/components/LoginForm';

vi.mock('react-i18next', () => ({
  useTranslation: (_ns?: string) => ({
    t: (key: string) => {
      const map: Record<string, string> = {
        'login.title': 'Claude Code UI',
        'login.description': 'Sign in to your account',
        'login.username': 'Username',
        'login.password': 'Password',
        'login.placeholders.username': 'Enter username',
        'login.placeholders.password': 'Enter password',
        'login.submit': 'Sign In',
        'login.loading': 'Signing in...',
        'login.errors.requiredFields': 'Username and password are required',
      };
      return map[key] ?? key;
    },
  }),
}));

const mockLogin = vi.fn();

vi.mock('@/contexts/useAuth', () => ({
  useAuth: () => ({
    login: mockLogin,
  }),
}));

describe('LoginForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLogin.mockResolvedValue({ success: true });
  });

  it('renders the login form', () => {
    render(<LoginForm />);
    expect(screen.getByTestId('login-form')).toBeInTheDocument();
  });

  it('renders username input', () => {
    render(<LoginForm />);
    expect(screen.getByTestId('username-input')).toBeInTheDocument();
  });

  it('renders password input', () => {
    render(<LoginForm />);
    expect(screen.getByTestId('password-input')).toBeInTheDocument();
  });

  it('renders submit button', () => {
    render(<LoginForm />);
    expect(screen.getByTestId('login-button')).toBeInTheDocument();
  });

  it('shows "Sign In" on button by default', () => {
    render(<LoginForm />);
    expect(screen.getByText('Sign In')).toBeInTheDocument();
  });

  it('shows validation error when username is empty', async () => {
    render(<LoginForm />);
    fireEvent.click(screen.getByTestId('login-button'));
    await waitFor(() => {
      expect(screen.getByTestId('login-error')).toBeInTheDocument();
      expect(screen.getByText('Username and password are required')).toBeInTheDocument();
    });
  });

  it('shows validation error when only password is missing', async () => {
    render(<LoginForm />);
    fireEvent.change(screen.getByTestId('username-input'), { target: { value: 'testuser' } });
    fireEvent.click(screen.getByTestId('login-button'));
    await waitFor(() => {
      expect(screen.getByText('Username and password are required')).toBeInTheDocument();
    });
  });

  it('calls login with username and password on submit', async () => {
    render(<LoginForm />);
    fireEvent.change(screen.getByTestId('username-input'), { target: { value: 'user1' } });
    fireEvent.change(screen.getByTestId('password-input'), { target: { value: 'pass1' } });
    fireEvent.submit(screen.getByTestId('login-form'));
    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('user1', 'pass1');
    });
  });

  it('shows error from login result when login fails', async () => {
    mockLogin.mockResolvedValue({ success: false, error: 'Invalid credentials' });
    render(<LoginForm />);
    fireEvent.change(screen.getByTestId('username-input'), { target: { value: 'user1' } });
    fireEvent.change(screen.getByTestId('password-input'), { target: { value: 'wrong' } });
    fireEvent.submit(screen.getByTestId('login-form'));
    await waitFor(() => {
      expect(screen.getByText('Invalid credentials')).toBeInTheDocument();
    });
  });

  it('disables inputs while loading', async () => {
    mockLogin.mockReturnValue(new Promise(() => {})); // never resolves
    render(<LoginForm />);
    fireEvent.change(screen.getByTestId('username-input'), { target: { value: 'user1' } });
    fireEvent.change(screen.getByTestId('password-input'), { target: { value: 'pass1' } });
    fireEvent.submit(screen.getByTestId('login-form'));
    await waitFor(() => {
      expect((screen.getByTestId('username-input') as HTMLInputElement).disabled).toBe(true);
    });
  });

  it('renders the title text', () => {
    render(<LoginForm />);
    expect(screen.getByText('Claude Code UI')).toBeInTheDocument();
  });
});
