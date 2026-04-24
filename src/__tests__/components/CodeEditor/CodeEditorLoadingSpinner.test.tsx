import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import CodeEditorLoadingSpinner from '@/components/CodeEditor/CodeEditorLoadingSpinner';

import type { FileItem } from '@/components/CodeEditor';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (opts?.fileName) return `Loading ${String(opts.fileName)}`;
      return key;
    },
  }),
}));

const mockFile: FileItem = {
  name: 'example.ts',
  path: '/project/src/example.ts',
  projectName: 'my-project',
};

describe('CodeEditorLoadingSpinner', () => {
  it('renders loading text with file name in sidebar mode', () => {
    render(<CodeEditorLoadingSpinner file={mockFile} isSidebar={true} isDarkMode={false} />);
    expect(screen.getByText('Loading example.ts')).toBeInTheDocument();
  });

  it('renders loading text with file name in non-sidebar mode', () => {
    render(<CodeEditorLoadingSpinner file={mockFile} isSidebar={false} isDarkMode={false} />);
    expect(screen.getByText('Loading example.ts')).toBeInTheDocument();
  });

  it('renders a spinner element (animate-spin) in sidebar mode', () => {
    const { container } = render(
      <CodeEditorLoadingSpinner file={mockFile} isSidebar={true} isDarkMode={false} />
    );
    const spinner = container.querySelector('.animate-spin');
    expect(spinner).toBeInTheDocument();
  });

  it('renders a spinner element in non-sidebar mode', () => {
    const { container } = render(
      <CodeEditorLoadingSpinner file={mockFile} isSidebar={false} isDarkMode={false} />
    );
    const spinner = container.querySelector('.animate-spin');
    expect(spinner).toBeInTheDocument();
  });

  it('renders style tag with dark mode background colors', () => {
    const { container } = render(
      <CodeEditorLoadingSpinner file={mockFile} isSidebar={false} isDarkMode={true} />
    );
    const style = container.querySelector('style');
    expect(style?.textContent).toContain('#111827');
  });

  it('renders style tag with light mode background colors', () => {
    const { container } = render(
      <CodeEditorLoadingSpinner file={mockFile} isSidebar={false} isDarkMode={false} />
    );
    const style = container.querySelector('style');
    expect(style?.textContent).toContain('#ffffff');
  });

  it('renders inline spinner in sidebar mode with proper container', () => {
    const { container } = render(
      <CodeEditorLoadingSpinner file={mockFile} isSidebar={true} isDarkMode={false} />
    );
    // Sidebar mode uses a simpler inline layout, not fixed positioning
    expect(container.querySelector('.fixed')).not.toBeInTheDocument();
  });

  it('renders fixed overlay in non-sidebar mode', () => {
    const { container } = render(
      <CodeEditorLoadingSpinner file={mockFile} isSidebar={false} isDarkMode={false} />
    );
    expect(container.querySelector('.fixed')).toBeInTheDocument();
  });

  it('renders without file name gracefully', () => {
    render(<CodeEditorLoadingSpinner isSidebar={true} isDarkMode={false} />);
    // Should not throw; loading text still renders (key returns 'loading' since no fileName opts)
    expect(screen.getByText(/loading/i)).toBeInTheDocument();
  });
});
