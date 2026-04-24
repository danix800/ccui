import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import CodexLogo from '@/components/CodexLogo';

vi.mock('@/contexts/useTheme', () => ({
  useTheme: () => ({ isDarkMode: false, toggleDarkMode: vi.fn() }),
}));

describe('CodexLogo', () => {
  it('renders an img with alt="Codex"', () => {
    render(<CodexLogo />);
    const img = screen.getByAltText('Codex');
    expect(img).toBeInTheDocument();
  });

  it('uses the default className', () => {
    render(<CodexLogo />);
    const img = screen.getByAltText('Codex');
    expect(img.className).toBe('w-5 h-5');
  });

  it('accepts a custom className', () => {
    render(<CodexLogo className="custom-class" />);
    const img = screen.getByAltText('Codex');
    expect(img.className).toBe('custom-class');
  });

  it('uses light-mode icon when isDarkMode is false', () => {
    render(<CodexLogo />);
    const img = screen.getByAltText('Codex') as HTMLImageElement;
    expect(img.src).toContain('codex.svg');
    expect(img.src).not.toContain('codex-white.svg');
  });
});
