import { BookOpen, Loader2 } from 'lucide-react';
import React, { useCallback, useState } from 'react';

import { useMarkdownReaderOptional } from '@/contexts/MarkdownReaderContext';
import { authenticatedFetch } from '@/utils/api';

interface MarkdownReaderButtonProps {
  /** File path — button only renders for .md/.mdx files */
  filePath: string;
  /** Title shown in the reader overlay */
  title: string;
  /** Project name for /api/read-file */
  projectName: string;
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
  projectName,
  className = '',
}) => {
  const ctx = useMarkdownReaderOptional();
  const [loading, setLoading] = useState(false);

  const handleClick = useCallback(
    async (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!ctx) return;

      setLoading(true);
      try {
        const response = await authenticatedFetch(
          `/api/read-file?project=${encodeURIComponent(projectName)}&file=${encodeURIComponent(filePath)}`
        );
        const data = await response.json();
        ctx.openReader(data.content || '', title);
      } finally {
        setLoading(false);
      }
    },
    [ctx, projectName, filePath, title]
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
