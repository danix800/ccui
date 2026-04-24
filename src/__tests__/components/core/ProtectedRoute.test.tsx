import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import ProtectedRoute from '@/components/ProtectedRoute';
import { useAuth } from '@/contexts/useAuth';

vi.mock('@/contexts/useAuth', () => ({
  useAuth: vi.fn(),
}));

vi.mock('@/components/LoginForm', () => ({
  default: () => <div data-testid="login-form">LoginForm</div>,
}));

vi.mock('@/components/Onboarding', () => ({
  default: ({ onComplete }: { onComplete: () => void }) => (
    <div data-testid="onboarding" onClick={onComplete}>
      Onboarding
    </div>
  ),
}));

vi.mock('@/components/SetupForm', () => ({
  default: () => <div data-testid="setup-form">SetupForm</div>,
}));

const mockUseAuth = useAuth as ReturnType<typeof vi.fn>;

describe('ProtectedRoute', () => {
  it('shows loading screen while isLoading=true', () => {
    mockUseAuth.mockReturnValue({
      user: null,
      isLoading: true,
      needsSetup: false,
      hasCompletedOnboarding: true,
      refreshOnboardingStatus: vi.fn(),
    });

    render(
      <ProtectedRoute>
        <div>Protected Content</div>
      </ProtectedRoute>
    );

    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(screen.queryByText('Protected Content')).not.toBeInTheDocument();
  });

  it('shows SetupForm when needsSetup=true', () => {
    mockUseAuth.mockReturnValue({
      user: null,
      isLoading: false,
      needsSetup: true,
      hasCompletedOnboarding: true,
      refreshOnboardingStatus: vi.fn(),
    });

    render(
      <ProtectedRoute>
        <div>Protected Content</div>
      </ProtectedRoute>
    );

    expect(screen.getByTestId('setup-form')).toBeInTheDocument();
    expect(screen.queryByText('Protected Content')).not.toBeInTheDocument();
  });

  it('shows LoginForm when user is not authenticated', () => {
    mockUseAuth.mockReturnValue({
      user: null,
      isLoading: false,
      needsSetup: false,
      hasCompletedOnboarding: true,
      refreshOnboardingStatus: vi.fn(),
    });

    render(
      <ProtectedRoute>
        <div>Protected Content</div>
      </ProtectedRoute>
    );

    expect(screen.getByTestId('login-form')).toBeInTheDocument();
    expect(screen.queryByText('Protected Content')).not.toBeInTheDocument();
  });

  it('shows Onboarding when user is authenticated but has not completed onboarding', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 1, username: 'testuser' },
      isLoading: false,
      needsSetup: false,
      hasCompletedOnboarding: false,
      refreshOnboardingStatus: vi.fn(),
    });

    render(
      <ProtectedRoute>
        <div>Protected Content</div>
      </ProtectedRoute>
    );

    expect(screen.getByTestId('onboarding')).toBeInTheDocument();
    expect(screen.queryByText('Protected Content')).not.toBeInTheDocument();
  });

  it('renders children when user is authenticated and onboarding is complete', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 1, username: 'testuser' },
      isLoading: false,
      needsSetup: false,
      hasCompletedOnboarding: true,
      refreshOnboardingStatus: vi.fn(),
    });

    render(
      <ProtectedRoute>
        <div>Protected Content</div>
      </ProtectedRoute>
    );

    expect(screen.getByText('Protected Content')).toBeInTheDocument();
  });

  it('shows Claude Code UI title in the loading screen', () => {
    mockUseAuth.mockReturnValue({
      user: null,
      isLoading: true,
      needsSetup: false,
      hasCompletedOnboarding: true,
      refreshOnboardingStatus: vi.fn(),
    });

    render(
      <ProtectedRoute>
        <div>Protected Content</div>
      </ProtectedRoute>
    );

    expect(screen.getByText('Claude Code UI')).toBeInTheDocument();
  });
});
