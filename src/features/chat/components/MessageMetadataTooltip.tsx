import React, { useState, useCallback, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';

interface MetadataEntry {
  key: string;
  value: string;
  copyable?: boolean;
}

export interface MessageMetadata {
  id?: string | number;
  sourceId?: string;
  type?: string;
  role?: string;
  timestamp?: string | number | Date;
  isThinking?: boolean;
  isToolUse?: boolean;
  toolName?: string;
  toolCallId?: string;
  toolId?: string;
  isSkillContent?: boolean;
  skillName?: string | null;
  isFromAIMaster?: boolean;
  parentToolUseId?: string;
  parentUuid?: string;
  agentId?: string;
  isError?: boolean;
  isSearch?: boolean;
  isStreaming?: boolean;
  isInteractivePrompt?: boolean;
}

interface MessageMetadataTooltipProps {
  message: MessageMetadata;
  children: React.ReactNode;
  /** Hover delay in ms before showing tooltip (default: 500) */
  delay?: number;
}

function extractMetadata(message: MessageMetadata): MetadataEntry[] {
  const entries: MetadataEntry[] = [];

  const add = (key: string, value: unknown, copyable = false) => {
    if (value === undefined || value === null || value === false || value === '') return;
    if (value instanceof Date) {
      entries.push({ key, value: value.toISOString(), copyable });
    } else {
      entries.push({ key, value: String(value), copyable });
    }
  };

  add('type', message.type);
  add('role', message.role);
  add('sourceId', message.sourceId, true);
  add('timestamp', message.timestamp);
  add('toolName', message.toolName);
  add('toolCallId', message.toolCallId, true);
  add('toolId', message.toolId, true);
  add('parentToolUseId', message.parentToolUseId, true);
  add('parentUuid', message.parentUuid, true);
  add('agentId', message.agentId, true);
  add('isThinking', message.isThinking);
  add('isToolUse', message.isToolUse);
  add('isSkillContent', message.isSkillContent);
  add('skillName', message.skillName);
  add('isFromAIMaster', message.isFromAIMaster);
  add('isError', message.isError);
  add('isSearch', message.isSearch);
  add('isStreaming', message.isStreaming);
  add('isInteractivePrompt', message.isInteractivePrompt);

  return entries;
}

function CopyableValue({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();

  const handleCopy = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      void navigator.clipboard.writeText(value);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1500);
    },
    [value]
  );

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <button
      onClick={handleCopy}
      className="text-left font-mono text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 cursor-pointer transition-colors inline-flex items-center gap-1"
      title="Click to copy"
    >
      <span className="truncate max-w-[200px]">{value}</span>
      <svg
        className="w-3 h-3 flex-shrink-0 opacity-50"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        {copied ? (
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
        ) : (
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
          />
        )}
      </svg>
    </button>
  );
}

interface TooltipPosition {
  top: number;
  left: number;
}

function TooltipPanel({
  entries,
  position,
  visible,
  onMouseEnter,
  onMouseLeave,
}: {
  entries: MetadataEntry[];
  position: TooltipPosition;
  visible: boolean;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}) {
  return createPortal(
    <div
      className={`fixed z-[9999] min-w-[240px] max-w-[340px] bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm text-xs rounded-lg shadow-lg border border-gray-200/80 dark:border-gray-700/80 overflow-hidden transition-opacity duration-200 ${visible ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      style={{ top: position.top, left: position.left }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <div className="px-3 py-2 space-y-1">
        {entries.map((entry) => (
          <div key={entry.key} className="flex items-baseline gap-2">
            <span className="text-gray-400 dark:text-gray-500 flex-shrink-0">{entry.key}:</span>
            {entry.copyable ? (
              <CopyableValue value={entry.value} />
            ) : (
              <span className="text-gray-700 dark:text-gray-300 truncate">{entry.value}</span>
            )}
          </div>
        ))}
      </div>
    </div>,
    document.body
  );
}

const MessageMetadataTooltip: React.FC<MessageMetadataTooltipProps> = ({
  message,
  children,
  delay = 800,
}) => {
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [entries, setEntries] = useState<MetadataEntry[] | null>(null);
  const [tooltipPos, setTooltipPos] = useState<TooltipPosition>({ top: 0, left: 0 });
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const delayTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const closeTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const unmountTimerRef = useRef<ReturnType<typeof setTimeout>>();

  const computePosition = useCallback(() => {
    if (!wrapperRef.current) return;
    const rect = wrapperRef.current.getBoundingClientRect();
    const tooltipWidth = 280;
    const tooltipHeight = 200;
    const gap = 6;

    let top = rect.bottom + gap;
    let left = rect.left;

    if (left + tooltipWidth > window.innerWidth - 8) {
      left = window.innerWidth - tooltipWidth - 8;
    }
    if (left < 8) left = 8;

    if (top + tooltipHeight > window.innerHeight - 8) {
      top = rect.top - tooltipHeight - gap;
    }

    setTooltipPos({ top, left });
  }, []);

  const handleMouseEnter = useCallback(() => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    if (unmountTimerRef.current) clearTimeout(unmountTimerRef.current);
    // If already mounted (re-entering during fade-out), just show immediately
    if (mounted) {
      setVisible(true);
      return;
    }
    delayTimerRef.current = setTimeout(() => {
      if (!entries) {
        setEntries(extractMetadata(message));
      }
      computePosition();
      setMounted(true);
      // Trigger fade-in on next frame
      requestAnimationFrame(() => setVisible(true));
    }, delay);
  }, [message, entries, computePosition, delay, mounted]);

  const handleMouseLeave = useCallback(() => {
    if (delayTimerRef.current) clearTimeout(delayTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      setVisible(false);
      // Unmount after fade-out transition completes
      unmountTimerRef.current = setTimeout(() => setMounted(false), 200);
    }, 100);
  }, []);

  const keepOpen = useCallback(() => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    if (unmountTimerRef.current) clearTimeout(unmountTimerRef.current);
  }, []);

  useEffect(() => {
    return () => {
      if (delayTimerRef.current) clearTimeout(delayTimerRef.current);
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      if (unmountTimerRef.current) clearTimeout(unmountTimerRef.current);
    };
  }, []);

  return (
    <>
      <span
        ref={wrapperRef}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className="cursor-default"
      >
        {children}
      </span>

      {mounted && entries && entries.length > 0 && (
        <TooltipPanel
          entries={entries}
          position={tooltipPos}
          visible={visible}
          onMouseEnter={keepOpen}
          onMouseLeave={handleMouseLeave}
        />
      )}
    </>
  );
};

export default MessageMetadataTooltip;
