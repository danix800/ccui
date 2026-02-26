import React from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

import { markdownComponents } from '../../../utils/markdownComponents.jsx';

import type { Components } from 'react-markdown';

/**
 * Props interface for DetailsCollapsible component
 */
export interface DetailsCollapsibleProps {
  /** Title to display in the summary */
  title: string;
  /** Content to show when expanded */
  children?: React.ReactNode;
  /** Whether the details are open by default */
  isOpen?: boolean;
  /** Additional CSS classes */
  className?: string;
  /** Whether to render children as markdown */
  useMarkdown?: boolean;
  /** Whether to show character count in title */
  showCharCount?: boolean;
  /** Content for character count (when showCharCount is true) */
  content?: string;
}

/**
 * Reusable collapsible details component with consistent styling
 * @param props - Component props
 * @returns Collapsible details component
 */
const DetailsCollapsible: React.FC<DetailsCollapsibleProps> = ({
  title,
  children,
  isOpen = false,
  className = '',
  useMarkdown = false,
  showCharCount = false,
  content = '',
}) => {
  const displayTitle = showCharCount && content ? `${title} (${content.length} chars)` : title;

  return (
    <details open={isOpen} className={className}>
      <summary className="text-sm text-green-700 dark:text-green-300 cursor-pointer hover:text-green-800 dark:hover:text-green-200 mb-2 flex items-center gap-2">
        <svg
          className="w-4 h-4 transition-transform details-chevron"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
        {displayTitle}
      </summary>
      <div className="mt-2">
        {useMarkdown ? (
          <div className="prose prose-sm max-w-none prose-green dark:prose-invert">
            <ReactMarkdown
              remarkPlugins={[remarkGfm, remarkMath]}
              rehypePlugins={[rehypeKatex]}
              components={markdownComponents as Components}
            >
              {String(content || children || '')}
            </ReactMarkdown>
          </div>
        ) : (
          children
        )}
      </div>
    </details>
  );
};

export default DetailsCollapsible;
