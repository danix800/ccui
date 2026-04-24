import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import ClaudeStatus from '@/components/ClaudeStatus';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('ClaudeStatus', () => {
  it('renders nothing when isLoading=false', () => {
    const { container } = render(<ClaudeStatus isLoading={false} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders the status component when isLoading=true', () => {
    render(<ClaudeStatus isLoading={true} />);
    // Should show "Thinking..." or similar action word
    expect(screen.getByText(/\.\.\./)).toBeInTheDocument();
  });

  it('shows elapsed time "(0s)"', () => {
    render(<ClaudeStatus isLoading={true} />);
    expect(screen.getByText('(0s)')).toBeInTheDocument();
  });

  it('shows "esc to stop" hint when focused', () => {
    render(<ClaudeStatus isLoading={true} isFocused={true} />);
    expect(screen.getByText('esc to stop')).toBeInTheDocument();
  });

  it('renders the Stop button when onAbort is provided and can_interrupt=true', () => {
    render(<ClaudeStatus isLoading={true} onAbort={vi.fn()} status={{ can_interrupt: true }} />);
    expect(screen.getByText('Stop')).toBeInTheDocument();
  });

  it('does not render Stop button when onAbort is not provided', () => {
    render(<ClaudeStatus isLoading={true} />);
    expect(screen.queryByText('Stop')).not.toBeInTheDocument();
  });

  it('calls onAbort when Stop button is clicked', () => {
    const onAbort = vi.fn();
    render(<ClaudeStatus isLoading={true} onAbort={onAbort} />);
    fireEvent.click(screen.getByText('Stop'));
    expect(onAbort).toHaveBeenCalledOnce();
  });

  it('renders custom statusText from status prop', () => {
    render(
      <ClaudeStatus isLoading={true} status={{ text: 'Running analysis', can_interrupt: true }} />
    );
    expect(screen.getByText('Running analysis...')).toBeInTheDocument();
  });

  it('renders children passed to it', () => {
    render(
      <ClaudeStatus isLoading={true}>
        <span data-testid="child-el">child</span>
      </ClaudeStatus>
    );
    expect(screen.getByTestId('child-el')).toBeInTheDocument();
  });

  it('shows "esc again" hint after first ESC press when focused', async () => {
    const onAbort = vi.fn();
    render(<ClaudeStatus isLoading={true} onAbort={onAbort} isFocused={true} />);

    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });

    expect(screen.getByText('esc again')).toBeInTheDocument();
  });

  it('calls onAbort on second ESC press when focused', async () => {
    const onAbort = vi.fn();
    render(<ClaudeStatus isLoading={true} onAbort={onAbort} isFocused={true} />);

    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' });
      fireEvent.keyDown(window, { key: 'Escape' });
    });

    expect(onAbort).toHaveBeenCalledOnce();
  });
});
