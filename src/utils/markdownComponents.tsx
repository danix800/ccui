import React from 'react';

import CodeBlock from '../features/chat/components/CodeBlock';

/**
 * Markdown component props types
 */
interface MarkdownComponentProps {
  children?: React.ReactNode;
  href?: string;
}

/**
 * Markdown components configuration for ReactMarkdown
 */
export const markdownComponents = {
  code: CodeBlock,
  blockquote: ({ children }: MarkdownComponentProps) => (
    <blockquote className="border-l-4 border-gray-300 dark:border-gray-600 pl-4 italic text-gray-600 dark:text-gray-400 my-2">
      {children}
    </blockquote>
  ),
  a: ({ href, children }: MarkdownComponentProps) => (
    <a
      href={href}
      className="text-blue-600 dark:text-blue-400 hover:underline"
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  ),
  p: ({ children }: MarkdownComponentProps) => <div className="mb-2 last:mb-0">{children}</div>,
  // GFM tables
  table: ({ children }: MarkdownComponentProps) => (
    <div className="overflow-x-auto my-2">
      <table className="min-w-full border-collapse border border-gray-200 dark:border-gray-700">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }: MarkdownComponentProps) => (
    <thead className="bg-gray-50 dark:bg-gray-800">{children}</thead>
  ),
  th: ({ children }: MarkdownComponentProps) => (
    <th className="px-3 py-2 text-left text-sm font-semibold border border-gray-200 dark:border-gray-700">
      {children}
    </th>
  ),
  td: ({ children }: MarkdownComponentProps) => (
    <td className="px-3 py-2 align-top text-sm border border-gray-200 dark:border-gray-700">
      {children}
    </td>
  ),
};
