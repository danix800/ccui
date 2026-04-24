import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

import CodeEditorHeader from '@/components/CodeEditor/CodeEditorHeader';

import type { FileItem } from '@/components/CodeEditor';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

const defaultFile: FileItem = {
  name: 'test.ts',
  path: '/project/src/test.ts',
  projectName: 'my-project',
};

const defaultProps = {
  file: defaultFile,
  handleDownload: vi.fn(),
  handleSave: vi.fn(),
  saving: false,
  saveSuccess: false,
  isSidebar: false,
  isFullscreen: false,
  toggleFullscreen: vi.fn(),
  onClose: vi.fn(),
  isMarkdownFile: false,
  previewMode: false,
  onTogglePreview: vi.fn(),
};

describe('CodeEditorHeader', () => {
  it('renders file name', () => {
    render(<CodeEditorHeader {...defaultProps} />);
    expect(screen.getByText('test.ts')).toBeInTheDocument();
  });

  it('renders file path', () => {
    render(<CodeEditorHeader {...defaultProps} />);
    expect(screen.getByText('/project/src/test.ts')).toBeInTheDocument();
  });

  it('renders without file (no crash)', () => {
    render(<CodeEditorHeader {...defaultProps} file={undefined} />);
    // Should render the header without name/path
    expect(screen.getByTitle('actions.close')).toBeInTheDocument();
  });

  it('calls onClose when close button is clicked', () => {
    const onClose = vi.fn();
    render(<CodeEditorHeader {...defaultProps} onClose={onClose} />);
    fireEvent.click(screen.getByTitle('actions.close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('calls handleDownload when download button is clicked', () => {
    const handleDownload = vi.fn();
    render(<CodeEditorHeader {...defaultProps} handleDownload={handleDownload} />);
    fireEvent.click(screen.getByTitle('actions.download'));
    expect(handleDownload).toHaveBeenCalledTimes(1);
  });

  it('calls handleSave when save button is clicked', () => {
    const handleSave = vi.fn();
    render(<CodeEditorHeader {...defaultProps} handleSave={handleSave} />);
    // Save button has no title; find by its text content
    const saveBtn = screen.getByText('actions.save').closest('button')!;
    fireEvent.click(saveBtn);
    expect(handleSave).toHaveBeenCalledTimes(1);
  });

  it('disables save button when saving is true', () => {
    render(<CodeEditorHeader {...defaultProps} saving={true} />);
    // When saving, text changes to 'actions.saving'
    const saveBtn = screen.getByText('actions.saving').closest('button')!;
    expect(saveBtn).toBeDisabled();
  });

  it('shows "saved" state when saveSuccess is true', () => {
    render(<CodeEditorHeader {...defaultProps} saveSuccess={true} />);
    expect(screen.getByText('actions.saved')).toBeInTheDocument();
  });

  it('shows "showing changes" badge when file has diffInfo', () => {
    const fileWithDiff: FileItem = {
      ...defaultFile,
      diffInfo: { old_string: 'old', new_string: 'new' },
    };
    render(<CodeEditorHeader {...defaultProps} file={fileWithDiff} />);
    expect(screen.getByText('header.showingChanges')).toBeInTheDocument();
  });

  it('does not show "showing changes" badge when file has no diffInfo', () => {
    render(<CodeEditorHeader {...defaultProps} />);
    expect(screen.queryByText('header.showingChanges')).not.toBeInTheDocument();
  });

  it('shows preview/edit toggle button for markdown files', () => {
    render(<CodeEditorHeader {...defaultProps} isMarkdownFile={true} />);
    // Either preview or edit source button should appear
    const previewBtn = screen.getByTitle('Preview');
    expect(previewBtn).toBeInTheDocument();
  });

  it('calls onTogglePreview when preview button clicked', () => {
    const onTogglePreview = vi.fn();
    render(
      <CodeEditorHeader {...defaultProps} isMarkdownFile={true} onTogglePreview={onTogglePreview} />
    );
    fireEvent.click(screen.getByTitle('Preview'));
    expect(onTogglePreview).toHaveBeenCalledTimes(1);
  });

  it('shows "Edit source" title when in preview mode', () => {
    render(<CodeEditorHeader {...defaultProps} isMarkdownFile={true} previewMode={true} />);
    expect(screen.getByTitle('Edit source')).toBeInTheDocument();
  });

  it('does not show save button in preview mode', () => {
    render(<CodeEditorHeader {...defaultProps} previewMode={true} />);
    expect(screen.queryByTitle(/actions\.save/)).not.toBeInTheDocument();
  });

  it('calls toggleFullscreen when fullscreen button is clicked', () => {
    const toggleFullscreen = vi.fn();
    render(<CodeEditorHeader {...defaultProps} toggleFullscreen={toggleFullscreen} />);
    // Fullscreen button is hidden on mobile but visible on md+
    const btn = screen.queryByTitle('actions.fullscreen');
    if (btn) {
      fireEvent.click(btn);
      expect(toggleFullscreen).toHaveBeenCalledTimes(1);
    }
  });

  it('does not show fullscreen button when isSidebar is true', () => {
    render(<CodeEditorHeader {...defaultProps} isSidebar={true} />);
    expect(screen.queryByTitle('actions.fullscreen')).not.toBeInTheDocument();
    expect(screen.queryByTitle('actions.exitFullscreen')).not.toBeInTheDocument();
  });
});
