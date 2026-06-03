import { render } from '@testing-library/react';
import { createRef } from 'react';
import { describe, it, expect } from 'vitest';

import TextareaWithHighlight from '@/features/chat/components/ChatInput/TextareaWithHighlight';

describe('TextareaWithHighlight session mention rendering', () => {
  it('renders a purple chip for *[title](path::app-id) segments', () => {
    const ref = createRef<HTMLTextAreaElement>();
    const sessionRegex = /(\*\[[^\]]+\]\([^)]+::app-[a-zA-Z0-9-]+\))/g;
    const mention = '*[Hello](/repo/a::app-1234abcd-ffff-0000-1111-222233334444)';
    const sessionSet = new Set([mention]);

    const { container } = render(
      <TextareaWithHighlight
        ref={ref}
        input={`prefix ${mention} suffix`}
        onInputChange={() => {}}
        onKeyDown={() => {}}
        sessionMentionRegex={sessionRegex}
        sessionMentionSet={sessionSet}
      />
    );

    const chip = container.querySelector('[data-session-chip]');
    expect(chip).not.toBeNull();
    expect(chip?.textContent).toContain('Hello');
  });
});
