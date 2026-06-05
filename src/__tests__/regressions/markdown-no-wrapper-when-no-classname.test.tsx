/**
 * Regression: <Markdown> must NOT inject an extra wrapper <div> when the
 * caller does not pass a className.
 *
 * Why: useMessageContentRenderer.tsx scans proseRef.children to apply
 * per-block `margin-right` so markdown blocks reflow around the expanded
 * TOC float. When `<Markdown>` (introduced in commit f397d53d to centralize
 * session-ref rendering) always wraps the output in an unconditional
 * `<div className={className}>`, every assistant markdown block becomes a
 * grandchild of `proseRef`, not a direct child. The reflow loop then only
 * sees `[TOC float, wrapper div]` and the per-block margin update is a
 * no-op — the TOC overlays the content instead of pushing it left.
 *
 * Fix: only wrap with a div when the caller supplied a className.
 */

import { render } from '@testing-library/react';
import { describe, it, expect } from 'vitest';

import Markdown from '@/features/chat/components/Markdown';

describe('Markdown wrapper div', () => {
  it('does NOT add a wrapper <div> when no className is provided', () => {
    const { container } = render(<Markdown>{'# hi\n\npara'}</Markdown>);

    // The first child of the render container should be a markdown block
    // (e.g. <h1>), not an unstyled wrapping <div> that demotes every
    // block to a grandchild and breaks proseRef.children-based reflow.
    const first = container.firstElementChild;
    expect(first).not.toBeNull();
    expect(first?.tagName.toLowerCase()).not.toBe('div');

    // Sanity check: both blocks should appear as siblings at the top level.
    const topLevelTags = Array.from(container.children).map((el) => el.tagName.toLowerCase());
    expect(topLevelTags).toContain('h1');
  });

  it('still wraps with <div class="..."> when className IS provided', () => {
    const { container } = render(<Markdown className="prose-bubble">{'# hi'}</Markdown>);
    const first = container.firstElementChild;
    expect(first).not.toBeNull();
    expect(first?.tagName.toLowerCase()).toBe('div');
    expect(first?.className).toBe('prose-bubble');
  });
});
