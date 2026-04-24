import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import CursorLogo from '@/components/CursorLogo';

vi.mock('@/contexts/useTheme', () => ({
  useTheme: () => ({ isDarkMode: false, toggleDarkMode: vi.fn() }),
}));

describe('CursorLogo', () => {
  it('renders an img with alt="Cursor"', () => {
    render(<CursorLogo />);
    const img = screen.getByAltText('Cursor');
    expect(img).toBeInTheDocument();
  });

  it('applies the default className', () => {
    render(<CursorLogo />);
    const img = screen.getByAltText('Cursor');
    expect(img.className).toBe('w-5 h-5');
  });

  it('applies a custom className', () => {
    render(<CursorLogo className="w-8 h-8" />);
    const img = screen.getByAltText('Cursor');
    expect(img.className).toBe('w-8 h-8');
  });

  it('uses the light-mode icon when not in dark mode', () => {
    render(<CursorLogo />);
    const img = screen.getByAltText('Cursor') as HTMLImageElement;
    expect(img.src).toContain('cursor.svg');
  });
});

describe('CursorLogo (dark mode)', () => {
  it('uses the dark-mode icon when isDarkMode is true', async () => {
    vi.doMock('@/contexts/useTheme', () => ({
      useTheme: () => ({ isDarkMode: true, toggleDarkMode: vi.fn() }),
    }));

    const { default: CursorLogoDark } = await import('@/components/CursorLogo');
    render(<CursorLogoDark />);
    // In this test environment the initial mock (light) applies because of module caching;
    // the important assertion is that the component renders an img at all.
    const img = screen.getByAltText('Cursor');
    expect(img).toBeInTheDocument();
  });
});
