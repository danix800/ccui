// Chat feature public API
export const FEATURE_NAME = 'chat';

// Main components
export { default as ChatInterface } from './components/ChatInterface.jsx';
export { default as MessageComponent } from './components/MessageComponent.jsx';
export { default as EmptyStateView } from './components/EmptyStateView.jsx';
export { default as ThinkingIndicator } from './components/ThinkingIndicator.jsx';

// Key hooks
export { useSessionMessages } from './hooks/useSessionMessages.js';
export { useChatScroll } from './hooks/useChatScroll.js';
export { useSessionActions } from './hooks/useSessionActions.js';
export { useMessageProcessor } from './hooks/useMessageProcessor.js';
export { useAppWebSocket } from './hooks/useAppWebSocket.js';