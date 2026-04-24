import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import LoginModal from '@/components/LoginModal';

// Mock StandaloneShell - it's a complex component with terminal deps
vi.mock('@/components/StandaloneShell', () => ({
  default: ({
    command,
    onComplete,
  }: {
    command: string;
    onComplete?: (code: number) => void;
    minimal?: boolean;
  }) => (
    <div data-testid="standalone-shell">
      <span data-testid="shell-command">{command}</span>
      <button onClick={() => onComplete?.(0)}>Complete 0</button>
      <button onClick={() => onComplete?.(1)}>Complete 1</button>
    </div>
  ),
}));

describe('LoginModal', () => {
  it('renders nothing when isOpen is false', () => {
    const { container } = render(<LoginModal isOpen={false} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders modal when isOpen is true', () => {
    render(<LoginModal isOpen={true} />);
    expect(screen.getByTestId('standalone-shell')).toBeInTheDocument();
  });

  it('shows "Claude CLI Login" title by default', () => {
    render(<LoginModal isOpen={true} />);
    expect(screen.getByText('Claude CLI Login')).toBeInTheDocument();
  });

  it('shows "Cursor CLI Login" title for cursor provider', () => {
    render(<LoginModal isOpen={true} provider="cursor" />);
    expect(screen.getByText('Cursor CLI Login')).toBeInTheDocument();
  });

  it('shows "Codex CLI Login" title for codex provider', () => {
    render(<LoginModal isOpen={true} provider="codex" />);
    expect(screen.getByText('Codex CLI Login')).toBeInTheDocument();
  });

  it('renders close button', () => {
    render(<LoginModal isOpen={true} onClose={vi.fn()} />);
    expect(screen.getByLabelText('Close login modal')).toBeInTheDocument();
  });

  it('calls onClose when X button clicked', () => {
    const onClose = vi.fn();
    render(<LoginModal isOpen={true} onClose={onClose} />);
    fireEvent.click(screen.getByLabelText('Close login modal'));
    expect(onClose).toHaveBeenCalled();
  });

  it('uses custom command when customCommand is provided', () => {
    render(<LoginModal isOpen={true} customCommand="my-custom-command" />);
    expect(screen.getByTestId('shell-command')).toHaveTextContent('my-custom-command');
  });

  it('passes cursor-agent login command for cursor provider', () => {
    render(<LoginModal isOpen={true} provider="cursor" />);
    expect(screen.getByTestId('shell-command')).toHaveTextContent('cursor-agent login');
  });

  it('calls onComplete with exit code', () => {
    const onComplete = vi.fn();
    render(<LoginModal isOpen={true} onComplete={onComplete} />);
    fireEvent.click(screen.getByText('Complete 1'));
    expect(onComplete).toHaveBeenCalledWith(1);
  });

  it('calls onClose when shell completes with exit code 0', () => {
    const onClose = vi.fn();
    render(<LoginModal isOpen={true} onClose={onClose} />);
    fireEvent.click(screen.getByText('Complete 0'));
    expect(onClose).toHaveBeenCalled();
  });

  it('does not call onClose when shell exits with non-zero code', () => {
    const onClose = vi.fn();
    render(<LoginModal isOpen={true} onClose={onClose} />);
    fireEvent.click(screen.getByText('Complete 1'));
    expect(onClose).not.toHaveBeenCalled();
  });
});
