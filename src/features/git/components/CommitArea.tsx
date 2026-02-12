import { GitCommit, ChevronDown, Check, RefreshCw, Sparkles } from 'lucide-react';
import React from 'react';

import { MicButton } from '../../../components/MicButton.jsx';

interface CommitAreaProps {
  commitMessage?: string;
  isCollapsed?: boolean;
  isCommitting?: boolean;
  isGeneratingMessage?: boolean;
  isMobile?: boolean;
  onCommit?: () => void;
  onCommitMessageChange?: (message: string) => void;
  onGenerateMessage?: () => void;
  onToggleCollapsed?: (collapsed: boolean) => void;
  selectedFiles?: Set<string>;
  textareaRef?: React.RefObject<HTMLTextAreaElement | HTMLDivElement | null>;
}

/**
 * CommitArea Component
 * Handles the commit message input and commit button
 */
const CommitArea: React.FC<CommitAreaProps> = ({
  commitMessage,
  selectedFiles,
  isCommitting,
  isGeneratingMessage,
  isCollapsed,
  isMobile,
  textareaRef,
  onCommitMessageChange,
  onCommit,
  onGenerateMessage,
  onToggleCollapsed,
}) => {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      onCommit?.();
    }
  };

  // Mobile collapsed state
  if (isMobile && isCollapsed) {
    const fileCount = selectedFiles?.size ?? 0;
    return (
      <div className="px-4 py-2 border-b border-gray-200 dark:border-gray-700">
        <button
          onClick={() => onToggleCollapsed?.(false)}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-sm bg-blue-600 text-white rounded-md hover:bg-blue-700"
        >
          <GitCommit className="w-4 h-4" />
          <span>
            Commit {fileCount} file{fileCount !== 1 ? 's' : ''}
          </span>
          <ChevronDown className="w-3 h-3" />
        </button>
      </div>
    );
  }

  const fileCount = selectedFiles?.size ?? 0;
  return (
    <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700">
      {/* Mobile collapse button */}
      {isMobile && (
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium">Commit Changes</span>
          <button
            onClick={() => onToggleCollapsed?.(true)}
            className="p-1 hover:bg-gray-100 dark:hover:bg-gray-800 rounded"
          >
            <ChevronDown className="w-4 h-4 rotate-180" />
          </button>
        </div>
      )}

      <div className="relative">
        <textarea
          ref={textareaRef as React.RefObject<HTMLTextAreaElement>}
          value={commitMessage}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
            onCommitMessageChange?.(e.target.value)
          }
          placeholder="Message (Ctrl+Enter to commit)"
          className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-800 resize-none pr-20"
          rows={3}
          onKeyDown={handleKeyDown}
        />
        <div className="absolute right-2 top-2 flex gap-1">
          <button
            onClick={onGenerateMessage}
            disabled={fileCount === 0 || isGeneratingMessage}
            className="p-1.5 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 disabled:opacity-50 disabled:cursor-not-allowed"
            title="Generate commit message"
          >
            {isGeneratingMessage ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
          </button>
          <div style={{ display: 'none' }}>
            <MicButton
              onTranscript={(transcript: string) => onCommitMessageChange?.(transcript)}
              className="p-1.5"
            />
          </div>
        </div>
      </div>
      <div className="flex items-center justify-between mt-2">
        <span className="text-xs text-gray-500">
          {fileCount} file{fileCount !== 1 ? 's' : ''} selected
        </span>
        <button
          onClick={onCommit}
          disabled={!commitMessage?.trim() || fileCount === 0 || isCommitting}
          className="px-3 py-1 text-sm bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center space-x-1"
        >
          <Check className="w-3 h-3" />
          <span>{isCommitting ? 'Committing...' : 'Commit'}</span>
        </button>
      </div>
    </div>
  );
};

export default CommitArea;
