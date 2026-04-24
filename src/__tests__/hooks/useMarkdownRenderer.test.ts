import { renderHook } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import { useMarkdownRenderer } from '@/hooks/useMarkdownRenderer';

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('useMarkdownRenderer', () => {
  it('returns a renderMarkdown function', () => {
    const { result } = renderHook(() => useMarkdownRenderer());
    expect(typeof result.current.renderMarkdown).toBe('function');
  });

  it('renders h1 headings', () => {
    const { result } = renderHook(() => useMarkdownRenderer());
    const output = result.current.renderMarkdown('# Hello');
    expect(output).toContain('<h1>Hello</h1>');
  });

  it('renders h2 headings', () => {
    const { result } = renderHook(() => useMarkdownRenderer());
    const output = result.current.renderMarkdown('## World');
    expect(output).toContain('<h2>World</h2>');
  });

  it('renders h3 headings', () => {
    const { result } = renderHook(() => useMarkdownRenderer());
    const output = result.current.renderMarkdown('### Title');
    expect(output).toContain('<h3>Title</h3>');
  });

  it('renders bold text', () => {
    const { result } = renderHook(() => useMarkdownRenderer());
    const output = result.current.renderMarkdown('**bold**');
    expect(output).toContain('<strong>bold</strong>');
  });

  it('renders italic text', () => {
    const { result } = renderHook(() => useMarkdownRenderer());
    const output = result.current.renderMarkdown('*italic*');
    expect(output).toContain('<em>italic</em>');
  });

  it('renders list items', () => {
    const { result } = renderHook(() => useMarkdownRenderer());
    const output = result.current.renderMarkdown('- item');
    expect(output).toContain('<li>item</li>');
  });

  it('wraps list items in ul', () => {
    const { result } = renderHook(() => useMarkdownRenderer());
    const output = result.current.renderMarkdown('- item');
    expect(output).toContain('<ul>');
    expect(output).toContain('</ul>');
  });

  it('converts double newlines to paragraph breaks', () => {
    const { result } = renderHook(() => useMarkdownRenderer());
    const output = result.current.renderMarkdown('para1\n\npara2');
    expect(output).toContain('</p><p>');
  });

  it('returns stable function reference across re-renders', () => {
    const { result, rerender } = renderHook(() => useMarkdownRenderer());
    const first = result.current.renderMarkdown;
    rerender();
    expect(result.current.renderMarkdown).toBe(first);
  });

  it('handles empty string', () => {
    const { result } = renderHook(() => useMarkdownRenderer());
    const output = result.current.renderMarkdown('');
    expect(typeof output).toBe('string');
  });

  it('handles plain text without markdown', () => {
    const { result } = renderHook(() => useMarkdownRenderer());
    const output = result.current.renderMarkdown('plain text');
    expect(output).toContain('plain text');
  });
});
