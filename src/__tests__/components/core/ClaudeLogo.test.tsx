import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';

import ClaudeLogo from '@/components/ClaudeLogo';

describe('ClaudeLogo', () => {
  it('renders an img element with alt="Claude"', () => {
    render(<ClaudeLogo />);
    const img = screen.getByAltText('Claude');
    expect(img).toBeInTheDocument();
  });

  it('uses the default className when none provided', () => {
    render(<ClaudeLogo />);
    const img = screen.getByAltText('Claude');
    expect(img.className).toBe('w-5 h-5');
  });

  it('applies a custom className', () => {
    render(<ClaudeLogo className="w-4 h-4" />);
    const img = screen.getByAltText('Claude');
    expect(img.className).toBe('w-4 h-4');
  });

  it('points to the claude svg icon', () => {
    render(<ClaudeLogo />);
    const img = screen.getByAltText('Claude') as HTMLImageElement;
    expect(img.src).toContain('claude-ai-icon.svg');
  });
});
