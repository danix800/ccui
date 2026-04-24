import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import ConnectAgentsStep from '@/components/onboarding/ConnectAgentsStep';

vi.mock('@/contexts/useTheme', () => ({
  useTheme: () => ({ isDarkMode: false }),
}));

vi.mock('@/components/onboarding/AgentCard', () => ({
  default: ({
    name,
    authStatus,
    onLogin,
  }: {
    name: string;
    authStatus?: { authenticated?: boolean; loading?: boolean; email?: string };
    onLogin?: () => void;
  }) => (
    <div data-testid={`agent-card-${name?.toLowerCase().replace(' ', '-')}`}>
      <span>{name}</span>
      {authStatus?.authenticated ? (
        <span>Connected</span>
      ) : (
        <button onClick={onLogin}>Login</button>
      )}
    </div>
  ),
}));

describe('ConnectAgentsStep', () => {
  it('renders the title "Connect Your AI Agents"', () => {
    render(<ConnectAgentsStep />);
    expect(screen.getByText('Connect Your AI Agents')).toBeInTheDocument();
  });

  it('renders subtitle text', () => {
    render(<ConnectAgentsStep />);
    expect(
      screen.getByText('Login to one or more AI coding assistants. All are optional.')
    ).toBeInTheDocument();
  });

  it('renders Claude Code agent card', () => {
    render(<ConnectAgentsStep />);
    expect(screen.getByText('Claude Code')).toBeInTheDocument();
  });

  it('renders Cursor agent card', () => {
    render(<ConnectAgentsStep />);
    expect(screen.getByText('Cursor')).toBeInTheDocument();
  });

  it('renders OpenAI Codex agent card', () => {
    render(<ConnectAgentsStep />);
    expect(screen.getByText('OpenAI Codex')).toBeInTheDocument();
  });

  it('shows "Connected" when Claude is authenticated', () => {
    render(
      <ConnectAgentsStep claudeAuthStatus={{ authenticated: true, email: 'user@claude.ai' }} />
    );
    expect(screen.getByText('Connected')).toBeInTheDocument();
  });

  it('calls onClaudeLogin when Claude Login clicked', () => {
    const onClaudeLogin = vi.fn();
    render(
      <ConnectAgentsStep
        claudeAuthStatus={{ authenticated: false }}
        onClaudeLogin={onClaudeLogin}
      />
    );
    const loginButtons = screen.getAllByText('Login');
    // Claude is first
    fireEvent.click(loginButtons[0]);
    expect(onClaudeLogin).toHaveBeenCalled();
  });

  it('calls onCursorLogin when Cursor Login clicked', () => {
    const onCursorLogin = vi.fn();
    render(
      <ConnectAgentsStep
        cursorAuthStatus={{ authenticated: false }}
        onCursorLogin={onCursorLogin}
      />
    );
    const loginButtons = screen.getAllByText('Login');
    // Cursor is second
    fireEvent.click(loginButtons[1]);
    expect(onCursorLogin).toHaveBeenCalled();
  });

  it('calls onCodexLogin when Codex Login clicked', () => {
    const onCodexLogin = vi.fn();
    render(
      <ConnectAgentsStep codexAuthStatus={{ authenticated: false }} onCodexLogin={onCodexLogin} />
    );
    const loginButtons = screen.getAllByText('Login');
    // Codex is third
    fireEvent.click(loginButtons[2]);
    expect(onCodexLogin).toHaveBeenCalled();
  });

  it('shows settings note', () => {
    render(<ConnectAgentsStep />);
    expect(screen.getByText('You can configure these later in Settings.')).toBeInTheDocument();
  });

  it('normalizes null email to undefined in authStatus', () => {
    // Should not throw when email is null
    expect(() => {
      render(<ConnectAgentsStep claudeAuthStatus={{ authenticated: true, email: null }} />);
    }).not.toThrow();
  });
});
