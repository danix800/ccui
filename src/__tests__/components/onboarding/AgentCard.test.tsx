import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import AgentCard from '@/components/onboarding/AgentCard';

import type { LucideIcon } from 'lucide-react';

const MockLogo: LucideIcon = (({ size, className }: { size?: number; className?: string }) => (
  <svg data-testid="mock-logo" width={size} height={size} className={className} />
)) as unknown as LucideIcon;

describe('AgentCard', () => {
  it('renders agent name', () => {
    render(<AgentCard name="Claude Code" />);
    expect(screen.getByText('Claude Code')).toBeInTheDocument();
  });

  it('renders logo when provided', () => {
    render(<AgentCard name="Claude" logo={MockLogo} />);
    expect(screen.getByTestId('mock-logo')).toBeInTheDocument();
  });

  it('shows "Not connected" when not authenticated', () => {
    render(<AgentCard name="Claude" authStatus={{ authenticated: false, loading: false }} />);
    expect(screen.getByText('Not connected')).toBeInTheDocument();
  });

  it('shows "Checking..." when loading', () => {
    render(<AgentCard name="Claude" authStatus={{ authenticated: false, loading: true }} />);
    expect(screen.getByText('Checking...')).toBeInTheDocument();
  });

  it('shows "Connected" when authenticated without email', () => {
    render(<AgentCard name="Claude" authStatus={{ authenticated: true, loading: false }} />);
    expect(screen.getByText('Connected')).toBeInTheDocument();
  });

  it('shows email when authenticated with email', () => {
    render(
      <AgentCard name="Claude" authStatus={{ authenticated: true, email: 'user@example.com' }} />
    );
    expect(screen.getByText('user@example.com')).toBeInTheDocument();
  });

  it('shows check icon when authenticated', () => {
    const { container } = render(<AgentCard name="Claude" authStatus={{ authenticated: true }} />);
    // Check icon is rendered by Lucide
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  it('renders Login button when not authenticated and not loading', () => {
    render(<AgentCard name="Claude" authStatus={{ authenticated: false, loading: false }} />);
    expect(screen.getByText('Login')).toBeInTheDocument();
  });

  it('calls onLogin when Login button clicked', () => {
    const onLogin = vi.fn();
    render(
      <AgentCard
        name="Claude"
        authStatus={{ authenticated: false, loading: false }}
        onLogin={onLogin}
      />
    );
    fireEvent.click(screen.getByText('Login'));
    expect(onLogin).toHaveBeenCalled();
  });

  it('does not render Login button when authenticated', () => {
    render(<AgentCard name="Claude" authStatus={{ authenticated: true }} />);
    expect(screen.queryByText('Login')).not.toBeInTheDocument();
  });

  it('does not render Login button when loading', () => {
    render(<AgentCard name="Claude" authStatus={{ authenticated: false, loading: true }} />);
    expect(screen.queryByText('Login')).not.toBeInTheDocument();
  });

  it('applies authenticated border classes when authenticated', () => {
    const { container } = render(
      <AgentCard
        name="Claude"
        authStatus={{ authenticated: true }}
        bgColor="bg-blue-50"
        borderColor="border-blue-200"
      />
    );
    const card = container.firstChild as HTMLElement;
    expect(card.className).toContain('bg-blue-50');
    expect(card.className).toContain('border-blue-200');
  });
});
