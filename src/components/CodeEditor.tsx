import { oneDark } from '@codemirror/theme-one-dark';
import CodeMirror from '@uiw/react-codemirror';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

export interface FileItem {
  name: string;
  path: string;
  projectName: string;
  diffInfo?: {
    old_string?: string;
    new_string?: string;
    oldContent?: string;
    newContent?: string;
  };
}

interface CodeEditorProps {
  file?: FileItem;
  isExpanded?: boolean;
  isSidebar?: boolean;
  onClose?: () => void;
  onToggleExpand?: () => void;
  projectPath?: string;
}

// Import extracted hooks
import CodeEditorFooter from '@/components/CodeEditor/CodeEditorFooter';
import CodeEditorHeader from '@/components/CodeEditor/CodeEditorHeader';
import CodeEditorLoadingSpinner from '@/components/CodeEditor/CodeEditorLoadingSpinner';
import CodeEditorStyles from '@/components/CodeEditor/CodeEditorStyles';
import Markdown from '@/features/chat/components/Markdown';
import {
  useCodeEditorSettings,
  useCodeEditorExtensions,
  useCodeEditorToolbar,
} from '@/hooks/useCodeEditor';
import { useFileContent } from '@/hooks/useFileOperations';
import { useCodeEditorKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { api } from '@/utils/api';
import { createLogger } from '@/utils/logger';

const log = createLogger('CodeEditor');

// Import extracted components

import type { ReactCodeMirrorRef } from '@uiw/react-codemirror';

const CodeEditor: React.FC<CodeEditorProps> = ({
  file,
  onClose,
  projectPath,
  isSidebar = false,
  isExpanded = false,
  onToggleExpand,
}) => {
  const { t } = useTranslation('codeEditor');
  const [saving, setSaving] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);
  const [showDiff, setShowDiff] = useState<boolean>(!!file?.diffInfo);
  const [previewMode, setPreviewMode] = useState<boolean>(false);
  const editorRef = useRef<ReactCodeMirrorRef>(null);

  const isMarkdownFile = /\.(md|markdown|mdx)$/i.test(file?.name ?? '');

  useEffect(() => setPreviewMode(false), [file?.path]);

  // Use extracted hooks
  const { content, setContent, loading } = useFileContent(
    file as
      | {
          name: string;
          path: string;
          projectName: string;
          diffInfo?: { new_string?: string; old_string?: string };
        }
      | undefined,
    projectPath
  );
  const { isDarkMode, wordWrap, minimapEnabled, showLineNumbers, fontSize } =
    useCodeEditorSettings();

  const { getLanguageExtension, getMergeExtensions, getWordWrapExtensions } =
    useCodeEditorExtensions(
      file as { diffInfo?: { old_string: string; new_string: string }; path?: string } | undefined,
      showDiff,
      minimapEnabled,
      isDarkMode
    );

  const editorToolbarPanel = useCodeEditorToolbar(
    file as { diffInfo?: { old_string: string; new_string: string } } | undefined,
    showDiff,
    setShowDiff,
    isSidebar,
    isExpanded,
    onToggleExpand,
    t
  );

  // Context menu for "Copy as @mention"
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    mention: string;
  } | null>(null);

  const handleCopyMention = useCallback(() => {
    if (contextMenu) {
      navigator.clipboard.writeText(contextMenu.mention);
      setContextMenu(null);
    }
  }, [contextMenu]);

  const handleEditorContextMenu = useCallback(
    (event: React.MouseEvent) => {
      if (!file?.path) return;
      const view = editorRef.current?.view;
      if (!view) return;

      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (pos === null) return;

      event.preventDefault();

      const sel = view.state.selection.main;
      let mention: string;
      if (sel.empty) {
        const line = view.state.doc.lineAt(pos);
        mention = `${file.path}:${line.number}`;
      } else {
        const startLine = view.state.doc.lineAt(sel.from).number;
        const endLine = view.state.doc.lineAt(sel.to).number;
        mention =
          startLine === endLine
            ? `${file.path}:${startLine}`
            : `${file.path}:${startLine}-${endLine}`;
      }

      setContextMenu({ x: event.clientX, y: event.clientY, mention });
    },
    [file?.path]
  );

  const handleSave = async (): Promise<void> => {
    if (!file) return;
    setSaving(true);
    try {
      log.debug('saving file', {
        projectName: file.projectName,
        path: file.path,
        contentLength: content?.length,
      });

      const response = await api.saveFile(file.projectName, file.path, content);

      log.debug('save response', {
        status: response.status,
        ok: response.ok,
        contentType: response.headers.get('content-type'),
      });

      if (!response.ok) {
        const contentType = response.headers.get('content-type');
        if (contentType && contentType.includes('application/json')) {
          const errorData = await response.json();
          throw new Error(errorData.error || `Save failed: ${response.status}`);
        } else {
          const textError = await response.text();
          log.error('non-JSON error response', { textError });
          throw new Error(`Save failed: ${response.status} ${response.statusText}`);
        }
      }

      const result = await response.json();
      log.debug('save successful', { result });

      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2000);
    } catch (error: unknown) {
      log.error('error saving file', { err: error });
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      alert(`Error saving file: ${errorMessage}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = async (): Promise<void> => {
    if (!file) return;
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const toggleFullscreen = () => {
    setIsFullscreen(!isFullscreen);
  };

  // Add keyboard shortcuts
  useCodeEditorKeyboardShortcuts(content, handleSave, onClose);

  if (loading) {
    return <CodeEditorLoadingSpinner file={file} isSidebar={isSidebar} isDarkMode={isDarkMode} />;
  }

  return (
    <>
      <CodeEditorStyles isDarkMode={isDarkMode} />
      <div
        className={
          isSidebar
            ? 'w-full h-full flex flex-col'
            : `fixed inset-0 z-40 ${
                // Mobile: native fullscreen, Desktop: modal with backdrop
                'md:bg-black/50 md:flex md:items-center md:justify-center md:p-4'
              } ${isFullscreen ? 'md:p-0' : ''}`
        }
      >
        <div
          className={
            isSidebar
              ? 'bg-background flex flex-col w-full h-full'
              : `bg-background shadow-2xl flex flex-col ${
                  // Mobile: always fullscreen, Desktop: modal sizing
                  'w-full h-full md:rounded-lg md:shadow-2xl' +
                  (isFullscreen
                    ? ' md:w-full md:h-full md:rounded-none'
                    : ' md:w-full md:max-w-6xl md:h-[80vh] md:max-h-[80vh]')
                }`
          }
        >
          {/* Header */}
          <CodeEditorHeader
            file={file}
            handleDownload={handleDownload}
            handleSave={handleSave}
            saving={saving}
            saveSuccess={saveSuccess}
            isSidebar={isSidebar}
            isFullscreen={isFullscreen}
            toggleFullscreen={toggleFullscreen}
            onClose={onClose}
            isMarkdownFile={isMarkdownFile}
            previewMode={previewMode}
            onTogglePreview={() => setPreviewMode((prev) => !prev)}
          />

          {/* Editor */}
          {previewMode && isMarkdownFile ? (
            <div className="flex-1 overflow-y-auto p-6 md:p-8 prose prose-sm dark:prose-invert max-w-none">
              <Markdown>{content}</Markdown>
            </div>
          ) : (
            <div className="flex-1 overflow-hidden" onContextMenu={handleEditorContextMenu}>
              <CodeMirror
                ref={editorRef}
                value={content}
                onChange={setContent}
                extensions={[
                  ...getLanguageExtension(file?.name ?? ''),
                  // Always show the toolbar
                  ...editorToolbarPanel,
                  // Only show diff-related extensions when diff is enabled
                  ...getMergeExtensions(),
                  ...getWordWrapExtensions(wordWrap),
                ]}
                theme={isDarkMode ? oneDark : undefined}
                height="100%"
                style={{
                  fontSize: `${fontSize}px`,
                  height: '100%',
                }}
                basicSetup={{
                  lineNumbers: showLineNumbers,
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
            </div>
          )}

          {/* Footer */}
          <CodeEditorFooter content={content} />
        </div>
      </div>

      {/* Context menu for "Copy as @mention" */}
      {contextMenu && (
        <>
          <div className="fixed inset-0 z-50" onClick={() => setContextMenu(null)} />
          <div
            className="fixed z-50 bg-popover border border-border rounded-md shadow-lg py-1 min-w-[180px]"
            style={{ left: contextMenu.x, top: contextMenu.y }}
          >
            <button
              className="w-full px-3 py-1.5 text-sm text-left hover:bg-accent hover:text-accent-foreground flex items-center gap-2"
              onClick={handleCopyMention}
            >
              {t('copyAsMention', 'Copy as @mention')}
            </button>
          </div>
        </>
      )}
    </>
  );
};

export default CodeEditor;
