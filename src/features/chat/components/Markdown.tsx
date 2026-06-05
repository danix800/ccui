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
import { extractTextFromChildren } from '@/utils/extractHeadings';

import type { Element } from 'hast';
import type { Components } from 'react-markdown';
import type { PluggableList } from 'unified';

interface MarkdownProps {
  children: string;
  className?: string;
  onNavigateToSession?: (projectPath: string, appSessionId: string) => void;
  /**
   * Optional per-call-site component overrides (e.g. bubble-flavored `<a>`,
   * `<code>`, headings). They are merged on top of the wrapper's defaults so
   * call sites keep their styling while still picking up the session-ref `a`
   * interception below. The session-ref override stays in charge of the `a`
   * element — non-session-ref links are delegated back to the caller's `a`
   * (if provided) so its className/target survive.
   */
  components?: Components;
}

/** URL scheme inserted by `preprocessSessionRefs`; intercepted by the `a` override. */
const SESSION_REF_SCHEME = 'session-ref:';
/** Marker between projectPath and appSessionId inside a session-ref URL. */
const SESSION_REF_SEP = '::';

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
  ({ children, className, onNavigateToSession, components: componentOverrides }) => {
    const content = normalizeInlineCodeFences(
      preprocessSessionRefs(unescapeWithMathProtection(String(children ?? '')))
    );
    const remarkPlugins = useMemo<PluggableList>(() => [remarkGfm, remarkMath], []);
    // Configure KaTeX with strict: false to ignore malformed LaTeX instead of throwing warnings
    const rehypePlugins = useMemo<PluggableList>(() => [[rehypeKatex, { strict: false }]], []);

    const components = useMemo<Components>(() => {
      // Default link renderer used when the caller did not supply their own.
      const defaultLink: NonNullable<Components['a']> = ({ href, children: linkChildren }) => (
        <a
          href={href}
          className="text-blue-600 dark:text-blue-400 hover:underline"
          target="_blank"
          rel="noopener noreferrer"
        >
          {linkChildren}
        </a>
      );
      // Caller-supplied `a` (e.g. bubble-styled white-on-color) takes over for
      // non-session-ref links so callers' className/target survive.
      const callerLink: NonNullable<Components['a']> = componentOverrides?.a ?? defaultLink;

      const sessionRefAware: Components['a'] = (linkProps) => {
        const { href, children: linkChildren } = linkProps as LinkProps;
        if (typeof href === 'string' && href.startsWith(SESSION_REF_SCHEME)) {
          const rest = href.slice(SESSION_REF_SCHEME.length);
          // Use a length-aware separator so the slice offset can't silently
          // drift if SESSION_REF_SEP ever changes (was a magic `2` before).
          const idx = rest.lastIndexOf(`${SESSION_REF_SEP}app-`);
          if (idx !== -1) {
            const projectPath = rest.slice(0, idx);
            const appSessionId = rest.slice(idx + SESSION_REF_SEP.length);
            // react-markdown passes link children as a node array (even for a
            // plain text label). Falling back to `String(children)` produced
            // `[object Object]` whenever the label contained nested markdown
            // (e.g. `**bold**`). Recurse through the React tree instead.
            const title = extractTextFromChildren(linkChildren);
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
        // Non-session-ref → delegate to caller's `a` (or default) so the
        // wrapper does not steal bubble/dialog link styling.
        return React.createElement(callerLink, linkProps);
      };

      return {
        ...markdownComponents,
        ...(componentOverrides ?? {}),
        // session-ref override is applied LAST so it always wins over any
        // caller-supplied `a`, while still delegating non-session-ref links
        // to the caller above.
        a: sessionRefAware,
      };
    }, [onNavigateToSession, componentOverrides]);

    const rendered = (
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        components={components}
        urlTransform={(url) =>
          typeof url === 'string' && url.startsWith(SESSION_REF_SCHEME)
            ? url
            : defaultUrlTransform(url)
        }
      >
        {content}
      </ReactMarkdown>
    );
    // Only wrap in a div when the caller actually supplied a className —
    // otherwise the unconditional wrapper demotes every markdown block to a
    // grandchild of proseRef and breaks the TOC reflow loop in
    // useMessageContentRenderer.tsx (which iterates proseRef.children to
    // apply per-block `margin-right`).
    return className ? <div className={className}>{rendered}</div> : rendered;
  }
);
Markdown.displayName = 'Markdown';

export default Markdown;
