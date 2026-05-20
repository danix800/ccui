import { BookOpen, Loader2 } from 'lucide-react';
import React, { useCallback, useState } from 'react';

import { useMarkdownReaderOptional } from '@/contexts/MarkdownReaderContext';

interface MarkdownReaderButtonProps {
  /** File path — button only renders for .md/.mdx files */
  filePath: string;
  /** Title shown in the reader overlay */
  title: string;
  /** Synchronous content (for Read/Write tools) */
  content?: string;
  /** Async content fetcher (for Edit tool where file must be re-read) */
  fetchContent?: () => Promise<string>;
  /** Additional CSS classes */
  className?: string;
}

const MD_EXTENSIONS = new Set(['.md', '.mdx']);

function isMarkdownFile(filePath: string): boolean {
  const ext = filePath.toLowerCase().match(/\.[^.]+$/)?.[0] ?? '';
  return MD_EXTENSIONS.has(ext);
}

const MarkdownReaderButton: React.FC<MarkdownReaderButtonProps> = ({
  filePath,
  title,
  content,
  fetchContent,
  className = '',
}) => {
  const ctx = useMarkdownReaderOptional();
  const [loading, setLoading] = useState(false);

  const handleClick = useCallback(
    async (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!ctx) return;

      if (content != null) {
        ctx.openReader(content, title);
        return;
      }

      if (fetchContent) {
        setLoading(true);
        try {
          const fetched = await fetchContent();
          ctx.openReader(fetched, title);
        } finally {
          setLoading(false);
        }
      }
    },
    [content, fetchContent, ctx, title]
  );

  if (!ctx || !isMarkdownFile(filePath)) return null;

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={loading}
      className={`p-1 rounded-md transition-all text-gray-400 hover:text-blue-500 dark:text-gray-500 dark:hover:text-blue-400 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50 ${className}`}
      title="Markdown Preview"
      aria-label="Markdown Preview"
    >
      {loading ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
      ) : (
        <BookOpen className="w-3.5 h-3.5" />
      )}
    </button>
  );
};

export default MarkdownReaderButton;
