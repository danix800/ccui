import { RotateCcw, X } from 'lucide-react';
import React, { useMemo } from 'react';

interface RewindableMessage {
  id?: string | number;
  type?: string;
  role?: string;
  content?: string | unknown;
  timestamp?: string | number | Date;
  /** JSONL top-level uuid (= SDKAssistantMessage.uuid), available on API-loaded messages */
  sourceId?: string;
  /** SDKAssistantMessage.uuid from live streaming, same value as sourceId */
  messageUuid?: string;
}

interface RewindMessageSelectorProps {
  messages: RewindableMessage[];
  onSelect: (assistantUuid: string, messageIndex: number) => void;
  onCancel: () => void;
}

function truncateContent(content: unknown, maxLength = 120): string {
  if (typeof content !== 'string') return '(non-text content)';
  const singleLine = content.replace(/\n/g, ' ').trim();
  if (singleLine.length <= maxLength) return singleLine;
  return singleLine.slice(0, maxLength) + '...';
}

function formatTimestamp(ts: string | number | Date | undefined): string {
  if (!ts) return '';
  const date = new Date(ts);
  if (isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * RewindMessageSelector - Modal for selecting a conversation turn to rewind to.
 * Shows user messages as rewind targets. When a user message is selected,
 * the SDK's `resumeSessionAt` is set to the UUID of the **preceding assistant
 * message**, because the SDK requires an `SDKAssistantMessage.uuid`.
 */
const RewindMessageSelector: React.FC<RewindMessageSelectorProps> = ({
  messages,
  onSelect,
  onCancel,
}) => {
  // Extract rewindable turns: each user message paired with the sourceId
  // of the last assistant message that came before it.
  const userTurns = useMemo(() => {
    const turns: Array<{
      precedingAssistantUuid: string;
      index: number;
      content: string;
      timestamp: string;
      turnNumber: number;
    }> = [];

    let turnNumber = 0;
    let lastAssistantUuid: string | undefined;
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      const role = msg.role || msg.type;

      if (role === 'assistant') {
        // sourceId comes from API-loaded messages (JSONL top-level uuid),
        // messageUuid comes from live-streamed messages. Both are the same
        // SDKAssistantMessage.uuid value that resumeSessionAt requires.
        const uuid =
          typeof msg.sourceId === 'string'
            ? msg.sourceId
            : typeof msg.messageUuid === 'string'
              ? msg.messageUuid
              : undefined;
        if (uuid) {
          lastAssistantUuid = uuid;
        }
      }

      if (role === 'user') {
        turnNumber++;
        // Only include if there's a preceding assistant message with a valid UUID
        if (lastAssistantUuid) {
          turns.push({
            precedingAssistantUuid: lastAssistantUuid,
            index: i,
            content: truncateContent(msg.content),
            timestamp: formatTimestamp(msg.timestamp),
            turnNumber,
          });
        }
      }
    }

    return turns;
  }, [messages]);

  if (userTurns.length === 0) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="fixed inset-0 bg-black bg-opacity-50" onClick={onCancel} />
        <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-md w-full p-6">
          <p className="text-sm text-gray-500 dark:text-gray-400">No messages to rewind to.</p>
          <button
            onClick={onCancel}
            className="mt-4 px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black bg-opacity-50" onClick={onCancel} />
      <div
        className="relative bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-lg w-full"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-full bg-amber-100 dark:bg-amber-900">
              <RotateCcw className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            </div>
            <h3 className="text-lg font-semibold">Rewind Conversation</h3>
          </div>
          <button
            onClick={onCancel}
            className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Message list */}
        <div className="max-h-80 overflow-y-auto p-2">
          <p className="px-2 py-1 text-xs text-gray-500 dark:text-gray-400 mb-1">
            Select a message to rewind to. The conversation will resume from just before this point.
          </p>
          {userTurns.map((turn) => (
            <button
              key={turn.index}
              onClick={() => onSelect(turn.precedingAssistantUuid, turn.index)}
              className="w-full text-left px-3 py-2.5 rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors group"
            >
              <div className="flex items-center justify-between mb-0.5">
                <span className="text-xs font-medium text-gray-400 dark:text-gray-500">
                  Turn {turn.turnNumber}
                </span>
                {turn.timestamp && (
                  <span className="text-xs text-gray-400 dark:text-gray-500">{turn.timestamp}</span>
                )}
              </div>
              <p className="text-sm text-gray-700 dark:text-gray-300 group-hover:text-gray-900 dark:group-hover:text-gray-100">
                {turn.content}
              </p>
            </button>
          ))}
        </div>

        {/* Footer */}
        <div className="flex justify-end p-3 border-t border-gray-200 dark:border-gray-700">
          <button
            onClick={onCancel}
            className="px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};

export default RewindMessageSelector;
