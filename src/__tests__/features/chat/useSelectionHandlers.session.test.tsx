import { renderHook, act } from '@testing-library/react';
import { createRef } from 'react';
import { describe, it, expect, vi } from 'vitest';

import { useSelectionHandlers } from '@/features/chat/components/ChatInput/useSelectionHandlers';

function setup() {
  const setInput = vi.fn();
  const setCursor = vi.fn();
  const textareaRef = createRef<HTMLTextAreaElement>();
  const { result } = renderHook(() =>
    useSelectionHandlers({
      input: '',
      atSymbolPosition: -1,
      slashPosition: -1,
      cursorPosition: 0,
      setInput,
      setCursorPosition: setCursor,
      setFileMentions: vi.fn(),
      setShowFileDropdown: vi.fn(),
      setAtSymbolPosition: vi.fn(),
      resetCommandMenu: vi.fn(),
      updateCommandStats: vi.fn(),
      textareaRef,
    })
  );
  return { result, setInput, setCursor, textareaRef };
}

describe('useSelectionHandlers.selectSession', () => {
  it('replaces *<query> at starPosition with the markdown reference', () => {
    const { result, setInput } = setup();
    const input = 'hello *foo bar';
    const starPosition = 6; // index of '*'

    act(() => {
      result.current.selectSession(
        {
          id: 'app-1234abcd-ffff-0000-1111-222233334444',
          projectPath: '/repo/a',
          title: 'My session',
        },
        starPosition,
        input,
        setInput,
        vi.fn(),
        createRef<HTMLTextAreaElement>()
      );
    });

    const expectedInsert = '*[My session](/repo/a::app-1234abcd-ffff-0000-1111-222233334444)';
    expect(setInput).toHaveBeenCalledWith(`hello ${expectedInsert} bar`);
  });

  it('replaces *<query> at the end of input (no trailing whitespace)', () => {
    const { result, setInput } = setup();
    const input = 'hello *foo';
    const starPosition = 6;

    act(() => {
      result.current.selectSession(
        {
          id: 'app-1234abcd-ffff-0000-1111-222233334444',
          projectPath: '/repo/a',
          title: 'My session',
        },
        starPosition,
        input,
        setInput,
        vi.fn(),
        createRef<HTMLTextAreaElement>()
      );
    });

    expect(setInput).toHaveBeenCalledWith(
      'hello *[My session](/repo/a::app-1234abcd-ffff-0000-1111-222233334444)'
    );
  });

  it('truncates titles longer than 60 chars and appends ellipsis', () => {
    const { result, setInput } = setup();
    const longTitle = 'a'.repeat(120);

    act(() => {
      result.current.selectSession(
        {
          id: 'app-1234abcd-ffff-0000-1111-222233334444',
          projectPath: '/repo/a',
          title: longTitle,
        },
        0,
        '*',
        setInput,
        vi.fn(),
        createRef<HTMLTextAreaElement>()
      );
    });

    expect(setInput).toHaveBeenCalledWith(
      `*[${'a'.repeat(60)}...](/repo/a::app-1234abcd-ffff-0000-1111-222233334444)`
    );
  });

  it('returns early when starPosition is negative', () => {
    const { result, setInput } = setup();

    act(() => {
      result.current.selectSession(
        { id: 'app-x', projectPath: '/p', title: 't' },
        -1,
        'hello',
        setInput,
        vi.fn(),
        createRef<HTMLTextAreaElement>()
      );
    });

    expect(setInput).not.toHaveBeenCalled();
  });

  it('moves cursor to end of inserted reference', () => {
    const { result, setInput } = setup();
    const setCursorMock = vi.fn();

    act(() => {
      result.current.selectSession(
        {
          id: 'app-1234abcd-ffff-0000-1111-222233334444',
          projectPath: '/repo/a',
          title: 'X',
        },
        0,
        '*',
        setInput,
        setCursorMock,
        createRef<HTMLTextAreaElement>()
      );
    });

    const insert = '*[X](/repo/a::app-1234abcd-ffff-0000-1111-222233334444)';
    expect(setCursorMock).toHaveBeenCalledWith(insert.length);
  });
});
