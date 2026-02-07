import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { markdownComponents } from '../../../utils/markdownComponents.jsx';

/**
 * Reusable collapsible details component with consistent styling
 * @param {Object} props - Component props
 * @param {string} props.title - Title to display in the summary
 * @param {React.ReactNode} props.children - Content to show when expanded
 * @param {boolean} props.isOpen - Whether the details are open by default
 * @param {string} props.className - Additional CSS classes
 * @param {boolean} props.useMarkdown - Whether to render children as markdown
 * @param {boolean} props.showCharCount - Whether to show character count in title
 * @param {string} props.content - Content for character count (when showCharCount is true)
 * @returns {JSX.Element} Collapsible details component
 */
export default function DetailsCollapsible({
  title,
  children,
  isOpen = false,
  className = '',
  useMarkdown = false,
  showCharCount = false,
  content = ''
}) {
  const displayTitle = showCharCount && content
    ? `${title} (${content.length} chars)`
    : title;

  return (
    <details open={isOpen} className={className}>
      <summary className="text-sm text-green-700 dark:text-green-300 cursor-pointer hover:text-green-800 dark:hover:text-green-200 mb-2 flex items-center gap-2">
        <svg className="w-4 h-4 transition-transform details-chevron" fill="none" stroke="currentColor" viewBox="0 0 24 24">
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
              components={markdownComponents}
            >
              {content || children}
            </ReactMarkdown>
          </div>
        ) : (
          children
        )}
      </div>
    </details>
  );
}