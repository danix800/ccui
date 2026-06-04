/**
 * Regression: when a session's previous user message contained a session-ref
 * markdown fragment (`*[... [Evaluator ...](path::app-id)`), the picker used
 * to leave the unbalanced `[` in the title, producing an insert like
 *   *[## [Evaluator G2 APPROVE — fl-9f140d650422-2 (Tas...](path::app-xxx)
 * CommonMark then parsed the INNER `[Evaluator...]()` as the link and the
 * outer `[##` leaked as bare text rendered next to (and outside) the badge.
 *
 * Fix: useSelectionHandlers strips BOTH `[` and `]` from the title, keeping
 * markdown brackets balanced.
 */
import { render, screen, renderHook, act } from '@testing-library/react';
import { createRef } from 'react';
import { describe, it, expect, vi } from 'vitest';

import { useSelectionHandlers } from '@/features/chat/components/ChatInput/useSelectionHandlers';
import Markdown from '@/features/chat/components/Markdown';

function setupHook() {
  const setInput = vi.fn();
  const textareaRef = createRef<HTMLTextAreaElement>();
  const { result } = renderHook(() =>
    useSelectionHandlers({
      input: '',
      atSymbolPosition: -1,
      slashPosition: -1,
      cursorPosition: 0,
      setInput,
      setCursorPosition: vi.fn(),
      setFileMentions: vi.fn(),
      setShowFileDropdown: vi.fn(),
      setAtSymbolPosition: vi.fn(),
      resetCommandMenu: vi.fn(),
      updateCommandStats: vi.fn(),
      textareaRef,
    })
  );
  return { result, setInput };
}

describe('regression: session ref title bracket balance', () => {
  const APP_ID = 'app-bf697dc8-201f-41b0-94ab-7d792f844613';
  const PROJECT = '/Users/u/proj';

  it('selectSession strips `[` from title so the inserted markdown is well-formed', () => {
    const { result, setInput } = setupHook();
    // Mirrors the real-world title that previously broke: contains both `]`
    // (already stripped) and `[` (was leaking).
    const title = '## [Evaluator G2 APPROVE — fl-9f140d650422-2 (Task X)] follow-up';

    act(() => {
      result.current.selectSession(
        { id: APP_ID, projectPath: PROJECT, title },
        0,
        '*',
        setInput,
        vi.fn(),
        createRef<HTMLTextAreaElement>()
      );
    });

    expect(setInput).toHaveBeenCalledTimes(1);
    const inserted = setInput.mock.calls[0][0] as string;

    // The text between *[ and ] must contain no unbalanced bracket
    const labelMatch = inserted.match(/^\*\[([^\]]*)\]/);
    expect(labelMatch).not.toBeNull();
    const label = labelMatch![1];
    expect(label).not.toContain('[');
    expect(label).not.toContain(']');
    // The semantic content (## and leading words) is preserved within the
    // 20-char truncation window.
    expect(label).toMatch(/##/);
    expect(label).toMatch(/Evaluator G2/);
  });

  it('Markdown renders ONE badge and no leaked `[##` bare text when title would have contained `[`', () => {
    const { result, setInput } = setupHook();
    const title = '## [Evaluator G2 APPROVE — fl-9f140d650422-2 (Tas)] tail';

    act(() => {
      result.current.selectSession(
        { id: APP_ID, projectPath: PROJECT, title },
        0,
        '*',
        setInput,
        vi.fn(),
        createRef<HTMLTextAreaElement>()
      );
    });

    const inserted = setInput.mock.calls[0][0] as string;
    const messageBody = `再次测试：\n\n${inserted}\n\n是xxx会话`;

    const { container } = render(<Markdown onNavigateToSession={() => {}}>{messageBody}</Markdown>);

    // Exactly one badge rendered (the button is the SessionRefBadge)
    const badges = container.querySelectorAll('button');
    expect(badges.length).toBe(1);

    // The bare-text leak `[##` must NOT appear anywhere in the rendered output.
    // Pre-fix output contained a literal `[##` text node before the badge.
    expect(container.textContent ?? '').not.toMatch(/\[##/);

    // Sanity: badge content includes the cleaned title fragment within
    // the 20-char truncation window.
    expect(screen.getByText(/Evaluator G2/)).toBeInTheDocument();
  });
});
