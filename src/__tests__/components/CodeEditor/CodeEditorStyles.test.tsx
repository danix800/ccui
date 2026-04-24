import { render } from '@testing-library/react';
import { describe, it, expect } from 'vitest';

import CodeEditorStyles from '@/components/CodeEditor/CodeEditorStyles';

describe('CodeEditorStyles', () => {
  it('renders a style element', () => {
    const { container } = render(<CodeEditorStyles isDarkMode={false} />);
    const style = container.querySelector('style');
    expect(style).toBeInTheDocument();
  });

  it('contains cm-deletedChunk class styles', () => {
    const { container } = render(<CodeEditorStyles isDarkMode={false} />);
    const style = container.querySelector('style');
    expect(style?.textContent).toContain('.cm-deletedChunk');
  });

  it('contains cm-insertedChunk class styles', () => {
    const { container } = render(<CodeEditorStyles isDarkMode={false} />);
    const style = container.querySelector('style');
    expect(style?.textContent).toContain('.cm-insertedChunk');
  });

  it('uses light mode background colors when isDarkMode is false', () => {
    const { container } = render(<CodeEditorStyles isDarkMode={false} />);
    const style = container.querySelector('style');
    // Light mode uses rgba(255, 235, 235) for deleted chunks
    expect(style?.textContent).toContain('rgba(255, 235, 235, 1)');
  });

  it('uses dark mode background colors when isDarkMode is true', () => {
    const { container } = render(<CodeEditorStyles isDarkMode={true} />);
    const style = container.querySelector('style');
    // Dark mode uses rgba(239, 68, 68, 0.15)
    expect(style?.textContent).toContain('rgba(239, 68, 68, 0.15)');
  });

  it('contains cm-editor-toolbar-panel styles', () => {
    const { container } = render(<CodeEditorStyles isDarkMode={false} />);
    const style = container.querySelector('style');
    expect(style?.textContent).toContain('.cm-editor-toolbar-panel');
  });

  it('contains cm-diff-nav-btn styles', () => {
    const { container } = render(<CodeEditorStyles isDarkMode={false} />);
    const style = container.querySelector('style');
    expect(style?.textContent).toContain('.cm-diff-nav-btn');
  });

  it('uses dark mode toolbar background in dark mode', () => {
    const { container } = render(<CodeEditorStyles isDarkMode={true} />);
    const style = container.querySelector('style');
    // Dark mode toolbar uses #1f2937
    expect(style?.textContent).toContain('#1f2937');
  });

  it('uses light mode toolbar background in light mode', () => {
    const { container } = render(<CodeEditorStyles isDarkMode={false} />);
    const style = container.querySelector('style');
    // Light mode toolbar uses #ffffff
    expect(style?.textContent).toContain('#ffffff');
  });

  it('contains minimap gutter styles', () => {
    const { container } = render(<CodeEditorStyles isDarkMode={false} />);
    const style = container.querySelector('style');
    expect(style?.textContent).toContain('.cm-gutter.cm-gutter-minimap');
  });
});
