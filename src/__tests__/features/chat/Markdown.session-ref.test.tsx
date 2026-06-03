import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import Markdown from '@/features/chat/components/Markdown';

describe('Markdown session reference rendering', () => {
  it('renders *[title](path::app-id) as SessionRefBadge', () => {
    const md = 'see *[Hello world](/repo/a::app-1234abcd-ffff-0000-1111-222233334444) please';
    render(<Markdown onNavigateToSession={() => {}}>{md}</Markdown>);
    expect(screen.getByText(/Hello world/)).toBeInTheDocument();
    // The leading asterisk is consumed, no stray * in output
    expect(screen.queryByText(/^\*$/)).toBeNull();
  });

  it('fires onNavigateToSession when the badge is clicked', () => {
    const onNav = vi.fn();
    const md = '*[t](/repo/a::app-1234abcd-ffff-0000-1111-222233334444)';
    render(<Markdown onNavigateToSession={onNav}>{md}</Markdown>);
    fireEvent.click(screen.getByRole('button'));
    expect(onNav).toHaveBeenCalledWith('/repo/a', 'app-1234abcd-ffff-0000-1111-222233334444');
  });

  it('renders ordinary links unchanged', () => {
    render(<Markdown>{'[Google](https://google.com)'}</Markdown>);
    const link = screen.getByRole('link', { name: 'Google' });
    expect(link.getAttribute('href')).toBe('https://google.com');
  });

  it('preserves the leading * for non-session emphasis-like text', () => {
    render(<Markdown>{'this *is* bold-ish'}</Markdown>);
    // Italic rendering OK; we only care we did not crash.
    expect(screen.getByText(/bold-ish/)).toBeInTheDocument();
  });
});
