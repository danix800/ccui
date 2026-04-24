import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import Tooltip from '@/components/Tooltip';

describe('Tooltip', () => {
  it('renders children', () => {
    render(
      <Tooltip content="Tip text">
        <button>Hover me</button>
      </Tooltip>
    );
    expect(screen.getByText('Hover me')).toBeInTheDocument();
  });

  it('does not show tooltip text initially', () => {
    render(
      <Tooltip content="Tip text">
        <button>Hover me</button>
      </Tooltip>
    );
    expect(screen.queryByText('Tip text')).not.toBeInTheDocument();
  });

  it('renders children directly when content is not provided', () => {
    render(
      <Tooltip>
        <span>No tooltip</span>
      </Tooltip>
    );
    expect(screen.getByText('No tooltip')).toBeInTheDocument();
  });

  it('shows tooltip after mouse enter + delay (using fake timers)', async () => {
    vi.useFakeTimers();
    render(
      <Tooltip content="Delayed tip" delay={100}>
        <button>Hover</button>
      </Tooltip>
    );
    fireEvent.mouseEnter(screen.getByText('Hover').parentElement!);
    expect(screen.queryByText('Delayed tip')).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(200);
    });

    expect(screen.getByText('Delayed tip')).toBeInTheDocument();
    vi.useRealTimers();
  });

  it('hides tooltip after mouse leave', async () => {
    vi.useFakeTimers();
    render(
      <Tooltip content="Tip" delay={50}>
        <button>Hover</button>
      </Tooltip>
    );
    const wrapper = screen.getByText('Hover').parentElement!;

    fireEvent.mouseEnter(wrapper);
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByText('Tip')).toBeInTheDocument();

    fireEvent.mouseLeave(wrapper);
    expect(screen.queryByText('Tip')).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it('cancels the timer when mouse leaves before delay', async () => {
    vi.useFakeTimers();
    render(
      <Tooltip content="Tip" delay={500}>
        <button>Hover</button>
      </Tooltip>
    );
    const wrapper = screen.getByText('Hover').parentElement!;
    fireEvent.mouseEnter(wrapper);
    fireEvent.mouseLeave(wrapper);

    await act(async () => {
      vi.advanceTimersByTime(600);
    });

    // Tooltip should NOT appear because mouse left before delay
    expect(screen.queryByText('Tip')).not.toBeInTheDocument();
    vi.useRealTimers();
  });
});
