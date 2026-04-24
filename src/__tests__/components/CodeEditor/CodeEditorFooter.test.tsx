import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import CodeEditorFooter from '@/components/CodeEditor/CodeEditorFooter';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

// Helper: find a span that includes both the label key and a specific number
function getLineCountSpan(lines: number) {
  return screen.getByText((content, element) => {
    return (
      element?.tagName === 'SPAN' &&
      content.includes('footer.lines') &&
      content.includes(String(lines))
    );
  });
}

function getCharCountSpan(chars: number) {
  return screen.getByText((content, element) => {
    return (
      element?.tagName === 'SPAN' &&
      content.includes('footer.characters') &&
      content.includes(String(chars))
    );
  });
}

describe('CodeEditorFooter', () => {
  it('renders line count for single-line content', () => {
    render(<CodeEditorFooter content="hello world" />);
    expect(getLineCountSpan(1)).toBeInTheDocument();
  });

  it('renders line count for multi-line content', () => {
    // Template literal strings with \n are literal backslash-n, not newline
    // Use actual newline via String.fromCharCode or a variable
    render(<CodeEditorFooter content={'line1\nline2\nline3'} />);
    expect(getLineCountSpan(3)).toBeInTheDocument();
  });

  it('renders character count', () => {
    const content = 'hello';
    render(<CodeEditorFooter content={content} />);
    expect(getCharCountSpan(content.length)).toBeInTheDocument();
  });

  it('renders character count for longer content', () => {
    const content = 'hello world test content';
    render(<CodeEditorFooter content={content} />);
    expect(getCharCountSpan(content.length)).toBeInTheDocument();
  });

  it('renders keyboard shortcuts label', () => {
    render(<CodeEditorFooter content="" />);
    expect(screen.getByText('footer.shortcuts')).toBeInTheDocument();
  });

  it('correctly counts lines including empty lines', () => {
    const content = 'a\n\nb\n';
    render(<CodeEditorFooter content={content} />);
    // "a\n\nb\n".split('\n') === ['a', '', 'b', ''] => 4 lines
    expect(getLineCountSpan(4)).toBeInTheDocument();
  });

  it('handles empty content', () => {
    render(<CodeEditorFooter content="" />);
    // ''.split('\n') === [''] => 1 line
    expect(getLineCountSpan(1)).toBeInTheDocument();
    // Character count 0
    expect(getCharCountSpan(0)).toBeInTheDocument();
  });
});
