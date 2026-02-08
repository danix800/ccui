import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { markdownComponents } from '../../../utils/markdownComponents.jsx';

interface ParameterDisplayProps {
  className?: string;
  content?: any;
  excludeKeys?: string;
  parameters?: any[];
  show?: boolean;
  toolInput?: any;
}

/**
 * Component for displaying raw tool parameters
 * @param {Object} props - Component props
 * @param {string} props.toolInput - Raw tool input string
 * @param {boolean} props.show - Whether to show the parameters
 * @returns {JSX.Element|null} Parameter display
 */
export function RawParameterDisplay({ toolInput, show }) {
  if (!show) return null;

  return (
    <pre className="mt-3 text-xs bg-gray-50 dark:bg-gray-800/50 border border-gray-200/60 dark:border-gray-700/60 p-3 rounded-lg whitespace-pre-wrap break-words overflow-hidden text-gray-700 dark:text-gray-300 font-mono">
      {toolInput}
    </pre>
  );
}

/**
 * Component for displaying parsed JSON parameters in a structured way
 * @param {Object} props - Component props
 * @param {Object} props.parameters - Parsed parameters object
 * @param {Array} props.excludeKeys - Keys to exclude from display
 * @returns {JSX.Element} Structured parameter display
 */
export function StructuredParameterDisplay({ parameters, excludeKeys = [] }) {
  const filteredParams = Object.entries(parameters || {})
    .filter(([key]) => !excludeKeys.includes(key))
    .reduce((acc, [key, value]) => ({ ...acc, [key]: value }), {});

  if (Object.keys(filteredParams).length === 0) return null;

  return (
    <div className="mt-3 text-xs bg-gray-50 dark:bg-gray-800/50 border border-gray-200/60 dark:border-gray-700/60 p-3 rounded-lg">
      <div className="font-medium text-gray-700 dark:text-gray-300 mb-2">Parameters:</div>
      {Object.entries(filteredParams).map(([key, value]) => (
        <div key={key} className="mb-1">
          <span className="text-blue-600 dark:text-blue-400 font-mono">{key}:</span>
          <span className="text-gray-700 dark:text-gray-300 ml-2">
            {typeof value === 'string' ? value : JSON.stringify(value)}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * Component for displaying markdown content with consistent styling
 * @param {Object} props - Component props
 * @param {string} props.content - Markdown content to render
 * @param {string} props.className - Additional CSS classes
 * @returns {JSX.Element} Markdown display
 */
export function MarkdownDisplay({ content, className = '' }) {
  // Ensure content is a string and replace escaped newlines with actual newlines
  const processedContent = String(content || '').replace(/\\n/g, '\n');

  return (
    <div className={`prose prose-sm max-w-none dark:prose-invert ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={markdownComponents}
      >
        {processedContent}
      </ReactMarkdown>
    </div>
  );
}