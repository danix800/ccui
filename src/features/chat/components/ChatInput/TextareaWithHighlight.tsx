import React, { useRef, useCallback, useEffect, forwardRef, useImperativeHandle } from 'react';
import { useTranslation } from 'react-i18next';

interface TextareaWithHighlightProps {
  children?: React.ReactNode;
  disabled?: boolean;
  fileMentionRegex?: RegExp | null;
  fileMentionSet?: Set<string>;
  input: string;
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
 * Renders input text with highlighted file mentions
 */
function renderInputWithMentions(
  text: string,
  fileMentionRegex: RegExp | null | undefined,
  fileMentionSet: Set<string> | undefined
): React.ReactNode {
  if (!text) return '';
  if (!fileMentionRegex) return text;
  const parts = text.split(fileMentionRegex);
  return parts.map((part, index) => {
    // Check if this part is a mention (exact path or path:line)
    const isMention = fileMentionSet
      ? Array.from(fileMentionSet).some(
          (mentionPath) => part === mentionPath || part.startsWith(mentionPath + ':')
        )
      : false;
    return isMention ? (
      <span
        key={`mention-${index}`}
        className="bg-blue-200/70 -ml-0.5 dark:bg-blue-300/40 px-0.5 rounded-md box-decoration-clone text-transparent"
      >
        {part}
      </span>
    ) : (
      <span key={`text-${index}`}>{part}</span>
    );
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
            {renderInputWithMentions(input, fileMentionRegex, fileMentionSet)}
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
                        : t('messageTypes.claude'),
              })
            }
            disabled={disabled}
            className={`chat-input-placeholder block w-full pl-4 pr-20 sm:pr-44 py-1.5 sm:py-4 bg-transparent rounded-2xl focus:outline-none text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 disabled:opacity-50 resize-none min-h-[50px] sm:min-h-[80px] max-h-[40vh] sm:max-h-[300px] overflow-y-auto text-base leading-6 transition-all duration-200${promptSuggestion ? ' placeholder-suggestion' : ''}`}
          />
          {children}
        </div>
      </>
    );
  }
);

export default React.memo(TextareaWithHighlight);
