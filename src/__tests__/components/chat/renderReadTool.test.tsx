import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import { renderReadTool } from '@/features/chat/components/SimpleToolRenderers';

function makeTool(filePath: string, content?: string | null) {
  return {
    name: 'Read',
    input: { file_path: filePath },
    output: content !== undefined ? { content } : undefined,
  };
}

describe('renderReadTool', () => {
  it('renders filename from file_path', () => {
    render(renderReadTool(makeTool('/src/utils/helpers.ts')));
    expect(screen.getByText('helpers.ts')).toBeInTheDocument();
  });

  it('renders filename from filePath (camelCase)', () => {
    const tool = { name: 'Read', input: { filePath: '/foo/bar.ts' }, output: undefined };
    render(renderReadTool(tool));
    expect(screen.getByText('bar.ts')).toBeInTheDocument();
  });

  it('parses toolInput JSON (old format)', () => {
    const tool = {
      name: 'Read',
      toolInput: JSON.stringify({ file_path: '/old/format.ts' }),
      output: undefined,
    };
    render(renderReadTool(tool));
    expect(screen.getByText('format.ts')).toBeInTheDocument();
  });

  it('renders fallback when no file path is found', () => {
    const tool = { name: 'Read', input: {}, output: undefined };
    render(renderReadTool(tool));
    expect(screen.getByText('Read file')).toBeInTheDocument();
  });

  it('calls onFileOpen when filename is clicked', () => {
    const onFileOpen = vi.fn();
    render(renderReadTool(makeTool('/src/index.ts', 'content'), undefined, onFileOpen));
    fireEvent.click(screen.getByText('index.ts'));
    expect(onFileOpen).toHaveBeenCalledWith('/src/index.ts');
  });

  describe('collapsible content', () => {
    it('does not show toggle for null content', () => {
      const { container } = render(renderReadTool(makeTool('/src/foo.ts', null)));
      expect(container.querySelector('details')).toBeNull();
    });

    it('does not show toggle for empty content', () => {
      const { container } = render(renderReadTool(makeTool('/src/foo.ts', '')));
      expect(container.querySelector('details')).toBeNull();
    });

    it('shows <details> element when content is present', () => {
      const { container } = render(renderReadTool(makeTool('/src/foo.ts', 'line1\nline2')));
      expect(container.querySelector('details')).toBeInTheDocument();
    });

    it('is collapsed by default (autoExpandTools=false)', () => {
      const { container } = render(
        renderReadTool(
          makeTool('/src/foo.ts', 'hello'),
          undefined,
          undefined,
          undefined,
          undefined,
          false
        )
      );
      const details = container.querySelector('details');
      expect(details).not.toHaveAttribute('open');
    });

    it('is expanded when autoExpandTools=true', () => {
      const { container } = render(
        renderReadTool(
          makeTool('/src/foo.ts', 'hello'),
          undefined,
          undefined,
          undefined,
          undefined,
          true
        )
      );
      const details = container.querySelector('details');
      expect(details).toHaveAttribute('open');
    });

    it('displays file content inside <code> element', () => {
      render(
        renderReadTool(
          makeTool('/src/foo.ts', 'const x = 1;'),
          undefined,
          undefined,
          undefined,
          undefined,
          true
        )
      );
      expect(screen.getByText('const x = 1;')).toBeInTheDocument();
    });

    it('truncates content over 200 lines and shows "..." indicator', () => {
      const lines = Array.from({ length: 250 }, (_, i) => `line ${i + 1}`);
      render(
        renderReadTool(
          makeTool('/src/big.ts', lines.join('\n')),
          undefined,
          undefined,
          undefined,
          undefined,
          true
        )
      );
      // Line 200 should be present
      expect(screen.getByText(/line 200/)).toBeInTheDocument();
      // Line 201 should NOT be present
      expect(screen.queryByText(/line 201/)).toBeNull();
      // Truncation indicator
      expect(screen.getByText('...')).toBeInTheDocument();
    });

    it('does not truncate content at exactly 200 lines', () => {
      const lines = Array.from({ length: 200 }, (_, i) => `line ${i + 1}`);
      render(
        renderReadTool(
          makeTool('/src/exact.ts', lines.join('\n')),
          undefined,
          undefined,
          undefined,
          undefined,
          true
        )
      );
      expect(screen.getByText(/line 200/)).toBeInTheDocument();
      expect(screen.queryByText('...')).toBeNull();
    });
  });

  describe('image file exclusion', () => {
    const imageExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.bmp', '.ico'];

    imageExtensions.forEach((ext) => {
      it(`does not show toggle for ${ext} files`, () => {
        const { container } = render(renderReadTool(makeTool(`/img/photo${ext}`, 'binary data')));
        expect(container.querySelector('details')).toBeNull();
      });
    });

    it('handles uppercase image extensions', () => {
      const { container } = render(renderReadTool(makeTool('/img/photo.PNG', 'binary data')));
      expect(container.querySelector('details')).toBeNull();
    });
  });

  describe('output format handling', () => {
    it('reads from output.content', () => {
      const tool = {
        name: 'Read',
        input: { file_path: '/a.ts' },
        output: { content: 'from content' },
      };
      render(renderReadTool(tool, undefined, undefined, undefined, undefined, true));
      expect(screen.getByText('from content')).toBeInTheDocument();
    });

    it('falls back to output.rawContent', () => {
      const tool = {
        name: 'Read',
        input: { file_path: '/a.ts' },
        output: { rawContent: 'from raw' },
      };
      render(renderReadTool(tool, undefined, undefined, undefined, undefined, true));
      expect(screen.getByText('from raw')).toBeInTheDocument();
    });

    it('prefers content over rawContent', () => {
      const tool = {
        name: 'Read',
        input: { file_path: '/a.ts' },
        output: { content: 'preferred', rawContent: 'fallback' },
      };
      render(renderReadTool(tool, undefined, undefined, undefined, undefined, true));
      expect(screen.getByText('preferred')).toBeInTheDocument();
    });
  });
});
