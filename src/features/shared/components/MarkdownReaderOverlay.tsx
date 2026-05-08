// src/features/shared/components/MarkdownReaderOverlay.tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

import CodeBlock from '@/features/chat/components/CodeBlock';
import ReaderTocPanel from '@/features/shared/components/ReaderTocPanel';
import ReaderToolbar, { type ReaderFontSize } from '@/features/shared/components/ReaderToolbar';
import { extractHeadings, extractTextFromChildren, slugify } from '@/utils/extractHeadings';

import type { PluggableList } from 'unified';

interface MarkdownReaderOverlayProps {
  content: string;
  title?: string;
  onClose: () => void;
}

const FONT_CLASS: Record<ReaderFontSize, string> = {
  sm: 'prose-sm',
  base: 'prose-base',
  lg: 'prose-lg',
};

const remarkPlugins: PluggableList = [remarkGfm, remarkMath];
const rehypePlugins: PluggableList = [[rehypeKatex, { strict: false }]];

const MarkdownReaderOverlay: React.FC<MarkdownReaderOverlayProps> = ({
  content,
  title = '',
  onClose,
}) => {
  const [animateIn, setAnimateIn] = useState(false);
  const [fontSize, setFontSize] = useState<ReaderFontSize>('base');
  const [tocVisible, setTocVisible] = useState(true);
  const [copyDone, setCopyDone] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const headings = React.useMemo(() => extractHeadings(content), [content]);
  const hasToc = headings.length >= 2;

  // Reset heading ID counter every render so IDs stay stable across re-renders.
  // The closure-based createHeadingRenderer accumulated counts across renders,
  // causing IDs to drift after state changes (e.g. setAnimateIn).
  const headingIdCountsRef = useRef(new Map<string, number>());
  headingIdCountsRef.current = new Map();

  // If no TOC available, hide it
  useEffect(() => {
    if (!hasToc) setTocVisible(false);
  }, [hasToc]);

  // Cleanup copy timeout on unmount
  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  // Entry animation + auto-focus for keyboard events
  useEffect(() => {
    requestAnimationFrame(() => setAnimateIn(true));
    overlayRef.current?.focus();
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Don't capture if user is typing in an input
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if ((e.target as HTMLElement).isContentEditable) return;

      switch (e.key) {
        case 'Escape':
          e.preventDefault();
          e.stopImmediatePropagation();
          onClose();
          break;
        case '+':
        case '=':
          setFontSize((prev) => {
            const sizes: ReaderFontSize[] = ['sm', 'base', 'lg'];
            const idx = sizes.indexOf(prev);
            return idx < sizes.length - 1 ? sizes[idx + 1] : prev;
          });
          break;
        case '-':
          setFontSize((prev) => {
            const sizes: ReaderFontSize[] = ['sm', 'base', 'lg'];
            const idx = sizes.indexOf(prev);
            return idx > 0 ? sizes[idx - 1] : prev;
          });
          break;
        case 't':
        case 'T':
          if (hasToc) setTocVisible((v) => !v);
          break;
      }
    };

    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [onClose, hasToc]);

  // Copy handler
  const handleCopy = useCallback(() => {
    navigator.clipboard
      .writeText(content)
      .then(() => {
        setCopyDone(true);
        copyTimeoutRef.current = setTimeout(() => setCopyDone(false), 1500);
      })
      .catch(() => {
        // Fallback
        const ta = document.createElement('textarea');
        ta.value = content;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand('copy');
        } catch {
          /* empty */
        }
        document.body.removeChild(ta);
        setCopyDone(true);
        copyTimeoutRef.current = setTimeout(() => setCopyDone(false), 1500);
      });
  }, [content]);

  const renderHeading = useCallback((level: number, children: React.ReactNode) => {
    const text = extractTextFromChildren(children);
    let id = slugify(text);
    const baseId = id.replace(/-\d+$/, '');
    const count = headingIdCountsRef.current.get(baseId) ?? 0;
    if (count > 0) id = `${id}-${count}`;
    headingIdCountsRef.current.set(baseId, count + 1);

    const Tag = `h${level}` as keyof React.JSX.IntrinsicElements;
    return <Tag data-heading-id={id}>{children}</Tag>;
  }, []);

  const markdownComponents = React.useMemo(
    () => ({
      code: CodeBlock as never,
      h1: ({ children }: { children?: React.ReactNode }) => renderHeading(1, children),
      h2: ({ children }: { children?: React.ReactNode }) => renderHeading(2, children),
      h3: ({ children }: { children?: React.ReactNode }) => renderHeading(3, children),
      h4: ({ children }: { children?: React.ReactNode }) => renderHeading(4, children),
      h5: ({ children }: { children?: React.ReactNode }) => renderHeading(5, children),
      h6: ({ children }: { children?: React.ReactNode }) => renderHeading(6, children),
    }),
    [renderHeading]
  );

  const overlay = (
    <div
      ref={overlayRef}
      tabIndex={-1}
      className={`fixed inset-0 z-[9999] bg-white dark:bg-gray-950 flex flex-col transition-opacity duration-200 outline-none ${
        animateIn ? 'opacity-100' : 'opacity-0'
      }`}
    >
      {/* Toolbar */}
      <ReaderToolbar
        title={title}
        charCount={content.length}
        fontSize={fontSize}
        tocVisible={tocVisible}
        hasToc={hasToc}
        onFontSizeChange={setFontSize}
        onTocToggle={() => setTocVisible((v) => !v)}
        onCopy={handleCopy}
        copyDone={copyDone}
        onClose={onClose}
      />

      {/* Body: single scroll container with centered layout */}
      <div ref={contentRef} className="flex-1 overflow-y-auto min-h-0">
        <div className="max-w-6xl mx-auto flex">
          <ReaderTocPanel headings={headings} contentRef={contentRef} visible={tocVisible} />

          <div
            className={`flex-1 min-w-0 transition-transform duration-200 ${
              animateIn ? 'scale-100' : 'scale-[0.98]'
            }`}
          >
            <div className={`max-w-4xl px-8 py-6 prose dark:prose-invert ${FONT_CLASS[fontSize]}`}>
              <ReactMarkdown
                remarkPlugins={remarkPlugins}
                rehypePlugins={rehypePlugins}
                components={markdownComponents}
              >
                {content}
              </ReactMarkdown>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(overlay, document.body);
};

export default React.memo(MarkdownReaderOverlay);
