import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import CodeEditor from '@/components/CodeEditor';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

vi.mock('@/utils/logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('@/utils/api', () => ({
  api: {
    get: vi.fn().mockResolvedValue({ data: '' }),
    post: vi.fn().mockResolvedValue({}),
  },
  authenticatedFetch: vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }),
}));

vi.mock('@uiw/react-codemirror', () => ({
  default: ({ value }: { value?: string }) => <div data-testid="codemirror">{value}</div>,
}));

vi.mock('@codemirror/theme-one-dark', () => ({ oneDark: {} }));

vi.mock('@/hooks/useFileOperations', () => ({
  useFileContent: () => ({
    content: 'file content',
    setContent: vi.fn(),
    loading: false,
  }),
}));

vi.mock('@/hooks/useCodeEditor', () => ({
  useCodeEditorSettings: () => ({ wordWrap: false, setWordWrap: vi.fn() }),
  useCodeEditorExtensions: () => ({
    getLanguageExtension: () => [],
    getMergeExtensions: () => [],
    getWordWrapExtensions: () => [],
    editorToolbarPanel: [],
  }),
  // useCodeEditorToolbar returns an array of CodeMirror extensions directly
  useCodeEditorToolbar: () => [],
}));

vi.mock('@/hooks/useKeyboardShortcuts', () => ({
  useCodeEditorKeyboardShortcuts: () => {},
}));

vi.mock('@/components/CodeEditor/CodeEditorHeader', () => ({
  default: ({ file }: { file?: { name: string } }) => (
    <div data-testid="editor-header">{file?.name}</div>
  ),
}));

vi.mock('@/components/CodeEditor/CodeEditorFooter', () => ({
  default: () => <div data-testid="editor-footer" />,
}));

vi.mock('@/components/CodeEditor/CodeEditorLoadingSpinner', () => ({
  default: () => <div data-testid="editor-spinner">Loading...</div>,
}));

vi.mock('@/components/CodeEditor/CodeEditorStyles', () => ({
  default: () => null,
}));

vi.mock('@/features/chat/components/Markdown', () => ({
  default: ({ content }: { content: string }) => <div>{content}</div>,
}));

describe('CodeEditor', () => {
  it('renders the editor container even when no file is provided', () => {
    const { container } = render(<CodeEditor />);
    // Component always renders the editor shell; file content area is empty
    expect(container.firstChild).not.toBeNull();
  });

  it('renders the editor when a file is provided', () => {
    render(
      <CodeEditor file={{ name: 'test.ts', path: '/src/test.ts', projectName: 'my-project' }} />
    );
    expect(screen.getByTestId('editor-header')).toBeInTheDocument();
  });

  it('shows the file name in the header', () => {
    render(
      <CodeEditor file={{ name: 'test.ts', path: '/src/test.ts', projectName: 'my-project' }} />
    );
    expect(screen.getByText('test.ts')).toBeInTheDocument();
  });

  it('renders the CodeMirror editor', () => {
    render(
      <CodeEditor file={{ name: 'app.js', path: '/src/app.js', projectName: 'my-project' }} />
    );
    expect(screen.getByTestId('codemirror')).toBeInTheDocument();
  });

  it('renders the editor footer', () => {
    render(
      <CodeEditor file={{ name: 'index.ts', path: '/src/index.ts', projectName: 'my-project' }} />
    );
    expect(screen.getByTestId('editor-footer')).toBeInTheDocument();
  });
});
