import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import { Button } from '@/components/ui/button';

describe('Button', () => {
  it('renders children', () => {
    render(<Button>Click me</Button>);
    expect(screen.getByRole('button', { name: 'Click me' })).toBeInTheDocument();
  });

  it('calls onClick when clicked', () => {
    const handleClick = vi.fn();
    render(<Button onClick={handleClick}>Click</Button>);
    fireEvent.click(screen.getByRole('button'));
    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it('is disabled when disabled prop is set', () => {
    render(<Button disabled>Disabled</Button>);
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('does not call onClick when disabled', () => {
    const handleClick = vi.fn();
    render(
      <Button disabled onClick={handleClick}>
        Disabled
      </Button>
    );
    fireEvent.click(screen.getByRole('button'));
    expect(handleClick).not.toHaveBeenCalled();
  });

  it('renders with default variant classes', () => {
    const { container } = render(<Button>Default</Button>);
    const button = container.firstChild as HTMLElement;
    expect(button.className).toContain('bg-primary');
  });

  it('renders with destructive variant', () => {
    const { container } = render(<Button variant="destructive">Destructive</Button>);
    const button = container.firstChild as HTMLElement;
    expect(button.className).toContain('bg-destructive');
  });

  it('renders with outline variant', () => {
    const { container } = render(<Button variant="outline">Outline</Button>);
    const button = container.firstChild as HTMLElement;
    expect(button.className).toContain('border-input');
  });

  it('renders with secondary variant', () => {
    const { container } = render(<Button variant="secondary">Secondary</Button>);
    const button = container.firstChild as HTMLElement;
    expect(button.className).toContain('bg-secondary');
  });

  it('renders with ghost variant', () => {
    const { container } = render(<Button variant="ghost">Ghost</Button>);
    const button = container.firstChild as HTMLElement;
    expect(button.className).toContain('hover:bg-accent');
  });

  it('renders with link variant', () => {
    const { container } = render(<Button variant="link">Link</Button>);
    const button = container.firstChild as HTMLElement;
    expect(button.className).toContain('text-primary');
  });

  it('renders with sm size', () => {
    const { container } = render(<Button size="sm">Small</Button>);
    const button = container.firstChild as HTMLElement;
    expect(button.className).toContain('h-8');
  });

  it('renders with lg size', () => {
    const { container } = render(<Button size="lg">Large</Button>);
    const button = container.firstChild as HTMLElement;
    expect(button.className).toContain('h-10');
  });

  it('renders with icon size', () => {
    const { container } = render(<Button size="icon">Icon</Button>);
    const button = container.firstChild as HTMLElement;
    expect(button.className).toContain('h-9 w-9');
  });

  it('accepts custom className', () => {
    const { container } = render(<Button className="custom-btn">Custom</Button>);
    const button = container.firstChild as HTMLElement;
    expect(button.className).toContain('custom-btn');
  });

  it('forwards ref to button element', () => {
    const ref = { current: null as HTMLButtonElement | null };
    render(<Button ref={ref}>Ref Button</Button>);
    expect(ref.current).toBeInstanceOf(HTMLButtonElement);
  });

  it('passes through type attribute', () => {
    render(<Button type="submit">Submit</Button>);
    expect(screen.getByRole('button')).toHaveAttribute('type', 'submit');
  });
});
