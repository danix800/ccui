/**
 * Markdown.jsx - Markdown component with consistent rendering and normalization
 *
 * Features:
 * - Normalizes inline code fences that mistakenly wrap short code with triple fences
 * - Unescapes special characters while protecting LaTeX formulas
 * - Consistent markdown components for tables, links, blockquotes, etc.
 */

import React, { useMemo } from 'react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

import CodeBlock from '@/features/chat/components/CodeBlock';
import SessionRefBadge from '@/features/chat/components/SessionRefBadge';

import type { Element } from 'hast';
import type { Components } from 'react-markdown';
import type { PluggableList } from 'unified';

interface MarkdownProps {
  children: string;
  className?: string;
  onNavigateToSession?: (projectPath: string, appSessionId: string) => void;
}

interface ChildrenProps {
  children?: React.ReactNode;
}

interface LinkProps {
  href?: string;
  children?: React.ReactNode;
}

type MarkdownComponentProps<Tag extends keyof JSX.IntrinsicElements> =
  JSX.IntrinsicElements[Tag] & {
    node?: Element;
  };

const CodeRenderer: React.FC<MarkdownComponentProps<'code'>> = ({
  node,
  children,
  className,
  ...props
}) => {
  return (
    <CodeBlock
      node={node}
      className={typeof className === 'string' ? className : undefined}
      {...props}
    >
      {children ?? ''}
    </CodeBlock>
  );
};

/**
 * Normalize markdown text where providers mistakenly wrap short inline code with single-line triple fences.
 * Only convert fences that do NOT contain any newline to avoid touching real code blocks.
 */
function normalizeInlineCodeFences(text: string): string {
  if (!text || typeof text !== 'string') return text;
  try {
    // ```code```  -> `code`
    return text.replace(/```\s*([^\n\r]+?)\s*```/g, '`$1`');
  } catch {
    return text;
  }
}

/**
 * Convert `*[title](path::app-id)` segments into `[title](session-ref:path::app-id)`
 * so the leading `*` is consumed (avoiding stray emphasis / list bullets) and the
 * link picks up a custom URL scheme our `a` override can detect.
 */
function preprocessSessionRefs(text: string): string {
  if (!text || typeof text !== 'string') return text;
  return text.replace(
    /\*\[([^\]]+)\]\(([^)]+)::(app-[a-zA-Z0-9-]+)\)/g,
    (_full, title, projectPath, appId) => `[${title}](session-ref:${projectPath}::${appId})`
  );
}

/**
 * Unescape \n, \t, \r while protecting LaTeX formulas ($...$ and $$...$$) from being corrupted
 */
function unescapeWithMathProtection(text: string): string {
  if (!text || typeof text !== 'string') return text;

  const mathBlocks: string[] = [];
  const PLACEHOLDER_PREFIX = '__MATH_BLOCK_';
  const PLACEHOLDER_SUFFIX = '__';

  // Extract and protect math formulas
  let processedText = text.replace(/\$\$([\s\S]*?)\$\$|\$([^$\n]+?)\$/g, (match) => {
    const index = mathBlocks.length;
    mathBlocks.push(match);
    return `${PLACEHOLDER_PREFIX}${index}${PLACEHOLDER_SUFFIX}`;
  });

  // Process escape sequences on non-math content
  processedText = processedText.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\r/g, '\r');

  // Restore math formulas
  processedText = processedText.replace(
    new RegExp(`${PLACEHOLDER_PREFIX}(\\d+)${PLACEHOLDER_SUFFIX}`, 'g'),
    (_match, index) => {
      return mathBlocks[parseInt(index)];
    }
  );

  return processedText;
}

// Common markdown components to ensure consistent rendering (tables, inline code, links, etc.)
const markdownComponents: Components = {
  code: CodeRenderer,
  blockquote: ({ children }: ChildrenProps) => (
    <blockquote className="border-l-4 border-gray-300 dark:border-gray-600 pl-4 italic text-gray-600 dark:text-gray-400 my-2">
      {children}
    </blockquote>
  ),
  a: ({ href, children }: LinkProps) => (
    <a
      href={href}
      className="text-blue-600 dark:text-blue-400 hover:underline"
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  ),
  p: ({ children }: ChildrenProps) => <div className="mb-2 last:mb-0">{children}</div>,
  // GFM tables
  table: ({ children }: ChildrenProps) => (
    <div className="overflow-x-auto my-2">
      <table className="min-w-full border-collapse border border-gray-200 dark:border-gray-700">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }: ChildrenProps) => (
    <thead className="bg-gray-50 dark:bg-gray-800">{children}</thead>
  ),
  th: ({ children }: ChildrenProps) => (
    <th className="px-3 py-2 text-left text-sm font-semibold border border-gray-200 dark:border-gray-700">
      {children}
    </th>
  ),
  td: ({ children }: ChildrenProps) => (
    <td className="px-3 py-2 align-top text-sm border border-gray-200 dark:border-gray-700">
      {children}
    </td>
  ),
};

/**
 * Small wrapper to keep markdown behavior consistent in one place
 */
const Markdown: React.FC<MarkdownProps> = React.memo(
  ({ children, className, onNavigateToSession }) => {
    const content = normalizeInlineCodeFences(
      preprocessSessionRefs(unescapeWithMathProtection(String(children ?? '')))
    );
    const remarkPlugins = useMemo<PluggableList>(() => [remarkGfm, remarkMath], []);
    // Configure KaTeX with strict: false to ignore malformed LaTeX instead of throwing warnings
    const rehypePlugins = useMemo<PluggableList>(() => [[rehypeKatex, { strict: false }]], []);

    const components = useMemo<Components>(
      () => ({
        ...markdownComponents,
        a: ({ href, children: linkChildren }: LinkProps) => {
          if (typeof href === 'string' && href.startsWith('session-ref:')) {
            const rest = href.slice('session-ref:'.length);
            const idx = rest.lastIndexOf('::app-');
            if (idx !== -1) {
              const projectPath = rest.slice(0, idx);
              const appSessionId = rest.slice(idx + 2);
              const title =
                typeof linkChildren === 'string' ? linkChildren : String(linkChildren ?? '');
              return (
                <SessionRefBadge
                  title={title}
                  projectPath={projectPath}
                  appSessionId={appSessionId}
                  onNavigate={onNavigateToSession}
                />
              );
            }
          }
          return (
            <a
              href={href}
              className="text-blue-600 dark:text-blue-400 hover:underline"
              target="_blank"
              rel="noopener noreferrer"
            >
              {linkChildren}
            </a>
          );
        },
      }),
      [onNavigateToSession]
    );

    return (
      <div className={className}>
        <ReactMarkdown
          remarkPlugins={remarkPlugins}
          rehypePlugins={rehypePlugins}
          components={components}
          urlTransform={(url) =>
            typeof url === 'string' && url.startsWith('session-ref:')
              ? url
              : defaultUrlTransform(url)
          }
        >
          {content}
        </ReactMarkdown>
      </div>
    );
  }
);
Markdown.displayName = 'Markdown';

export default Markdown;
