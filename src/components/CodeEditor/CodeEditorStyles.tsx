import React from 'react';

interface CodeEditorStylesProps {
  isDarkMode: boolean;
}

const CodeEditorStyles: React.FC<CodeEditorStylesProps> = ({ isDarkMode }) => {
  const styles = `
    /* Light background for full line changes */
    .cm-deletedChunk {
      background-color: ${isDarkMode ? 'rgba(239, 68, 68, 0.15)' : 'rgba(255, 235, 235, 1)'} !important;
      border-left: 3px solid ${isDarkMode ? 'rgba(239, 68, 68, 0.6)' : 'rgb(239, 68, 68)'} !important;
      padding-left: 4px !important;
    }

    .cm-insertedChunk {
      background-color: ${isDarkMode ? 'rgba(34, 197, 94, 0.15)' : 'rgba(230, 255, 237, 1)'} !important;
      border-left: 3px solid ${isDarkMode ? 'rgba(34, 197, 94, 0.6)' : 'rgb(34, 197, 94)'} !important;
      padding-left: 4px !important;
    }

    /* Override linear-gradient underline and use solid darker background for partial changes */
    .cm-editor.cm-merge-b .cm-changedText {
      background: ${isDarkMode ? 'rgba(34, 197, 94, 0.4)' : 'rgba(34, 197, 94, 0.3)'} !important;
      padding-top: 2px !important;
      padding-bottom: 2px !important;
      margin-top: -2px !important;
      margin-bottom: -2px !important;
    }

    .cm-editor .cm-deletedChunk .cm-changedText {
      background: ${isDarkMode ? 'rgba(239, 68, 68, 0.4)' : 'rgba(239, 68, 68, 0.3)'} !important;
      padding-top: 2px !important;
      padding-bottom: 2px !important;
      margin-top: -2px !important;
      margin-bottom: -2px !important;
    }

    /* Minimap gutter styling */
    .cm-gutter.cm-gutter-minimap {
      background-color: ${isDarkMode ? '#1e1e1e' : '#f5f5f5'};
    }

    /* Editor toolbar panel styling */
    .cm-editor-toolbar-panel {
      padding: 8px 12px;
      background-color: ${isDarkMode ? '#1f2937' : '#ffffff'};
      border-bottom: 1px solid ${isDarkMode ? '#374151' : '#e5e7eb'};
      color: ${isDarkMode ? '#d1d5db' : '#374151'};
      font-size: 14px;
    }

    .cm-diff-nav-btn,
    .cm-toolbar-btn {
      padding: 4px;
      background: transparent;
      border: none;
      cursor: pointer;
      border-radius: 4px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: inherit;
      transition: background-color 0.2s;
    }

    .cm-diff-nav-btn:hover,
    .cm-toolbar-btn:hover {
      background-color: ${isDarkMode ? '#374151' : '#f3f4f6'};
    }

    .cm-diff-nav-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  `;

  return <style dangerouslySetInnerHTML={{ __html: styles }} />;
};

export default CodeEditorStyles;
