import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';

import { ScrollArea } from '@/components/ui/scroll-area';

describe('ScrollArea', () => {
  it('renders children', () => {
    render(
      <ScrollArea>
        <div>Scroll content</div>
      </ScrollArea>
    );
    expect(screen.getByText('Scroll content')).toBeInTheDocument();
  });

  it('renders as a div', () => {
    const { container } = render(<ScrollArea>Content</ScrollArea>);
    const outer = container.firstChild as HTMLElement;
    expect(outer.tagName).toBe('DIV');
  });

  it('applies overflow-hidden to outer container', () => {
    const { container } = render(<ScrollArea>Content</ScrollArea>);
    const outer = container.firstChild as HTMLElement;
    expect(outer.className).toContain('overflow-hidden');
  });

  it('applies relative positioning to outer container', () => {
    const { container } = render(<ScrollArea>Content</ScrollArea>);
    const outer = container.firstChild as HTMLElement;
    expect(outer.className).toContain('relative');
  });

  it('accepts custom className', () => {
    const { container } = render(<ScrollArea className="custom-scroll">Content</ScrollArea>);
    const outer = container.firstChild as HTMLElement;
    expect(outer.className).toContain('custom-scroll');
  });

  it('forwards ref to outer div', () => {
    const ref = { current: null as HTMLDivElement | null };
    render(<ScrollArea ref={ref}>Content</ScrollArea>);
    expect(ref.current).toBeInstanceOf(HTMLDivElement);
  });

  it('renders multiple children', () => {
    render(
      <ScrollArea>
        <div>Item 1</div>
        <div>Item 2</div>
        <div>Item 3</div>
      </ScrollArea>
    );
    expect(screen.getByText('Item 1')).toBeInTheDocument();
    expect(screen.getByText('Item 2')).toBeInTheDocument();
    expect(screen.getByText('Item 3')).toBeInTheDocument();
  });

  it('passes additional HTML attributes to outer container', () => {
    render(<ScrollArea data-testid="scroll-area">Content</ScrollArea>);
    expect(screen.getByTestId('scroll-area')).toBeInTheDocument();
  });
});
