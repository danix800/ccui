// Chat feature public API
export const FEATURE_NAME = 'chat';

// Main components
export { default as ChatInterface } from './components/ChatInterface';
export { default as MessageComponent } from './components/MessageComponent';
export { default as EmptyStateView } from './components/EmptyStateView';
export { default as ThinkingIndicator } from './components/ThinkingIndicator';

// Key hooks
export { useSessionMessages } from './hooks/useSessionMessages';
export { useChatScroll } from './hooks/useChatScroll';
export { useSessionActions } from './hooks/useSessionActions';
export { useMessageProcessor } from './hooks/useMessageProcessor';
export { useAppWebSocket } from './hooks/useAppWebSocket';
