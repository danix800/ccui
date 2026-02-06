import React from 'react';
import { useTranslation } from 'react-i18next';

/**
 * MessageTimestamp component - Displays timestamp and copy button for messages
 * @component
 */
const MessageTimestamp = ({ message, isGrouped, CopyButton }) => {
  return (
    <div className={`flex items-center justify-between text-xs text-gray-500 dark:text-gray-400 mt-1 ${isGrouped ? 'opacity-0 group-hover:opacity-100' : ''}`}>
      <span>{new Date(message.timestamp).toLocaleTimeString()}</span>
      {/* Copy button for assistant messages with content */}
      {message.type === 'assistant' && message.content && !message.isToolUse && (
        <CopyButton text={String(message.content)} variant="message" className="opacity-0 group-hover:opacity-100 transition-opacity" />
      )}
    </div>
  );
};

export default MessageTimestamp;