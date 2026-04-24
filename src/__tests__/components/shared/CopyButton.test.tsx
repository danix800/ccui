import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import CopyButton from '@/components/shared/CopyButton';

vi.mock('react-i18next', () => ({
  useTranslation: (_ns?: string) => ({
    t: (key: string) => {
      const map: Record<string, string> = {
        'message.copy': 'Copy',
        'message.copied': 'Copied!',
      };
      return map[key] ?? key;
    },
  }),
}));

describe('CopyButton', () => {
  beforeEach(() => {
    // Mock clipboard API (navigator.clipboard is read-only, use defineProperty)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
      writable: true,
    });
  });

  it('renders a button', () => {
    render(<CopyButton text="hello" />);
    expect(screen.getByRole('button')).toBeInTheDocument();
  });

  it('has "Copy" aria-label by default', () => {
    render(<CopyButton text="hello" />);
    expect(screen.getByRole('button')).toHaveAttribute('aria-label', 'Copy');
  });

  it('calls clipboard.writeText with the provided text', async () => {
    render(<CopyButton text="test content" />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button'));
    });
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('test content');
  });

  it('shows "Copied!" aria-label after clicking', async () => {
    vi.useFakeTimers();
    render(<CopyButton text="hello" />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button'));
    });
    expect(screen.getByRole('button')).toHaveAttribute('aria-label', 'Copied!');
    vi.useRealTimers();
  });

  it('renders label text when label prop provided', () => {
    render(<CopyButton text="hello" label="Copy text" />);
    expect(screen.getByText('Copy text')).toBeInTheDocument();
  });

  it('applies default variant class', () => {
    const { container } = render(<CopyButton text="hello" />);
    const btn = container.querySelector('button')!;
    expect(btn.className).toContain('rounded-md');
  });

  it('applies message variant class', () => {
    const { container } = render(<CopyButton text="hello" variant="message" />);
    const btn = container.querySelector('button')!;
    expect(btn.className).toContain('p-1.5');
  });

  it('applies user variant class', () => {
    const { container } = render(<CopyButton text="hello" variant="user" />);
    const btn = container.querySelector('button')!;
    expect(btn.className).toContain('text-blue-200');
  });

  it('applies ghost variant class', () => {
    const { container } = render(<CopyButton text="hello" variant="ghost" />);
    const btn = container.querySelector('button')!;
    expect(btn.className).toContain('p-1.5');
  });

  it('applies additional className prop', () => {
    const { container } = render(<CopyButton text="hello" className="my-custom-class" />);
    expect(container.querySelector('.my-custom-class')).toBeInTheDocument();
  });
});
