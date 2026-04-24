import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';

import OpencodeLogo from '@/components/OpencodeLogo';

describe('OpencodeLogo', () => {
  it('renders an img with alt="OpenCode"', () => {
    render(<OpencodeLogo />);
    const img = screen.getByAltText('OpenCode');
    expect(img).toBeInTheDocument();
  });

  it('uses the default className', () => {
    render(<OpencodeLogo />);
    const img = screen.getByAltText('OpenCode');
    expect(img.className).toBe('w-5 h-5');
  });

  it('accepts a custom className', () => {
    render(<OpencodeLogo className="w-10 h-10" />);
    const img = screen.getByAltText('OpenCode');
    expect(img.className).toBe('w-10 h-10');
  });

  it('points to the opencode png icon', () => {
    render(<OpencodeLogo />);
    const img = screen.getByAltText('OpenCode') as HTMLImageElement;
    expect(img.src).toContain('opencode.png');
  });
});
