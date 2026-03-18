import React from 'react';

import MessageMetadataTooltip from '@/features/chat/components/MessageMetadataTooltip';

import type { UiMessage } from '@/types/ui-message';

type CopyButtonComponent = React.ComponentType<{
  text?: unknown;
  variant?: 'default' | 'message' | 'user';
  className?: string;
}>;

interface MessageTimestampProps {
  CopyButton?: CopyButtonComponent;
  isGrouped?: boolean;
  message?: UiMessage;
}

/**
 * MessageTimestamp component - Displays timestamp and copy button for messages
 * @component
 */
const MessageTimestamp: React.FC<MessageTimestampProps> = ({
  message,
  isGrouped,
  CopyButton,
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
      {/* Copy button for assistant messages with content */}
      {message.type === 'assistant' && message.content && !message.isToolUse && CopyButton && (
        <CopyButton
          text={String(message.content)}
          variant="message"
          className="opacity-0 group-hover:opacity-100 transition-opacity"
        />
      )}
    </div>
  );
};

export default MessageTimestamp;
