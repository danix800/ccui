import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';

import SessionStatusIndicator, { SESSION_STATUS } from '@/components/SessionStatusIndicator';

describe('SessionStatusIndicator', () => {
  it('renders without crashing with no props', () => {
    const { container } = render(<SessionStatusIndicator />);
    expect(container.firstChild).toBeInTheDocument();
  });

  it('defaults to idle status when no status provided', () => {
    const { container } = render(<SessionStatusIndicator />);
    // idle uses gray-400 color class
    expect(container.innerHTML).toContain('bg-gray-400');
  });

  it('applies running status color (blue-500)', () => {
    const { container } = render(<SessionStatusIndicator status="running" />);
    expect(container.innerHTML).toContain('bg-blue-500');
  });

  it('applies completed status color (green-500)', () => {
    const { container } = render(<SessionStatusIndicator status="completed" />);
    expect(container.innerHTML).toContain('bg-green-500');
  });

  it('applies failed status color (red-500)', () => {
    const { container } = render(<SessionStatusIndicator status="failed" />);
    expect(container.innerHTML).toContain('bg-red-500');
  });

  it('applies waiting_input status color (amber-500)', () => {
    const { container } = render(<SessionStatusIndicator status="waiting_input" />);
    expect(container.innerHTML).toContain('bg-amber-500');
  });

  it('shows label text when showLabel=true', () => {
    render(<SessionStatusIndicator status="running" showLabel={true} />);
    expect(screen.getByText('Running')).toBeInTheDocument();
  });

  it('does not show label text when showLabel=false (default)', () => {
    render(<SessionStatusIndicator status="running" showLabel={false} />);
    expect(screen.queryByText('Running')).not.toBeInTheDocument();
  });

  it('exports SESSION_STATUS constants', () => {
    expect(SESSION_STATUS.RUNNING).toBe('running');
    expect(SESSION_STATUS.COMPLETED).toBe('completed');
    expect(SESSION_STATUS.FAILED).toBe('failed');
    expect(SESSION_STATUS.IDLE).toBe('idle');
    expect(SESSION_STATUS.WAITING_INPUT).toBe('waiting_input');
  });

  it('applies custom className', () => {
    const { container } = render(<SessionStatusIndicator className="custom-class" />);
    expect(container.firstChild).toHaveClass('custom-class');
  });

  it('falls back to idle for unknown status', () => {
    const { container } = render(<SessionStatusIndicator status="unknown_status" />);
    // Should render idle (gray-400) as fallback
    expect(container.innerHTML).toContain('bg-gray-400');
  });
});
