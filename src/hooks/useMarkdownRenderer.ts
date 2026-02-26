import { useCallback } from 'react';

interface UseMarkdownRendererReturn {
  renderMarkdown: (markdown: string) => string;
}

export function useMarkdownRenderer(): UseMarkdownRendererReturn {
  // Simple markdown to HTML converter for preview
  const renderMarkdown = useCallback((markdown: string): string => {
    return markdown
      .replace(/^### (.*$)/gim, '<h3>$1</h3>')
      .replace(/^## (.*$)/gim, '<h2>$1</h2>')
      .replace(/^# (.*$)/gim, '<h1>$1</h1>')
      .replace(/\*\*(.*)\*\*/gim, '<strong>$1</strong>')
      .replace(/\*(.*)\*/gim, '<em>$1</em>')
      .replace(/^- (.*$)/gim, '<li>$1</li>')
      .replace(/(<li>.*<\/li>)/gims, '<ul>$1</ul>')
      .replace(/\n\n/gim, '</p><p>')
      .replace(/^(?!<[h|u|l])(.*$)/gim, '<p>$1</p>')
      .replace(/<\/ul>\s*<ul>/gim, '');
  }, []);

  return { renderMarkdown };
}
