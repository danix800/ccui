// src/features/shared/components/ReaderToolbar.tsx
import React from 'react';

export type ReaderFontSize = 'sm' | 'base' | 'lg';

interface ReaderToolbarProps {
  title: string;
  charCount: number;
  fontSize: ReaderFontSize;
  tocVisible: boolean;
  hasToc: boolean;
  onFontSizeChange: (size: ReaderFontSize) => void;
  onTocToggle: () => void;
  onCopy: () => void;
  copyDone: boolean;
  onClose: () => void;
}

const FONT_SIZES: ReaderFontSize[] = ['sm', 'base', 'lg'];

const ReaderToolbar: React.FC<ReaderToolbarProps> = ({
  title,
  charCount,
  fontSize,
  tocVisible,
  hasToc,
  onFontSizeChange,
  onTocToggle,
  onCopy,
  copyDone,
  onClose,
}) => {
  const fontIdx = FONT_SIZES.indexOf(fontSize);

  const decrease = () => {
    if (fontIdx > 0) onFontSizeChange(FONT_SIZES[fontIdx - 1]);
  };
  const increase = () => {
    if (fontIdx < FONT_SIZES.length - 1) onFontSizeChange(FONT_SIZES[fontIdx + 1]);
  };

  return (
    <div className="flex items-center justify-between px-6 py-3 border-b border-gray-200 dark:border-gray-800 bg-white/80 dark:bg-gray-950/80 backdrop-blur-sm">
      {/* Left: title + char count */}
      <div className="flex items-center gap-3 min-w-0">
        <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-200 truncate">
          {title || 'Reader'}
        </h2>
        {charCount > 0 && (
          <span className="flex-shrink-0 text-xs text-gray-400 dark:text-gray-500 bg-gray-100 dark:bg-gray-800 px-2 py-0.5 rounded-full">
            {charCount.toLocaleString()} chars
          </span>
        )}
      </div>

      {/* Right: action buttons */}
      <div className="flex items-center gap-1">
        {/* TOC toggle */}
        {hasToc && (
          <button
            type="button"
            onClick={onTocToggle}
            className={`p-2 rounded-md transition-colors ${
              tocVisible
                ? 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50'
                : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
            }`}
            title="Toggle TOC (T)"
          >
            {/* List icon */}
            <svg
              className="w-4 h-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="8" y1="6" x2="21" y2="6" />
              <line x1="8" y1="12" x2="21" y2="12" />
              <line x1="8" y1="18" x2="21" y2="18" />
              <line x1="3" y1="6" x2="3.01" y2="6" />
              <line x1="3" y1="12" x2="3.01" y2="12" />
              <line x1="3" y1="18" x2="3.01" y2="18" />
            </svg>
          </button>
        )}

        {/* Font decrease */}
        <button
          type="button"
          onClick={decrease}
          disabled={fontIdx === 0}
          className="p-2 rounded-md text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors disabled:opacity-30"
          title="Decrease font size (-)"
        >
          <svg
            className="w-4 h-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </button>

        {/* Font increase */}
        <button
          type="button"
          onClick={increase}
          disabled={fontIdx === FONT_SIZES.length - 1}
          className="p-2 rounded-md text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors disabled:opacity-30"
          title="Increase font size (+)"
        >
          <svg
            className="w-4 h-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </button>

        {/* Copy */}
        <button
          type="button"
          onClick={onCopy}
          className="p-2 rounded-md text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          title="Copy Markdown"
        >
          {copyDone ? (
            <svg className="w-4 h-4 text-green-500" viewBox="0 0 20 20" fill="currentColor">
              <path
                fillRule="evenodd"
                d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                clipRule="evenodd"
              />
            </svg>
          ) : (
            <svg
              className="w-4 h-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
              <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
            </svg>
          )}
        </button>

        {/* Divider */}
        <div className="w-px h-5 bg-gray-200 dark:bg-gray-700 mx-1" />

        {/* Close */}
        <button
          type="button"
          onClick={onClose}
          className="p-2 rounded-md text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          title="Close (Esc)"
        >
          <svg
            className="w-4 h-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
    </div>
  );
};

export default React.memo(ReaderToolbar);
