/**
 * TaskSubagentMessages - Renders nested subagent messages inside a Task tool card.
 *
 * When Claude uses the Task tool (subagent), child messages are collected into
 * `childMessages` and displayed inside this collapsible area rather than in
 * the main chat stream.
 */

import React, { useEffect, useRef } from 'react';

import Markdown from '@/features/chat/components/Markdown';
import { isRecord } from '@shared/utils/record';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ChildMessage {
  type?: string;
  content?: string | unknown;
  isToolUse?: boolean;
  isStreaming?: boolean;
  toolName?: string;
  toolInput?: unknown;
  toolResult?: unknown;
  toolId?: string;
}

interface TaskSubagentMessagesProps {
  childMessages: ChildMessage[];
  /** true when the Task tool has not yet received its result */
  isRunning: boolean;
  autoExpandTools: boolean;
  /** Navigate to a referenced session when a *session-ref link is clicked. */
  onNavigateToSession?: (projectPath: string, appSessionId: string) => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function renderChildToolCard(child: ChildMessage, idx: number): React.ReactNode {
  const toolNameStr = typeof child.toolName === 'string' ? child.toolName : 'Tool';
  const toolResultObj = isRecord(child.toolResult) ? child.toolResult : null;
  const isError = toolResultObj?.isError === true;
  const resultContent =
    toolResultObj && typeof toolResultObj.content === 'string'
      ? toolResultObj.content
      : typeof child.toolResult === 'string'
        ? child.toolResult
        : null;

  // Determine a concise summary for the tool input
  let inputSummary = '';
  try {
    const raw = typeof child.toolInput === 'string' ? child.toolInput : '';
    if (raw) {
      const parsed = JSON.parse(raw);
      // For common tools, show the most useful field
      if (parsed.pattern) inputSummary = parsed.pattern;
      else if (parsed.file_path) inputSummary = parsed.file_path;
      else if (parsed.command) inputSummary = parsed.command;
      else if (parsed.query) inputSummary = parsed.query;
    }
  } catch {
    // ignore parse errors
  }

  return (
    <div key={`child-tool-${idx}`} className="my-1.5">
      <details className="group/child-tool">
        <summary className="list-none cursor-pointer bg-gray-50/50 dark:bg-gray-800/30 border-l-2 border-purple-300 dark:border-purple-600 pl-2.5 py-1.5 rounded-r-md">
          <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
            <svg
              className="w-3 h-3 text-purple-500 dark:text-purple-400 flex-shrink-0"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
              />
            </svg>
            <span className="font-medium flex-shrink-0">{toolNameStr}</span>
            {inputSummary && (
              <>
                <span className="text-gray-400 dark:text-gray-500">-</span>
                <span className="font-mono truncate min-w-0 flex-1">{inputSummary}</span>
              </>
            )}
            {child.toolResult != null && (
              <span
                className={`ml-auto flex-shrink-0 ${isError ? 'text-red-500' : 'text-green-500'}`}
              >
                {isError ? 'Error' : 'Done'}
              </span>
            )}
            {child.toolResult == null && (
              <span className="ml-auto flex-shrink-0 text-purple-400 animate-pulse">
                Running...
              </span>
            )}
          </div>
        </summary>
        {resultContent && (
          <div
            className={`mt-1 ml-2.5 p-2 rounded border text-xs ${
              isError
                ? 'bg-red-50/50 dark:bg-red-950/20 border-red-200/60 dark:border-red-800/60'
                : 'bg-green-50/50 dark:bg-green-950/20 border-green-200/60 dark:border-green-800/60'
            }`}
          >
            <pre className="whitespace-pre-wrap break-words font-mono text-gray-700 dark:text-gray-300 max-h-40 overflow-auto">
              {resultContent.length > 500
                ? resultContent.slice(0, 500) + `\n... (${resultContent.length} chars total)`
                : resultContent}
            </pre>
          </div>
        )}
      </details>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Memoized text message to avoid re-rendering unchanged messages in the list
// ---------------------------------------------------------------------------

const SubagentTextMessage = React.memo<{
  content: string;
  isStreaming?: boolean;
  onNavigateToSession?: (projectPath: string, appSessionId: string) => void;
}>(({ content, isStreaming, onNavigateToSession }) => (
  <div className="text-xs text-gray-600 dark:text-gray-400 py-1 pl-2 border-l-2 border-purple-200/50 dark:border-purple-700/50">
    <Markdown
      className="prose prose-xs dark:prose-invert max-w-none text-xs text-gray-600 dark:text-gray-400 prose-p:my-0.5 prose-headings:text-xs prose-pre:text-xs prose-code:text-xs"
      onNavigateToSession={onNavigateToSession}
    >
      {content}
    </Markdown>
    {isStreaming && (
      <span className="inline-block w-1.5 h-3 bg-purple-400 dark:bg-purple-500 animate-pulse ml-0.5 align-text-bottom rounded-sm" />
    )}
  </div>
));
SubagentTextMessage.displayName = 'SubagentTextMessage';

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

const TaskSubagentMessages: React.FC<TaskSubagentMessagesProps> = ({
  childMessages,
  isRunning,
  autoExpandTools: _autoExpandTools,
  onNavigateToSession,
}) => {
  const stepCount = childMessages.filter((m) => m.isToolUse).length;
  const textMessages = childMessages.filter((m) => !m.isToolUse && m.content);
  const scrollRef = useRef<HTMLDivElement>(null);
  const userScrolledUpRef = useRef(false);

  // Auto-scroll to bottom when running and new messages arrive
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !isRunning || userScrolledUpRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [childMessages.length, isRunning]);

  // Track whether user has scrolled up (to pause auto-scroll)
  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    userScrolledUpRef.current = !atBottom;
  };

  // Reset scroll tracking when agent starts running
  useEffect(() => {
    if (isRunning) {
      userScrolledUpRef.current = false;
    }
  }, [isRunning]);

  return (
    <details open={isRunning || undefined}>
      <summary className="cursor-pointer text-sm text-purple-600 dark:text-purple-400 py-1 select-none flex items-center gap-1.5">
        <svg
          className="w-4 h-4 transition-transform details-chevron flex-shrink-0"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
        <span>
          Agent activity ({stepCount} tool {stepCount === 1 ? 'call' : 'calls'}
          {textMessages.length > 0 ? `, ${textMessages.length} messages` : ''})
        </span>
        {isRunning && (
          <span className="ml-auto text-purple-400 dark:text-purple-500 animate-pulse text-[10px]">
            running
          </span>
        )}
      </summary>

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="mt-1 px-3 py-2 space-y-1 max-h-[400px] overflow-y-auto border border-purple-200/40 dark:border-purple-800/40 rounded-lg"
      >
        {childMessages.map((child, idx) => {
          if (child.isToolUse) {
            return renderChildToolCard(child, idx);
          }

          // Text message from subagent
          const content = typeof child.content === 'string' ? child.content : '';
          if (!content) return null;

          return (
            <SubagentTextMessage
              key={`child-text-${idx}`}
              content={content}
              isStreaming={child.isStreaming}
              onNavigateToSession={onNavigateToSession}
            />
          );
        })}
      </div>
    </details>
  );
};

export default React.memo(TaskSubagentMessages);
