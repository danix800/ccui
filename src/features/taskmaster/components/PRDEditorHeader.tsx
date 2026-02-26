import { X, Save, Download, Maximize2, Minimize2, Eye, FileText, Sparkles } from 'lucide-react';
import React from 'react';

import { cn } from '../../../utils/twUtils';

interface PRDEditorHeaderProps {
  content: string;
  fileName?: string;
  handleDownload?: () => void;
  handleGenerateTasks?: () => void;
  handleSave?: () => void;
  isDarkMode?: boolean;
  isFullscreen?: boolean;
  isNewFile?: boolean;
  onClose?: () => void;
  previewMode?: boolean;
  saveSuccess?: boolean;
  setFileName: React.Dispatch<React.SetStateAction<string>>;
  setIsDarkMode: React.Dispatch<React.SetStateAction<boolean>>;
  setPreviewMode: React.Dispatch<React.SetStateAction<boolean>>;
  setWordWrap: React.Dispatch<React.SetStateAction<boolean>>;
  toggleFullscreen?: () => void;
  wordWrap?: boolean;
}

const PRDEditorHeader: React.FC<PRDEditorHeaderProps> = ({
  fileName,
  setFileName,
  isNewFile,
  previewMode,
  setPreviewMode,
  wordWrap,
  setWordWrap,
  isDarkMode,
  setIsDarkMode,
  handleDownload,
  handleGenerateTasks,
  content,
  handleSave,
  saveSuccess,
  isFullscreen,
  toggleFullscreen,
  onClose,
}: PRDEditorHeaderProps) => {
  return (
    <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700 flex-shrink-0 min-w-0">
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div className="w-8 h-8 bg-purple-600 rounded flex items-center justify-center flex-shrink-0">
          <FileText className="w-4 h-4 text-white" />
        </div>
        <div className="min-w-0 flex-1">
          {/* Mobile: Stack filename and tags vertically for more space */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
            {/* Filename input row - full width on mobile */}
            <div className="flex items-center gap-1 min-w-0 flex-1">
              <div className="flex items-center min-w-0 flex-1 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-md px-3 py-2 focus-within:ring-2 focus-within:ring-purple-500 focus-within:border-purple-500 dark:focus-within:ring-purple-400 dark:focus-within:border-purple-400">
                <input
                  type="text"
                  value={fileName}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                    // Remove invalid filename characters
                    const sanitizedValue = e.target.value.replace(/[<>:"/\\|?*]/g, '');
                    setFileName(sanitizedValue);
                  }}
                  className="font-medium text-gray-900 dark:text-white bg-transparent border-none outline-none min-w-0 flex-1 text-base sm:text-sm placeholder-gray-400 dark:placeholder-gray-500"
                  placeholder="Enter PRD filename"
                  maxLength={100}
                />
                <span className="text-sm sm:text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap ml-1">
                  .txt
                </span>
              </div>
              <button
                onClick={() => {
                  const element = document.querySelector('input[placeholder="Enter PRD filename"]');
                  if (element) {
                    (element as HTMLElement).focus();
                  }
                }}
                className="p-1 text-gray-400 hover:text-purple-600 dark:hover:text-purple-400 transition-colors"
                title="Click to edit filename"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                  />
                </svg>
              </button>
            </div>

            {/* Tags row - moves to second line on mobile for more filename space */}
            <div className="flex items-center gap-2 flex-shrink-0">
              <span className="text-xs bg-purple-100 dark:bg-purple-900 text-purple-600 dark:text-purple-300 px-2 py-1 rounded whitespace-nowrap">
                📋 PRD
              </span>
              {isNewFile && (
                <span className="text-xs bg-green-100 dark:bg-green-900 text-green-600 dark:text-green-300 px-2 py-1 rounded whitespace-nowrap">
                  ✨ New
                </span>
              )}
            </div>
          </div>

          {/* Description - smaller on mobile */}
          <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 truncate mt-1">
            Product Requirements Document
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1 md:gap-2 flex-shrink-0">
        <button
          onClick={() => setPreviewMode(!previewMode)}
          className={cn(
            'p-2 md:p-2 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800',
            'min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 flex items-center justify-center',
            previewMode
              ? 'text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-900'
              : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
          )}
          title={previewMode ? 'Switch to edit mode' : 'Preview markdown'}
        >
          <Eye className="w-5 h-5 md:w-4 md:h-4" />
        </button>

        <button
          onClick={() => setWordWrap(!wordWrap)}
          className={cn(
            'p-2 md:p-2 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800',
            'min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 flex items-center justify-center',
            wordWrap
              ? 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900'
              : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
          )}
          title={wordWrap ? 'Disable word wrap' : 'Enable word wrap'}
        >
          <span className="text-sm md:text-xs font-mono font-bold">↵</span>
        </button>

        <button
          onClick={() => setIsDarkMode(!isDarkMode)}
          className="p-2 md:p-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 flex items-center justify-center"
          title="Toggle theme"
        >
          <span className="text-lg md:text-base">{isDarkMode ? '☀️' : '🌙'}</span>
        </button>

        <button
          onClick={handleDownload}
          className="p-2 md:p-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 flex items-center justify-center"
          title="Download PRD"
        >
          <Download className="w-5 h-5 md:w-4 md:h-4" />
        </button>

        <button
          onClick={handleGenerateTasks}
          disabled={!content.trim()}
          className={cn(
            'px-3 py-2 rounded-md disabled:opacity-50 flex items-center gap-2 transition-colors text-sm font-medium',
            'bg-purple-600 hover:bg-purple-700 text-white',
            'min-h-[44px] md:min-h-0'
          )}
          title="Generate tasks from PRD content"
        >
          <Sparkles className="w-4 h-4" />
          <span className="hidden md:inline">Generate Tasks</span>
        </button>

        <button
          onClick={handleSave}
          className={cn(
            'px-3 py-2 text-white rounded-md flex items-center gap-2 transition-colors',
            'min-h-[44px] md:min-h-0',
            saveSuccess ? 'bg-green-600 hover:bg-green-700' : 'bg-purple-600 hover:bg-purple-700'
          )}
        >
          {saveSuccess ? (
            <>
              <svg
                className="w-5 h-5 md:w-4 md:h-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M5 13l4 4L19 7"
                />
              </svg>
              <span className="hidden sm:inline">Saved!</span>
            </>
          ) : (
            <>
              <Save className="w-5 h-5 md:w-4 md:h-4" />
              <span className="hidden sm:inline">Save PRD</span>
            </>
          )}
        </button>

        <button
          onClick={toggleFullscreen}
          className="hidden md:flex p-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 items-center justify-center"
          title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>

        <button
          onClick={onClose}
          className="p-2 md:p-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 flex items-center justify-center"
          title="Close"
        >
          <X className="w-6 h-6 md:w-4 md:h-4" />
        </button>
      </div>
    </div>
  );
};

export default PRDEditorHeader;
