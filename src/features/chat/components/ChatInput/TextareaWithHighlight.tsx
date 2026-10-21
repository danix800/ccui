import React, { useRef, useCallback, useEffect, forwardRef, useImperativeHandle } from 'react';
import { useTranslation } from 'react-i18next';

interface TextareaWithHighlightProps {
  children?: React.ReactNode;
  disabled?: boolean;
  fileMentionRegex?: RegExp | null;
  fileMentionSet?: Set<string>;
  input: string;
  knowledgeMentionRegex?: RegExp | null;
  knowledgeMentionSet?: Set<string>;
  sessionMentionRegex?: RegExp | null;
  sessionMentionSet?: Set<string>;
  isLoading?: boolean;
  isTextareaExpanded?: boolean;
  onBlur?: () => void;
  onClick?: (e: React.MouseEvent<HTMLTextAreaElement>) => void;
  onFocus?: () => void;
  onInputChange?: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  provider?: string;
  promptSuggestion?: string;
  setIsTextareaExpanded?: React.Dispatch<React.SetStateAction<boolean>>;
}

/**
 * Renders input text with highlighted file and knowledge mentions
 */
function renderInputWithMentions(
  text: string,
  fileMentionRegex: RegExp | null | undefined,
  fileMentionSet: Set<string> | undefined,
  knowledgeMentionRegex: RegExp | null | undefined,
  knowledgeMentionSet: Set<string> | undefined,
  sessionMentionRegex: RegExp | null | undefined,
  sessionMentionSet: Set<string> | undefined
): React.ReactNode {
  if (!text) return '';

  // Build a combined regex if both types exist
  // Convert any existing capture groups (...) to non-capturing (?:...)
  // to avoid nested captures when we wrap in our own capture group.
  // String.split() with nested capture groups duplicates matched text.
  const regexParts: string[] = [];
  if (fileMentionRegex) regexParts.push(fileMentionRegex.source.replace(/(?<!\\)\((?!\?)/g, '(?:'));
  if (knowledgeMentionRegex)
    regexParts.push(knowledgeMentionRegex.source.replace(/(?<!\\)\((?!\?)/g, '(?:'));
  if (sessionMentionRegex)
    regexParts.push(sessionMentionRegex.source.replace(/(?<!\\)\((?!\?)/g, '(?:'));

  if (regexParts.length === 0) return text;

  const combinedRegex = new RegExp(`(${regexParts.join('|')})`, 'g');
  const parts = text.split(combinedRegex);

  return parts.map((part, index) => {
    // Check knowledge mention first (format: #[label](id))
    const isKnowledgeMention = knowledgeMentionSet ? knowledgeMentionSet.has(part) : false;
    if (isKnowledgeMention) {
      return (
        <span
          key={`k-mention-${index}`}
          className="bg-green-200/70 dark:bg-green-300/40 rounded-md box-decoration-clone text-transparent"
        >
          {part}
        </span>
      );
    }

    // Check session mention (format: *[title](path::app-id))
    // Render with text-transparent so the underlying textarea text shows through
    // a purple highlight that matches the raw text's width — matches the pattern
    // used for file/knowledge mentions above. A shorter "chip" rendering here
    // would visually overlap the wider underlying textarea text (textareas can't
    // hide arbitrary character ranges).
    if (sessionMentionSet?.has(part)) {
      return (
        <span
          key={`s-mention-${index}`}
          data-session-chip
          className="bg-purple-200/70 dark:bg-purple-300/40 rounded-md box-decoration-clone text-transparent"
        >
          {part}
        </span>
      );
    }

    // Check file mention
    const isFileMention = fileMentionSet
      ? Array.from(fileMentionSet).some(
          (mentionPath) => part === mentionPath || part.startsWith(mentionPath + ':')
        )
      : false;
    if (isFileMention) {
      return (
        <span
          key={`mention-${index}`}
          className="bg-blue-200/70 dark:bg-blue-300/40 rounded-md box-decoration-clone text-transparent"
        >
          {part}
        </span>
      );
    }

    return <span key={`text-${index}`}>{part}</span>;
  });
}

/**
 * TextareaWithHighlight component
 * A textarea with an overlay that highlights file mentions
 */
const TextareaWithHighlight = forwardRef<HTMLTextAreaElement, TextareaWithHighlightProps>(
  function TextareaWithHighlight(
    {
      children,
      disabled,
      input,
      onInputChange,
      onKeyDown,
      onPaste,
      onFocus,
      onBlur,
      onClick,
      isLoading: _isLoading,
      provider,
      promptSuggestion,
      isTextareaExpanded: _isTextareaExpanded,
      setIsTextareaExpanded,
      fileMentionRegex,
      fileMentionSet,
      knowledgeMentionRegex,
      knowledgeMentionSet,
      sessionMentionRegex,
      sessionMentionSet,
    },
    ref
  ) {
    const { t } = useTranslation('chat');
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const inputHighlightRef = useRef<HTMLDivElement>(null);

    // Expose textarea ref to parent
    useImperativeHandle(ref, () => textareaRef.current as HTMLTextAreaElement, []);

    // Reset textarea height when input is cleared programmatically
    useEffect(() => {
      if (textareaRef.current && !input.trim()) {
        textareaRef.current.style.height = 'auto';
        setIsTextareaExpanded?.(false);
      }
    }, [input, setIsTextareaExpanded]);

    // Initial textarea setup
    useEffect(() => {
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
        textareaRef.current.style.height = textareaRef.current.scrollHeight + 'px';

        const lineHeight = parseInt(window.getComputedStyle(textareaRef.current).lineHeight);
        const isExpanded = textareaRef.current.scrollHeight > lineHeight * 2;
        setIsTextareaExpanded?.(isExpanded);
      }
    }, [setIsTextareaExpanded]);

    const syncInputOverlayScroll = useCallback((target: HTMLTextAreaElement) => {
      if (!inputHighlightRef.current || !target) return;
      inputHighlightRef.current.scrollTop = target.scrollTop;
      inputHighlightRef.current.scrollLeft = target.scrollLeft;
    }, []);

    const handleInput = useCallback(
      (e: React.FormEvent<HTMLTextAreaElement>) => {
        const target = e.target as HTMLTextAreaElement;
        target.style.height = 'auto';
        target.style.height = target.scrollHeight + 'px';
        syncInputOverlayScroll(target);

        const lineHeight = parseInt(window.getComputedStyle(target).lineHeight);
        const isExpanded = target.scrollHeight > lineHeight * 2;
        setIsTextareaExpanded?.(isExpanded);
      },
      [setIsTextareaExpanded, syncInputOverlayScroll]
    );

    return (
      <>
        {/* Highlight overlay - positioned outside z-10 to match baseline */}
        <div
          ref={inputHighlightRef}
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none overflow-hidden rounded-2xl"
        >
          <div className="chat-input-placeholder block w-full pl-4 pr-20 sm:pr-44 py-1.5 sm:py-4 text-transparent text-base leading-6 whitespace-pre-wrap break-words">
            {renderInputWithMentions(
              input,
              fileMentionRegex,
              fileMentionSet,
              knowledgeMentionRegex,
              knowledgeMentionSet,
              sessionMentionRegex,
              sessionMentionSet
            )}
          </div>
        </div>

        {/* Textarea and controls inside z-10 container to match baseline structure */}
        <div className="relative z-10">
          <textarea
            data-testid="message-input"
            ref={textareaRef}
            value={input}
            onChange={onInputChange}
            onClick={onClick}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            onScroll={(e) => syncInputOverlayScroll(e.target as HTMLTextAreaElement)}
            onFocus={onFocus}
            onBlur={onBlur}
            onInput={handleInput}
            placeholder={
              promptSuggestion ||
              t('input.placeholder', {
                provider:
                  provider === 'cursor'
                    ? t('messageTypes.cursor')
                    : provider === 'codex'
                      ? t('messageTypes.codex')
                      : provider === 'opencode'
                        ? t('messageTypes.opencode')
                        : provider === 'dsh'
                          ? t('messageTypes.dsh')
                          : t('messageTypes.claude'),
              })
            }
            disabled={disabled}
            className={`chat-input-placeholder block w-full pl-4 pr-20 sm:pr-44 py-1.5 sm:py-4 bg-transparent rounded-2xl focus:outline-none text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 disabled:opacity-50 resize-none min-h-[50px] sm:min-h-[80px] max-h-[40vh] sm:max-h-[300px] overflow-y-auto text-base leading-6 whitespace-pre-wrap break-words transition-colors duration-200${promptSuggestion ? ' placeholder-suggestion' : ''}`}
          />
          {children}
        </div>
      </>
    );
  }
);

export default React.memo(TextareaWithHighlight);
