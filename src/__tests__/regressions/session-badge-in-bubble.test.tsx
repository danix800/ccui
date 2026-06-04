/**
 * Regression: a sent message bubble containing `*[title](path::app-id)` must
 * render a clickable `SessionRefBadge`, mirroring the input-side chip.
 *
 * Prior to F-I4, chat bubbles (`UserMessage`) rendered their markdown via a
 * raw `<ReactMarkdown>` invocation, so the session-ref preprocessor /
 * `<a>`-override logic from `Markdown.tsx` never ran and the chip showed up
 * as a literal `[title](path::app-id)` link (or a broken emphasis marker
 * because of the leading `*`).
 *
 * The fix routes bubble content through the shared `<Markdown>` wrapper and
 * plumbs `onNavigateToSession` end-to-end from `ChatInterface` →
 * `MessageComponent` → `UserMessage` → `<Markdown>`.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import UserMessage from '@/features/chat/components/UserMessage';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('react-router-dom', () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));

vi.mock('@/components/shared/CopyButton', () => ({
  default: () => null,
}));

vi.mock('@/components/shared/LazyImage', () => ({
  default: () => null,
}));

vi.mock('@/features/chat/components/MessageMetadataTooltip', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/utils/api', () => ({
  authenticatedFetch: vi.fn(),
}));

describe('UserMessage bubble — session reference badge', () => {
  const refMarkdown = '*[Hello bubble](/repo/a::app-1234abcd-ffff-0000-1111-222233334444)';

  it('renders a SessionRefBadge button for *[title](path::app-id) in bubble content', () => {
    const onNav = vi.fn();
    render(
      <UserMessage
        message={{ content: `see ${refMarkdown} please`, timestamp: '2026-06-04T10:00:00Z' }}
        onNavigateToSession={onNav}
      />
    );

    // The badge label text appears, and the leading `*` is consumed (the
    // raw markdown source must not leak into the DOM).
    expect(screen.getByText(/Hello bubble/)).toBeInTheDocument();
    expect(screen.queryByText(refMarkdown)).toBeNull();
    expect(screen.queryByText(/\[Hello bubble\]/)).toBeNull();

    // SessionRefBadge renders as a <button role="button">.
    expect(screen.getByRole('button', { name: /Hello bubble/ })).toBeInTheDocument();
  });

  it('fires onNavigateToSession with (projectPath, appSessionId) on click', () => {
    const onNav = vi.fn();
    render(
      <UserMessage
        message={{ content: refMarkdown, timestamp: '2026-06-04T10:00:00Z' }}
        onNavigateToSession={onNav}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Hello bubble/ }));
    expect(onNav).toHaveBeenCalledWith('/repo/a', 'app-1234abcd-ffff-0000-1111-222233334444');
  });

  it('extracts the badge title even when the link text contains nested markdown', () => {
    // Reproduces the L183 children-stringification bug: react-markdown passes
    // the link children as an array of nodes, so `String(children)` produced
    // `[object Object]` when the title had bold/italic inside it.
    const nested = '*[**Bold** ref](/repo/a::app-1234abcd-ffff-0000-1111-222233334444)';
    const onNav = vi.fn();
    render(
      <UserMessage
        message={{ content: nested, timestamp: '2026-06-04T10:00:00Z' }}
        onNavigateToSession={onNav}
      />
    );

    const button = screen.getByRole('button', { name: /Bold ref/ });
    expect(button.textContent ?? '').not.toContain('[object Object]');
  });
});
