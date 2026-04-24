import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import { Input } from '@/components/ui/input';

describe('Input', () => {
  it('renders an input element', () => {
    render(<Input />);
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });

  it('renders with type text by default', () => {
    render(<Input />);
    const input = screen.getByRole('textbox');
    // textbox role is for text inputs
    expect(input.tagName).toBe('INPUT');
  });

  it('renders with specified type', () => {
    const { container } = render(<Input type="password" />);
    const input = container.querySelector('input');
    expect(input).toHaveAttribute('type', 'password');
  });

  it('renders with placeholder', () => {
    render(<Input placeholder="Enter text" />);
    expect(screen.getByPlaceholderText('Enter text')).toBeInTheDocument();
  });

  it('handles value changes', () => {
    const handleChange = vi.fn();
    render(<Input onChange={handleChange} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'test value' } });
    expect(handleChange).toHaveBeenCalledTimes(1);
  });

  it('renders in disabled state', () => {
    render(<Input disabled />);
    expect(screen.getByRole('textbox')).toBeDisabled();
  });

  it('accepts custom className', () => {
    const { container } = render(<Input className="my-input" />);
    const input = container.querySelector('input');
    expect(input?.className).toContain('my-input');
  });

  it('forwards ref to input element', () => {
    const ref = { current: null as HTMLInputElement | null };
    render(<Input ref={ref} />);
    expect(ref.current).toBeInstanceOf(HTMLInputElement);
  });

  it('renders with value prop', () => {
    render(<Input value="preset value" onChange={vi.fn()} />);
    expect(screen.getByRole('textbox')).toHaveValue('preset value');
  });

  it('renders with defaultValue', () => {
    render(<Input defaultValue="default" />);
    expect(screen.getByRole('textbox')).toHaveValue('default');
  });

  it('passes through additional attributes', () => {
    render(<Input data-testid="custom-input" aria-label="Custom" />);
    expect(screen.getByTestId('custom-input')).toBeInTheDocument();
    expect(screen.getByTestId('custom-input')).toHaveAttribute('aria-label', 'Custom');
  });
});
