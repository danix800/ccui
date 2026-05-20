import { BookOpen } from 'lucide-react';
import React, { useCallback } from 'react';

import { isMarkdownFile, stripLineNumbers } from '@/components/shared/markdownReaderUtils';
import { useMarkdownReaderOptional } from '@/contexts/MarkdownReaderContext';

interface MarkdownReaderButtonProps {
  /** File path — button only renders for .md/.mdx files */
  filePath: string;
  /** Title shown in the reader overlay */
  title: string;
  /** Raw content to display (may contain cat-n line number prefixes) */
  content: string;
  /** Additional CSS classes */
  className?: string;
}

const MarkdownReaderButton: React.FC<MarkdownReaderButtonProps> = ({
  filePath,
  title,
  content,
  className = '',
}) => {
  const ctx = useMarkdownReaderOptional();

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!ctx) return;
      ctx.openReader(stripLineNumbers(content), title);
    },
    [ctx, content, title]
  );

  if (!ctx || !isMarkdownFile(filePath)) return null;

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`p-1 rounded-md transition-all text-gray-400 hover:text-blue-500 dark:text-gray-500 dark:hover:text-blue-400 hover:bg-gray-100 dark:hover:bg-gray-800 ${className}`}
      title="Markdown Preview"
      aria-label="Markdown Preview"
    >
      <BookOpen className="w-3.5 h-3.5" />
    </button>
  );
};

export default MarkdownReaderButton;
