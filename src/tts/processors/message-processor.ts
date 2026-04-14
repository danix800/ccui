// src/tts/processors/message-processor.ts
import type { TextSegment, TextProcessorStrategy } from '@/tts/types';

/**
 * Markdown message → speakable text segments.
 *
 * Strategy: "朗读文本+简短描述"
 * - Normal text: keep as-is (strip inline formatting)
 * - Code blocks: → "代码块已跳过"
 * - Tables: → "表格已跳过"
 * - Images: → "图片已跳过"
 * - Links: keep link text, drop URL
 * - Headings: keep text, type='heading'
 * - List items: keep text, type='list-item'
 */

const MAX_SEGMENT_LENGTH = 200;

/** Split a long string into chunks ≤ maxLen, breaking at sentence boundaries. */
function splitLongText(text: string, maxLen: number): string[] {
  if (text.length <= maxLen) return [text];

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > maxLen) {
    // Try to break at Chinese/English sentence boundaries
    let breakIdx = -1;
    for (const sep of ['。', '！', '？', '. ', '! ', '? ', '；', '; ', '\n']) {
      const idx = remaining.lastIndexOf(sep, maxLen);
      if (idx > 0) {
        breakIdx = idx + sep.length;
        break;
      }
    }
    if (breakIdx <= 0) {
      // Fallback: break at comma or space
      for (const sep of ['，', ', ', ' ']) {
        const idx = remaining.lastIndexOf(sep, maxLen);
        if (idx > 0) {
          breakIdx = idx + sep.length;
          break;
        }
      }
    }
    if (breakIdx <= 0) {
      breakIdx = maxLen; // Hard break
    }
    chunks.push(remaining.slice(0, breakIdx).trim());
    remaining = remaining.slice(breakIdx).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

/** Strip inline Markdown formatting: bold, italic, strikethrough, inline code. */
function stripInlineFormatting(text: string): string {
  return (
    text
      // Bold + italic: ***text*** or ___text___
      .replace(/(\*{3}|_{3})(.+?)\1/g, '$2')
      // Bold: **text** or __text__
      .replace(/(\*{2}|_{2})(.+?)\1/g, '$2')
      // Italic: *text* or _text_
      .replace(/(\*|_)(.+?)\1/g, '$2')
      // Strikethrough: ~~text~~
      .replace(/~~(.+?)~~/g, '$1')
      // Inline code: `text`
      .replace(/`([^`]+)`/g, '$1')
      // Links: [text](url)
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      // Images: ![alt](url)
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, '')
      // HTML tags
      .replace(/<[^>]+>/g, '')
      .trim()
  );
}

export const messageProcessor: TextProcessorStrategy = {
  sourceType: 'message',

  process(content: string): TextSegment[] {
    const segments: TextSegment[] = [];

    // Split by code blocks first (```...```)
    const parts = content.split(/(```[\s\S]*?```)/g);

    for (const part of parts) {
      // Code block
      if (part.startsWith('```')) {
        segments.push({ text: '代码块已跳过', type: 'placeholder' });
        continue;
      }

      // Process line-by-line within non-code parts
      const lines = part.split('\n');
      let currentParagraph = '';

      const flushParagraph = () => {
        const text = stripInlineFormatting(currentParagraph).trim();
        if (text) {
          for (const chunk of splitLongText(text, MAX_SEGMENT_LENGTH)) {
            segments.push({ text: chunk, type: 'paragraph' });
          }
        }
        currentParagraph = '';
      };

      for (const line of lines) {
        const trimmed = line.trim();

        // Skip empty lines (paragraph boundary)
        if (!trimmed) {
          flushParagraph();
          continue;
        }

        // Horizontal rule
        if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
          flushParagraph();
          continue;
        }

        // Table row
        if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
          flushParagraph();
          // Only add placeholder once for consecutive table rows
          const last = segments[segments.length - 1];
          if (!last || last.text !== '表格已跳过') {
            segments.push({ text: '表格已跳过', type: 'placeholder' });
          }
          continue;
        }

        // Image (standalone)
        if (/^!\[.*\]\(.*\)$/.test(trimmed)) {
          flushParagraph();
          segments.push({ text: '图片已跳过', type: 'placeholder' });
          continue;
        }

        // Heading
        const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)/);
        if (headingMatch) {
          flushParagraph();
          const text = stripInlineFormatting(headingMatch[2]);
          if (text) {
            segments.push({ text, type: 'heading' });
          }
          continue;
        }

        // List item (- or * or 1.)
        const listMatch = trimmed.match(/^(?:[-*+]|\d+\.)\s+(.+)/);
        if (listMatch) {
          flushParagraph();
          const text = stripInlineFormatting(listMatch[1]);
          if (text) {
            for (const chunk of splitLongText(text, MAX_SEGMENT_LENGTH)) {
              segments.push({ text: chunk, type: 'list-item' });
            }
          }
          continue;
        }

        // Blockquote
        const quoteMatch = trimmed.match(/^>\s*(.*)/);
        if (quoteMatch) {
          currentParagraph += (currentParagraph ? ' ' : '') + (quoteMatch[1] || '');
          continue;
        }

        // Normal text — accumulate into paragraph
        currentParagraph += (currentParagraph ? ' ' : '') + trimmed;
      }

      flushParagraph();
    }

    return segments.filter((s) => s.text.trim().length > 0);
  },
};
