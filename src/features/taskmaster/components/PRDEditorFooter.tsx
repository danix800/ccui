import React from 'react';

interface PRDEditorFooterProps {
  content?: string;
}

const PRDEditorFooter: React.FC<PRDEditorFooterProps> = ({
  content = '',
}: PRDEditorFooterProps) => {
  return (
    <div className="flex items-center justify-between p-3 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 flex-shrink-0">
      <div className="flex items-center gap-4 text-sm text-gray-600 dark:text-gray-400">
        <span>Lines: {content.split('\n').length}</span>
        <span>Characters: {content.length}</span>
        <span>Words: {content.split(/\s+/).filter((word: string) => word.length > 0).length}</span>
        <span>Format: Markdown</span>
      </div>

      <div className="text-sm text-gray-500 dark:text-gray-400">
        Press Ctrl+S to save • Esc to close
      </div>
    </div>
  );
};

export default PRDEditorFooter;
