import { markdown } from '@codemirror/lang-markdown';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView } from '@codemirror/view';
import CodeMirror from '@uiw/react-codemirror';
import React, { useState, useRef } from 'react';

import OverwriteConfirmModal from '@/components/OverwriteConfirmModal';
import GenerateTasksModal from '@/features/taskmaster/components/GenerateTasksModal';
import PRDEditorFooter from '@/features/taskmaster/components/PRDEditorFooter';
import PRDEditorHeader from '@/features/taskmaster/components/PRDEditorHeader';
import { usePRDEditor, usePRDFileOperations } from '@/features/taskmaster/hooks/usePRDOperations';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useMarkdownRenderer } from '@/hooks/useMarkdownRenderer';
import { cn } from '@/utils/twUtils';

import type { PRDFile } from '@/features/taskmaster/types';
import type { ProjectViewModel } from '@shared/models';
import type { ReactCodeMirrorRef } from '@uiw/react-codemirror';
import type { LegacyRef } from 'react';

interface PRDEditorProps {
  // Add project object
  initialContent?: string;
  file: PRDFile;
  isNewFile?: boolean;
  onClose?: () => void;
  onSave?: () => void;
  project?: ProjectViewModel;
  projectPath?: string;
}

const PRDEditor: React.FC<PRDEditorProps> = ({
  file,
  onClose,
  projectPath,
  project, // Add project object
  initialContent = '',
  isNewFile = false,
  onSave,
}: PRDEditorProps) => {
  // UI state
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(true);
  const [previewMode, setPreviewMode] = useState<boolean>(false);
  const [wordWrap, setWordWrap] = useState<boolean>(true); // Default to true for markdown
  const [showGenerateModal, setShowGenerateModal] = useState<boolean>(false);

  const editorRef = useRef<HTMLDivElement>(null);

  // Custom hooks
  const { content, setContent, loading, fileName, setFileName, existingPRDs, setExistingPRDs } =
    usePRDEditor({ file, projectPath, project, initialContent, isNewFile });

  const {
    saveSuccess,
    showOverwriteConfirm,
    setShowOverwriteConfirm,
    handleSave: performSave,
    handleDownload,
    handleConfirmOverwrite,
  } = usePRDFileOperations({ project, file, onSave, existingPRDs, setExistingPRDs });

  const { renderMarkdown } = useMarkdownRenderer();

  // Wrapper for save that passes content and fileName
  const handleSave = async (): Promise<void> => {
    performSave(content, fileName);
  };

  // Hook for keyboard shortcuts
  useKeyboardShortcuts({ handleSave, onClose, content });

  const handleGenerateTasks = async (): Promise<void> => {
    if (!content.trim()) {
      alert('Please add content to the PRD before generating tasks.');
      return;
    }
    setShowGenerateModal(true);
  };

  const toggleFullscreen = () => {
    setIsFullscreen(!isFullscreen);
  };

  if (loading) {
    return (
      <div className="fixed inset-0 z-[200] md:bg-black/50 md:flex md:items-center md:justify-center">
        <div className="w-full h-full md:rounded-lg md:w-auto md:h-auto p-8 flex items-center justify-center bg-white dark:bg-gray-900">
          <div className="flex items-center gap-3">
            <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600"></div>
            <span className="text-gray-900 dark:text-white">Loading PRD...</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`fixed inset-0 z-[200] ${'md:bg-black/50 md:flex md:items-center md:justify-center md:p-4'} ${isFullscreen ? 'md:p-0' : ''}`}
    >
      <div
        className={cn(
          'bg-white dark:bg-gray-900 shadow-2xl flex flex-col',
          'w-full h-full md:rounded-lg md:shadow-2xl',
          isFullscreen
            ? 'md:w-full md:h-full md:rounded-none'
            : 'md:w-full md:max-w-6xl md:h-[85vh] md:max-h-[85vh]'
        )}
      >
        {/* Header */}
        <PRDEditorHeader
          fileName={fileName}
          setFileName={setFileName}
          isNewFile={isNewFile}
          previewMode={previewMode}
          setPreviewMode={setPreviewMode}
          wordWrap={wordWrap}
          setWordWrap={setWordWrap}
          isDarkMode={isDarkMode}
          setIsDarkMode={setIsDarkMode}
          handleDownload={() => handleDownload(content, fileName)}
          handleGenerateTasks={handleGenerateTasks}
          content={content}
          handleSave={handleSave}
          saveSuccess={saveSuccess}
          isFullscreen={isFullscreen}
          toggleFullscreen={toggleFullscreen}
          onClose={onClose}
        />

        {/* Editor/Preview Content */}
        <div className="flex-1 overflow-hidden">
          {previewMode ? (
            <div className="h-full overflow-y-auto p-6 prose prose-gray dark:prose-invert max-w-none">
              <div
                className="markdown-preview"
                dangerouslySetInnerHTML={{ __html: renderMarkdown(content) }}
              />
            </div>
          ) : (
            <CodeMirror
              ref={editorRef as LegacyRef<ReactCodeMirrorRef>}
              value={content}
              onChange={setContent}
              extensions={[markdown(), ...(wordWrap ? [EditorView.lineWrapping] : [])]}
              theme={isDarkMode ? oneDark : undefined}
              height="100%"
              style={{
                fontSize: '14px',
                height: '100%',
              }}
              basicSetup={{
                lineNumbers: true,
                foldGutter: true,
                dropCursor: false,
                allowMultipleSelections: false,
                indentOnInput: true,
                bracketMatching: true,
                closeBrackets: true,
                autocompletion: true,
                highlightSelectionMatches: true,
                searchKeymap: true,
              }}
            />
          )}
        </div>

        {/* Footer */}
        <PRDEditorFooter content={content} />
      </div>

      {/* Generate Tasks Modal */}
      <GenerateTasksModal
        show={showGenerateModal}
        onClose={() => setShowGenerateModal(false)}
        fileName={fileName}
      />

      {/* Overwrite Confirmation Modal */}
      <OverwriteConfirmModal
        show={showOverwriteConfirm}
        fileName={fileName}
        onCancel={() => setShowOverwriteConfirm(false)}
        onConfirm={() => handleConfirmOverwrite(content, fileName)}
      />
    </div>
  );
};

export default PRDEditor;
