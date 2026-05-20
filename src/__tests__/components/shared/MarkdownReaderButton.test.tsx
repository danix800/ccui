import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import MarkdownReaderButton from '@/components/shared/MarkdownReaderButton';
import { isMarkdownFile, stripLineNumbers } from '@/components/shared/markdownReaderUtils';

// Mock useMarkdownReaderOptional
const mockOpenReader = vi.fn();
vi.mock('@/contexts/MarkdownReaderContext', () => ({
  useMarkdownReaderOptional: () => ({
    openReader: mockOpenReader,
    closeReader: vi.fn(),
    state: { isOpen: false, content: '', title: '' },
  }),
}));

describe('isMarkdownFile', () => {
  it('returns true for .md files', () => {
    expect(isMarkdownFile('/path/to/file.md')).toBe(true);
  });

  it('returns true for .mdx files', () => {
    expect(isMarkdownFile('/path/to/file.mdx')).toBe(true);
  });

  it('returns true for uppercase extensions', () => {
    expect(isMarkdownFile('/path/to/README.MD')).toBe(true);
    expect(isMarkdownFile('/path/to/Component.MDX')).toBe(true);
  });

  it('returns false for non-markdown files', () => {
    expect(isMarkdownFile('/path/to/file.ts')).toBe(false);
    expect(isMarkdownFile('/path/to/file.tsx')).toBe(false);
    expect(isMarkdownFile('/path/to/file.json')).toBe(false);
    expect(isMarkdownFile('/path/to/file.txt')).toBe(false);
  });

  it('returns false for files with no extension', () => {
    expect(isMarkdownFile('Makefile')).toBe(false);
  });
});

describe('stripLineNumbers', () => {
  it('strips cat-n line number prefixes', () => {
    const input = '     1\t# Title\n     2\t\n     3\tSome content';
    expect(stripLineNumbers(input)).toBe('# Title\n\nSome content');
  });

  it('handles single-digit and multi-digit line numbers', () => {
    const input = '  1\tline one\n  99\tline ninety-nine\n 100\tline hundred';
    expect(stripLineNumbers(input)).toBe('line one\nline ninety-nine\nline hundred');
  });

  it('returns content unchanged if no line numbers present', () => {
    const input = '# Title\n\nSome content';
    expect(stripLineNumbers(input)).toBe('# Title\n\nSome content');
  });

  it('handles empty string', () => {
    expect(stripLineNumbers('')).toBe('');
  });
});

describe('MarkdownReaderButton', () => {
  beforeEach(() => {
    mockOpenReader.mockClear();
  });

  it('renders nothing for non-markdown files', () => {
    const { container } = render(
      <MarkdownReaderButton filePath="/path/to/file.ts" title="file.ts" content="hello" />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders a button for .md files', () => {
    render(
      <MarkdownReaderButton filePath="/path/to/README.md" title="README.md" content="# Hello" />
    );
    expect(screen.getByRole('button', { name: 'Markdown Preview' })).toBeInTheDocument();
  });

  it('renders a button for .mdx files', () => {
    render(<MarkdownReaderButton filePath="/path/to/doc.mdx" title="doc.mdx" content="# Hello" />);
    expect(screen.getByRole('button', { name: 'Markdown Preview' })).toBeInTheDocument();
  });

  it('calls openReader with stripped content on click', () => {
    const rawContent = '     1\t# Title\n     2\t\n     3\tBody text';
    render(<MarkdownReaderButton filePath="/docs/test.md" title="test.md" content={rawContent} />);

    fireEvent.click(screen.getByRole('button'));

    expect(mockOpenReader).toHaveBeenCalledOnce();
    expect(mockOpenReader).toHaveBeenCalledWith('# Title\n\nBody text', 'test.md');
  });

  it('calls openReader with clean content (no line numbers) unchanged', () => {
    const cleanContent = '# Already clean\n\nNo line numbers here.';
    render(
      <MarkdownReaderButton filePath="/docs/clean.md" title="clean.md" content={cleanContent} />
    );

    fireEvent.click(screen.getByRole('button'));

    expect(mockOpenReader).toHaveBeenCalledWith(cleanContent, 'clean.md');
  });
});
