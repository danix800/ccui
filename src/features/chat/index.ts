// Chat feature public API
export const FEATURE_NAME = 'chat';

// Main components
export { default as ChatInterface } from '@/features/chat/components/ChatInterface';
export { default as MessageComponent } from '@/features/chat/components/MessageComponent';
export { default as EmptyStateView } from '@/features/chat/components/EmptyStateView';
export { default as ThinkingIndicator } from '@/features/chat/components/ThinkingIndicator';

// Key hooks
export { useSessionMessages } from '@/features/chat/hooks/useSessionMessages';
export { useChatScroll } from '@/features/chat/hooks/useChatScroll';
export { useSessionActions } from '@/features/chat/hooks/useSessionActions';
export { useMessageProcessor } from '@/features/chat/hooks/useMessageProcessor';
export { useAppWebSocket } from '@/features/chat/hooks/useAppWebSocket';
