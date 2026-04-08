import React from 'react';
import { Link } from 'react-router-dom';

import MessageMetadataTooltip from '@/features/chat/components/MessageMetadataTooltip';

import type { UiMessage } from '@/types/ui-message';

type CopyButtonComponent = React.ComponentType<{
  text?: unknown;
  variant?: 'default' | 'message' | 'user' | 'ghost';
  className?: string;
}>;

interface MessageTimestampProps {
  CopyButton?: CopyButtonComponent;
  isGrouped?: boolean;
  message?: UiMessage;
  jumpLink?: string | null;
}

/**
 * MessageTimestamp component - Displays timestamp and copy button for messages
 * @component
 */
const MessageTimestamp: React.FC<MessageTimestampProps> = ({
  message,
  isGrouped,
  CopyButton,
  jumpLink,
}: MessageTimestampProps) => {
  // Guard against undefined message
  if (!message) {
    return null;
  }

  return (
    <div
      className={`flex items-center justify-between text-xs text-gray-500 dark:text-gray-400 mt-1 ${isGrouped ? 'opacity-0 group-hover:opacity-100' : ''}`}
    >
      <MessageMetadataTooltip message={message}>
        <span>{message.timestamp ? new Date(message.timestamp).toLocaleTimeString() : ''}</span>
      </MessageMetadataTooltip>
      <div className="flex items-center gap-1">
        {jumpLink && (
          <Link
            to={`/session/${jumpLink}`}
            title="Jump to session"
            className="opacity-0 group-hover:opacity-100 transition-opacity text-gray-400 hover:text-blue-500 dark:hover:text-blue-400"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
              />
            </svg>
          </Link>
        )}
        {/* Copy button for assistant messages with content */}
        {message.type === 'assistant' && message.content && !message.isToolUse && CopyButton && (
          <CopyButton
            text={String(message.content)}
            variant="message"
            className="opacity-0 group-hover:opacity-100 transition-opacity"
          />
        )}
      </div>
    </div>
  );
};

export default MessageTimestamp;
