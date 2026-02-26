/*
 * ChatInterface.jsx - Chat Component with Session Protection Integration
 *
 * SESSION PROTECTION INTEGRATION:
 * ===============================
 *
 * This component integrates with the Session Protection System to prevent project updates
 * from interrupting active conversations:
 *
 * Key Integration Points:
 * 1. handleSubmit() - Marks session as active when user sends message (including temp ID for new sessions)
 * 2. session.created handler - Replaces temporary session ID with real WebSocket session ID
 * 3. session.status handler - Marks session as inactive when conversation finishes
 * 4. session.status handler - Marks session as inactive when conversation is aborted
 *
 * This ensures uninterrupted chat experience by coordinating with App.jsx to pause sidebar updates.
 */

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import ClaudeStatus from '../../../components/ClaudeStatus';
import { useCommandHandling } from '../../../hooks/useCommandHandling';
import { useFileMentions } from '../../../hooks/useFileMentions';
import { useFileManagement } from '../../../hooks/useFileOperations';
import { useImageTracking } from '../../../hooks/useImageOperations';
import { usePermissionHandling } from '../../../hooks/usePermissions';
import { useProviderState } from '../../../hooks/useProviderState';
import { authenticatedFetch } from '../../../utils/api';
import { calculateDiff } from '../../../utils/diffUtils';
import { decodeHtmlEntities } from '../../../utils/htmlUtils';
import { safeJsonParse } from '../../../utils/jsonUtils';
import { safeLocalStorage } from '../../../utils/storageManager';
import { useChatScroll, useTextareaEffects } from '../hooks/useChatScroll';
import { useMessageProcessor } from '../hooks/useMessageProcessor';
import { useSessionActions } from '../hooks/useSessionActions';
import { useSessionLoader, useExternalMessageUpdates } from '../hooks/useSessionLoader';
import { useSessionMessages } from '../hooks/useSessionMessages';

import ChatInput from './ChatInput';
import EmptyStateView from './EmptyStateView';
import IdleSessionBar from './IdleSessionBar';
import ImagePreviewModal from './ImagePreviewModal';
import MessageComponent from './MessageComponent';
import ModeControlsRow from './ModeControlsRow';
import PaginationIndicators from './PaginationIndicators';
import PermissionBanner from './PermissionBanner';
import StatusBarControls from './StatusBarControls';
import ThinkingIndicator from './ThinkingIndicator';

import type { WebSocketMessage } from '../../../utils/websocket';
import type { DiffInfo } from '@/hooks/useCodeEditor';
import type { ProjectViewModel, SessionListItem } from '@shared/models';

interface PendingViewSession {
  sessionId: string | null;
  startedAt: number;
}

interface ChatInterfaceProps {
  selectedProject: ProjectViewModel | null;
  selectedSession: SessionListItem | null;
  ws: WebSocket | null;
  sendMessage: (message: unknown) => void;
  messages: WebSocketMessage[];

  // File handling
  onFileOpen: (filePath: string, diffInfo?: DiffInfo | null, imageList?: string[]) => void;

  // Input focus
  onInputFocusChange?: (focused: boolean) => void;

  // Session Protection Props - properly typed
  onSessionActive: (
    sessionId: string,
    context?: { projectName?: string; session?: SessionListItem }
  ) => void;
  onSessionInactive: (sessionId: string) => void;
  onSessionProcessing: (sessionId: string) => void;
  onSessionNotProcessing: (sessionId: string) => void;
  processingSessions: Set<string>;
  onReplaceTemporarySession: (tempId: string, realId: string) => void;

  // Navigation and settings
  onNavigateToSession: (projectId: string, sessionId: string) => void;
  onShowSettings: () => void;
  onShowAllTasks?: () => void;
  onTaskClick?: (task: unknown) => void;

  // Chat settings
  autoExpandTools: boolean;
  showRawParameters: boolean;
  showThinking: boolean;
  autoScrollToBottom: boolean;
  sendByCtrlEnter: boolean;

  // External updates
  externalMessageUpdate: number;

  // Panel-specific props (for split view)
  panelId?: string;
  isFocused?: boolean;
}

// Constants
const MESSAGES_PER_PAGE = 100;

type MessageComponentMessage = NonNullable<
  React.ComponentProps<typeof MessageComponent>['message']
>;

type UseChatScrollParams = Parameters<typeof useChatScroll>[0];
type UseCommandHandlingArgs = Parameters<typeof useCommandHandling>;
type UsePermissionHandlingArgs = Parameters<typeof usePermissionHandling>[0];
type UseSessionActionsArgs = Parameters<typeof useSessionActions>[0];
type UseSessionLoaderArgs = Parameters<typeof useSessionLoader<MessageComponentMessage>>[0];
type UseExternalMessageUpdatesArgs = Parameters<
  typeof useExternalMessageUpdates<MessageComponentMessage>
>[0];
type UseMessageProcessorArgs = Parameters<typeof useMessageProcessor>[0];

function getTokenUsage(value: unknown): { used: number; total: number } | null {
  if (!value || typeof value !== 'object') return null;

  const record = value as Record<string, unknown>;
  if (typeof record.used !== 'number' || typeof record.total !== 'number') return null;
  return { used: record.used, total: record.total };
}

// ChatInterface: Main chat component with Session Protection System integration
//
// Session Protection System prevents automatic project updates from interrupting active conversations:
// - onSessionActive: Called when user sends message to mark session as protected
// - onSessionInactive: Called when conversation completes/aborts to re-enable updates
// - onReplaceTemporarySession: Called to replace temporary session ID with real WebSocket session ID
//
// This ensures uninterrupted chat experience by pausing sidebar refreshes during conversations.
const ChatInterface: React.FC<ChatInterfaceProps> = ({
  selectedProject,
  selectedSession,
  ws,
  sendMessage,
  messages,
  onFileOpen,
  onInputFocusChange,
  onSessionActive,
  onSessionInactive,
  onSessionProcessing,
  onSessionNotProcessing,
  processingSessions,
  onReplaceTemporarySession,
  onNavigateToSession,
  onShowSettings,
  autoExpandTools,
  showRawParameters,
  showThinking,
  autoScrollToBottom,
  sendByCtrlEnter,
  externalMessageUpdate,
  onTaskClick: _onTaskClick,
  onShowAllTasks,
  panelId: _panelId,
  isFocused = true,
}) => {
  const { t } = useTranslation('chat');
  const [input, setInput] = useState<string>(() => {
    if (typeof window !== 'undefined' && selectedProject) {
      return safeLocalStorage.getItem(`draft_input_${selectedProject.name}`) || '';
    }
    return '';
  });
  const [chatMessages, setChatMessages] = useState<MessageComponentMessage[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(
    selectedSession?.id ?? null
  );
  const [tokenBudget, setTokenBudget] = useState<unknown | null>(null);
  const tokenUsage = useMemo(() => getTokenUsage(tokenBudget), [tokenBudget]);

  // Use the extracted useSessionMessages hook
  const {
    sessionMessages,
    setSessionMessages,
    isLoadingSessionMessages,
    isLoadingMoreMessages,
    messagesOffset: _messagesOffset,
    messagesOffsetRef,
    hasMoreMessages,
    totalMessages,
    convertedMessages,
    convertSessionMessages,
    loadSessionMessages,
    loadCursorSessionMessages,
    setIsLoadingSessionMessages: _setIsLoadingSessionMessages,
    setIsLoadingMoreMessages: _setIsLoadingMoreMessages,
    setMessagesOffset,
    setHasMoreMessages,
    setTotalMessages,
  } = useSessionMessages(setTokenBudget as unknown as Parameters<typeof useSessionMessages>[0]);

  // Refs needed by scroll management (must be declared before useChatScroll)
  const isLoadingSessionRef = useRef<boolean>(false);

  // Scroll management hook (consolidated from useScrollManagement + useScrollEffects)
  const [isUserScrolledUp, setIsUserScrolledUp] = useState<boolean>(false);
  const {
    scrollContainerRef,
    scrollToBottom,
    isNearBottom,
    navigateUserMessages: _navigateUserMessages,
    handleScroll,
    loadingTargetSessionIdRef,
  } = useChatScroll({
    hasMoreMessages,
    isLoadingMoreMessages,
    selectedSession: selectedSession as unknown as UseChatScrollParams['selectedSession'],
    selectedProject: selectedProject as unknown as UseChatScrollParams['selectedProject'],
    loadSessionMessages:
      loadSessionMessages as unknown as UseChatScrollParams['loadSessionMessages'],
    setSessionMessages: setSessionMessages as unknown as UseChatScrollParams['setSessionMessages'],
    setIsUserScrolledUp,
    chatMessages: chatMessages as unknown as UseChatScrollParams['chatMessages'],
    autoScrollToBottom,
    isUserScrolledUp,
    isLoadingSessionRef,
  });

  // Global image preview state for unified preview experience
  const [globalPreviewImage, setGlobalPreviewImage] = useState<unknown | null>(null);
  // Track whether we've done the initial message load for this component instance
  const hasInitialLoadRef = useRef<boolean>(false);
  const [isInputFocused, _setIsInputFocused] = useState<boolean>(false);

  const [_isSystemSessionChange, setIsSystemSessionChange] = useState<boolean>(false);
  // Ref to track system session change without triggering useEffect re-runs
  const isSystemSessionChangeRef = useRef<boolean>(false);
  const [permissionMode, setPermissionMode] = useState<string>('default');
  // In-memory queue of tool permission prompts for the current UI view
  const [pendingPermissionRequests, setPendingPermissionRequests] = useState<
    NonNullable<React.ComponentProps<typeof PermissionBanner>['pendingPermissionRequests']>
  >([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  // Track the number of processed WebSocket messages to handle batched updates
  const processedMessagesCountRef = useRef<number>(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inputContainerRef = useRef<HTMLDivElement>(null);
  // Streaming throttle buffers
  const streamBufferRef = useRef<string>('');
  const streamTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Track the session that this view expects when starting a brand-new chat
  const pendingViewSessionRef = useRef<PendingViewSession | null>(null);
  const cursorPosition: number = 0;
  const _setCursorPosition: (_value: number) => void = () => {};

  // File mentions hook
  const {
    showFileDropdown: _showFileDropdown,
    fileList: _fileList,
    fileMentions: _fileMentions,
    filteredFiles: _filteredFiles,
    selectedFileIndex: _selectedFileIndex,
    atSymbolPosition: _atSymbolPosition,
    activeFileMentions: _activeFileMentions,
    sortedFileMentions: _sortedFileMentions,
    fileMentionRegex: _fileMentionRegex,
    fileMentionSet: _fileMentionSet,
    setShowFileDropdown: _setShowFileDropdown,
    setFileList,
    setFileMentions: _setFileMentions,
    setFilteredFiles: _setFilteredFiles,
    setSelectedFileIndex: _setSelectedFileIndex,
    setAtSymbolPosition: _setAtSymbolPosition,
  } = useFileMentions(input, cursorPosition);

  const [canAbortSession, setCanAbortSession] = useState<boolean>(false);
  const [isTextareaExpanded, setIsTextareaExpanded] = useState<boolean>(false);
  const [visibleMessageCount, setVisibleMessageCount] = useState<number>(100);
  const [claudeStatus, setClaudeStatus] = useState<unknown | null>(null);
  const [thinkingMode, setThinkingMode] = useState<string>('none');
  // Streaming status display

  const [_streamingMessage, setStreamingMessage] = useState<string>('');

  const [_streamingThinking, setStreamingThinking] = useState<string>('');
  // Permission banner visibility

  const [_showPermissionBanner, setShowPermissionBanner] = useState<boolean>(false);

  // Provider state hook
  const {
    provider,
    cursorModel,
    claudeModel,
    codexModel,
    setProvider,
    setCursorModel,
    setClaudeModel,
    setCodexModel,
  } = useProviderState(selectedSession, setPendingPermissionRequests);

  // Command handling hook
  const {
    showCommandMenu,
    slashCommands,
    filteredCommands: _filteredCommands,
    commandQuery: _commandQuery,
    selectedCommandIndex: _selectedCommandIndex,
    commandQueryTimerRef: _commandQueryTimerRef,
    setShowCommandMenu,
    setSlashCommands: _setSlashCommands,
    setFilteredCommands,
    setCommandQuery,
    setSelectedCommandIndex,
    executeCommand: _executeCommand,
    selectCommand: _selectCommand,
    toggleCommandMenu: _toggleCommandMenu,
  } = useCommandHandling(
    selectedProject as unknown as UseCommandHandlingArgs[0],
    currentSessionId,
    provider,
    cursorModel,
    claudeModel,
    tokenBudget as unknown as UseCommandHandlingArgs[5],
    input,
    setInput,
    setChatMessages as unknown as UseCommandHandlingArgs[8],
    setSessionMessages as unknown as UseCommandHandlingArgs[9],
    onFileOpen,
    onShowSettings
  );

  // File management hook
  useFileManagement(selectedProject, setFileList);

  // Image tracking hook
  const { registerImagePath, handleFileOpenWithImages } = useImageTracking({
    selectedSession,
    onFileOpen,
  });

  // Reset streaming state helper
  const resetStreamingState = useCallback(() => {
    if (streamTimerRef.current) {
      clearTimeout(streamTimerRef.current as unknown as number);
      streamTimerRef.current = null;
    }
    streamBufferRef.current = '';
  }, []);

  // Permission handling hook
  const { handleGrantToolPermission, handlePermissionDecision } = usePermissionHandling({
    selectedSession,
    currentSessionId,
    pendingPermissionRequests,
    isLoading,
    provider,
    sendMessage: sendMessage as unknown as UsePermissionHandlingArgs['sendMessage'],
    setPermissionMode,
    setPendingPermissionRequests:
      setPendingPermissionRequests as unknown as UsePermissionHandlingArgs['setPendingPermissionRequests'],
    setIsLoading,
    setCanAbortSession,
    setClaudeStatus: setClaudeStatus as unknown as UsePermissionHandlingArgs['setClaudeStatus'],
  });

  // Session actions hook
  const {
    handleNewSession: _handleNewSession,
    handleAbortSession,
    handleModeSwitch,
    handleEndSession,
  } = useSessionActions({
    currentSessionId,
    selectedSession: selectedSession as unknown as UseSessionActionsArgs['selectedSession'],
    processingSessions,
    isLoading,
    canAbortSession,
    provider,
    permissionMode,
    sendMessage: sendMessage as unknown as UseSessionActionsArgs['sendMessage'],
    onSessionProcessing,
    setChatMessages,
    setInput,
    setIsLoading,
    setCanAbortSession,
    setPermissionMode,
    setClaudeStatus: setClaudeStatus as unknown as UseSessionActionsArgs['setClaudeStatus'],
  });

  // Session loader hook
  useSessionLoader<MessageComponentMessage>({
    selectedSession: selectedSession as unknown as UseSessionLoaderArgs['selectedSession'],
    selectedProject: selectedProject as unknown as UseSessionLoaderArgs['selectedProject'],
    currentSessionId,
    ws,
    sendMessage: sendMessage as unknown as UseSessionLoaderArgs['sendMessage'],
    loadCursorSessionMessages:
      loadCursorSessionMessages as unknown as UseSessionLoaderArgs['loadCursorSessionMessages'],
    loadSessionMessages:
      loadSessionMessages as unknown as UseSessionLoaderArgs['loadSessionMessages'],
    convertSessionMessages:
      convertSessionMessages as unknown as UseSessionLoaderArgs['convertSessionMessages'],
    resetStreamingState,
    hasInitialLoadRef,
    loadingTargetSessionIdRef,
    isLoadingSessionRef,
    isSystemSessionChangeRef,
    messagesOffsetRef,
    pendingViewSessionRef:
      pendingViewSessionRef as unknown as UseSessionLoaderArgs['pendingViewSessionRef'],
    setChatMessages,
    setSessionMessages: setSessionMessages as unknown as UseSessionLoaderArgs['setSessionMessages'],
    setClaudeStatus: setClaudeStatus as unknown as UseSessionLoaderArgs['setClaudeStatus'],
    setCanAbortSession,
    setIsLoading,
    setMessagesOffset,
    setHasMoreMessages,
    setTotalMessages,
    setTokenBudget: setTokenBudget as unknown as UseSessionLoaderArgs['setTokenBudget'],
    setCurrentSessionId: (sessionId) => setCurrentSessionId(sessionId ?? null),
    setIsSystemSessionChange,
  });

  // External message updates hook
  useExternalMessageUpdates<MessageComponentMessage>({
    externalMessageUpdate,
    selectedSession: selectedSession as unknown as UseExternalMessageUpdatesArgs['selectedSession'],
    selectedProject: selectedProject as unknown as UseExternalMessageUpdatesArgs['selectedProject'],
    loadCursorSessionMessages:
      loadCursorSessionMessages as unknown as UseExternalMessageUpdatesArgs['loadCursorSessionMessages'],
    loadSessionMessages:
      loadSessionMessages as unknown as UseExternalMessageUpdatesArgs['loadSessionMessages'],
    convertSessionMessages:
      convertSessionMessages as unknown as UseExternalMessageUpdatesArgs['convertSessionMessages'],
    loadingTargetSessionIdRef,
    messagesOffsetRef,
    autoScrollToBottom,
    isNearBottom,
    scrollToBottom,
    setChatMessages,
    setSessionMessages:
      setSessionMessages as unknown as UseExternalMessageUpdatesArgs['setSessionMessages'],
  });

  // Message processor hook
  useMessageProcessor({
    messages: messages as unknown as UseMessageProcessorArgs['messages'],
    currentSessionId,
    selectedSession,
    processingSessions,
    isLoading,
    pendingViewSessionRef:
      pendingViewSessionRef as unknown as UseMessageProcessorArgs['pendingViewSessionRef'],
    isSystemSessionChangeRef,
    provider,
    selectedProject,
    autoScrollToBottom,
    scrollContainerRef,
    isNearBottom: isNearBottom as unknown as UseMessageProcessorArgs['isNearBottom'],
    scrollToBottom,
    chatMessages: chatMessages as unknown as UseMessageProcessorArgs['chatMessages'],
    loadSessionMessages:
      loadSessionMessages as unknown as UseMessageProcessorArgs['loadSessionMessages'],
    loadCursorSessionMessages:
      loadCursorSessionMessages as unknown as UseMessageProcessorArgs['loadCursorSessionMessages'],
    authenticatedFetch:
      authenticatedFetch as unknown as UseMessageProcessorArgs['authenticatedFetch'],
    decodeHtmlEntities,
    safeJsonParse,
    streamBufferRef,
    streamTimerRef: streamTimerRef as unknown as UseMessageProcessorArgs['streamTimerRef'],
    processedMessagesCountRef,
    setIsLoading,
    setCanAbortSession,
    setChatMessages: setChatMessages as unknown as UseMessageProcessorArgs['setChatMessages'],
    setPendingPermissionRequests:
      setPendingPermissionRequests as unknown as UseMessageProcessorArgs['setPendingPermissionRequests'],
    setCurrentSessionId,
    setIsSystemSessionChange,
    setTokenBudget: setTokenBudget as unknown as UseMessageProcessorArgs['setTokenBudget'],
    setStreamingMessage,
    setStreamingThinking,
    setClaudeStatus: setClaudeStatus as unknown as UseMessageProcessorArgs['setClaudeStatus'],
    setShowPermissionBanner,
    onReplaceTemporarySession,
    onNavigateToSession,
    onSessionInactive,
    onSessionNotProcessing,
  });

  // Textarea effects hook
  useTextareaEffects({
    textareaRef,
    input,
    setIsTextareaExpanded,
  });

  // When the user navigates to a specific session, clear any pending "new session" marker
  useEffect(() => {
    if (selectedSession?.id) {
      pendingViewSessionRef.current = null;
    }
  }, [selectedSession?.id]);

  // Update chatMessages when convertedMessages changes
  // Remove isLoading from dependencies to prevent chatMessages from being reset
  // when Claude finishes thinking (isLoading changes from true to false)
  useEffect(() => {
    if (sessionMessages.length > 0) {
      setChatMessages(convertedMessages as unknown as MessageComponentMessage[]);
    }
  }, [convertedMessages, sessionMessages]);

  // Notify parent when input focus changes
  useEffect(() => {
    if (onInputFocusChange) {
      onInputFocusChange(isInputFocused);
    }
  }, [isInputFocused, onInputFocusChange]);

  // Persist input draft to localStorage
  useEffect(() => {
    if (selectedProject && input !== '') {
      safeLocalStorage.setItem(`draft_input_${selectedProject.name}`, input);
    } else if (selectedProject && input === '') {
      safeLocalStorage.removeItem(`draft_input_${selectedProject.name}`);
    }
  }, [input, selectedProject]);

  const selectedProjectName = selectedProject?.name;

  // Load saved state when project changes
  useEffect(() => {
    if (!selectedProjectName) return;

    const savedInput = safeLocalStorage.getItem(`draft_input_${selectedProjectName}`) || '';
    if (savedInput !== input) {
      setInput(savedInput);
    }
  }, [input, selectedProjectName]);

  // Load token usage when session changes for Claude sessions only
  useEffect(() => {
    const sessionId = selectedSession?.id;
    if (
      !selectedProjectName ||
      !sessionId ||
      (typeof sessionId === 'string' && sessionId.startsWith('new-session-'))
    ) {
      setTokenBudget(null);
      return;
    }

    const sessionProvider = selectedSession.provider || 'claude';

    // Skip for Codex (included in messages) and Cursor (not supported)
    if (sessionProvider !== 'claude') {
      return;
    }

    // Fetch token usage for Claude sessions
    const fetchInitialTokenUsage = async () => {
      try {
        const encodedProjectName = encodeURIComponent(selectedProjectName);
        const encodedSessionId = encodeURIComponent(selectedSession.id);
        const url = `/api/projects/${encodedProjectName}/sessions/${encodedSessionId}/token-usage`;
        const response = await authenticatedFetch(url);
        if (response.ok) {
          const data = await response.json();
          setTokenBudget(data);
        } else {
          setTokenBudget(null);
        }
      } catch (error) {
        console.error('Failed to fetch initial token usage:', error);
      }
    };

    fetchInitialTokenUsage();
  }, [selectedProjectName, selectedSession?.id, selectedSession?.provider]);

  // Memoized diff calculation to prevent recalculating on every render
  const createDiff = useMemo(() => {
    const cache = new Map<string, ReturnType<typeof calculateDiff>>();
    return (oldStr: string, newStr: string) => {
      const key = `${oldStr.length}-${newStr.length}-${oldStr.slice(0, 50)}`;
      if (cache.has(key)) {
        return cache.get(key);
      }

      const result = calculateDiff(oldStr, newStr);
      cache.set(key, result);
      if (cache.size > 100) {
        const firstKey = cache.keys().next().value;
        if (firstKey) cache.delete(firstKey);
      }
      return result;
    };
  }, []);

  // Show messages with pagination support
  const visibleMessages = useMemo(() => {
    const usedPagination = totalMessages > MESSAGES_PER_PAGE;
    if (hasMoreMessages || usedPagination || chatMessages.length <= visibleMessageCount) {
      return chatMessages;
    }
    return chatMessages.slice(-visibleMessageCount);
  }, [chatMessages, visibleMessageCount, hasMoreMessages, totalMessages]);

  // Load earlier messages by increasing the visible message count
  const loadEarlierMessages = useCallback(() => {
    setVisibleMessageCount((prevCount) => prevCount + 100);
  }, []);

  // Don't render if no project is selected
  if (!selectedProject) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center text-gray-500 dark:text-gray-400">
          <p>Select a project to start chatting with Claude</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <style>
        {`
          details[open] .details-chevron {
            transform: rotate(180deg);
          }
        `}
      </style>
      <div className="h-full flex flex-col">
        {/* Messages Area - Scrollable Middle Section */}
        <div
          ref={scrollContainerRef}
          onWheel={handleScroll}
          onTouchMove={handleScroll}
          className="flex-1 overflow-y-auto overflow-x-hidden px-0 py-3 sm:p-4 space-y-3 sm:space-y-4 relative"
        >
          {isLoadingSessionMessages && chatMessages.length === 0 ? (
            <div className="text-center text-gray-500 dark:text-gray-400 mt-8">
              <div className="flex items-center justify-center space-x-2">
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-400"></div>
                <p>{t('session.loading.sessionMessages')}</p>
              </div>
            </div>
          ) : chatMessages.length === 0 ? (
            <EmptyStateView
              selectedSession={selectedSession}
              currentSessionId={currentSessionId}
              provider={provider}
              setProvider={setProvider}
              claudeModel={claudeModel}
              setClaudeModel={setClaudeModel}
              cursorModel={cursorModel}
              setCursorModel={setCursorModel}
              codexModel={codexModel}
              setCodexModel={setCodexModel}
              textareaRef={textareaRef}
              setInput={setInput}
              onShowAllTasks={onShowAllTasks}
            />
          ) : (
            <>
              <PaginationIndicators
                isLoadingMoreMessages={isLoadingMoreMessages}
                hasMoreMessages={hasMoreMessages}
                totalMessages={totalMessages}
                sessionMessagesCount={sessionMessages.length}
                chatMessagesCount={chatMessages.length}
                visibleMessageCount={visibleMessageCount}
                onLoadEarlierMessages={loadEarlierMessages}
              />

              {visibleMessages.map((message, index) => {
                const prevMessage = index > 0 ? visibleMessages[index - 1] : null;

                return (
                  <MessageComponent
                    key={message.id || `msg-${index}`}
                    message={message}
                    index={index}
                    prevMessage={prevMessage ?? undefined}
                    createDiff={createDiff}
                    onFileOpen={handleFileOpenWithImages}
                    onShowSettings={onShowSettings}
                    onGrantToolPermission={
                      handleGrantToolPermission as unknown as React.ComponentProps<
                        typeof MessageComponent
                      >['onGrantToolPermission']
                    }
                    autoExpandTools={autoExpandTools}
                    showRawParameters={showRawParameters}
                    showThinking={showThinking}
                    selectedProject={selectedProject}
                    provider={provider}
                    onRegisterImage={registerImagePath}
                    onPreviewImage={setGlobalPreviewImage}
                  />
                );
              })}
            </>
          )}

          {isLoading && <ThinkingIndicator />}

          <div ref={messagesEndRef} />
        </div>

        {/* Input Area - Fixed Bottom */}
        <div
          className={`p-2 sm:p-4 md:p-4 flex-shrink-0 ${
            isInputFocused ? 'pb-2 sm:pb-4 md:pb-6' : 'pb-2 sm:pb-4 md:pb-6'
          }`}
        >
          <div className="flex-1">
            <ClaudeStatus
              status={
                claudeStatus as unknown as React.ComponentProps<typeof ClaudeStatus>['status']
              }
              isLoading={isLoading}
              onAbort={handleAbortSession}
              provider={provider}
              showThinking={showThinking}
              isFocused={isFocused}
            >
              <StatusBarControls
                provider={provider}
                permissionMode={permissionMode}
                onModeSwitch={handleModeSwitch}
                thinkingMode={thinkingMode}
                onThinkingModeChange={
                  setThinkingMode as unknown as React.ComponentProps<
                    typeof StatusBarControls
                  >['onThinkingModeChange']
                }
                tokenBudget={tokenUsage}
                showCommandMenu={showCommandMenu}
                onToggleCommandMenu={() => {
                  const isOpening = !showCommandMenu;
                  setShowCommandMenu(isOpening);
                  setCommandQuery('');
                  setSelectedCommandIndex(-1);
                  if (isOpening) {
                    setFilteredCommands(slashCommands);
                  }
                  if (textareaRef.current) {
                    textareaRef.current.focus();
                  }
                }}
                slashCommands={slashCommands}
                variant="dark"
              />
            </ClaudeStatus>
            {/* End Session button - shows when session exists but not loading (stuck state) */}
            {!isLoading && (currentSessionId || selectedSession?.id) && chatMessages.length > 0 && (
              <IdleSessionBar
                currentSessionId={currentSessionId ?? undefined}
                selectedSession={selectedSession}
                provider={provider}
                permissionMode={permissionMode}
                onModeSwitch={handleModeSwitch}
                thinkingMode={thinkingMode}
                onThinkingModeChange={setThinkingMode}
                tokenBudget={tokenUsage}
                showCommandMenu={showCommandMenu}
                onToggleCommandMenu={() => {
                  const isOpening = !showCommandMenu;
                  setShowCommandMenu(isOpening);
                  setCommandQuery('');
                  setSelectedCommandIndex(-1);
                  if (isOpening) {
                    setFilteredCommands(slashCommands);
                  }
                  if (textareaRef.current) {
                    textareaRef.current.focus();
                  }
                }}
                slashCommands={slashCommands}
                onEndSession={handleEndSession}
              />
            )}
          </div>
          {/* Permission Mode Selector with scroll to bottom button - Above input, clickable for mobile */}
          <div ref={inputContainerRef} className="max-w-4xl mx-auto mb-3">
            <PermissionBanner
              pendingPermissionRequests={pendingPermissionRequests}
              currentSessionId={currentSessionId ?? undefined}
              selectedSession={selectedSession}
              isLoading={isLoading}
              pendingViewSessionRef={pendingViewSessionRef}
              handlePermissionDecision={handlePermissionDecision}
              provider={provider}
            />

            {/* Mode selector row - hidden when loading or session is idle (controls shown in status bar) */}
            {!isLoading &&
              !((currentSessionId || selectedSession?.id) && chatMessages.length > 0) && (
                <ModeControlsRow
                  provider={provider}
                  permissionMode={permissionMode}
                  onModeSwitch={handleModeSwitch}
                  thinkingMode={thinkingMode}
                  onThinkingModeChange={setThinkingMode}
                  tokenBudget={tokenUsage}
                  showCommandMenu={showCommandMenu}
                  onToggleCommandMenu={() => {
                    const isOpening = !showCommandMenu;
                    setShowCommandMenu(isOpening);
                    setCommandQuery('');
                    setSelectedCommandIndex(-1);
                    if (isOpening) {
                      setFilteredCommands(slashCommands);
                    }
                    if (textareaRef.current) {
                      textareaRef.current.focus();
                    }
                  }}
                  slashCommands={slashCommands}
                  input={input}
                  onClearInput={(e: React.MouseEvent) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setInput('');
                    if (textareaRef.current) {
                      textareaRef.current.style.height = 'auto';
                      textareaRef.current.focus();
                    }
                    setIsTextareaExpanded(false);
                  }}
                  textareaRef={textareaRef}
                  isTextareaExpanded={isTextareaExpanded}
                  setIsTextareaExpanded={setIsTextareaExpanded}
                  isUserScrolledUp={isUserScrolledUp}
                  chatMessagesCount={chatMessages.length}
                  onScrollToBottom={scrollToBottom}
                />
              )}
          </div>

          <ChatInput
            selectedProject={selectedProject}
            selectedSession={selectedSession}
            currentSessionId={currentSessionId}
            input={input}
            setInput={setInput}
            isLoading={isLoading}
            setIsLoading={setIsLoading}
            provider={provider}
            sendMessage={sendMessage}
            onSessionActive={onSessionActive}
            onNavigateToSession={onNavigateToSession}
            chatMessages={
              chatMessages as unknown as React.ComponentProps<typeof ChatInput>['chatMessages']
            }
            setChatMessages={
              setChatMessages as unknown as React.ComponentProps<
                typeof ChatInput
              >['setChatMessages']
            }
            scrollToBottom={scrollToBottom}
            cursorModel={cursorModel}
            codexModel={codexModel}
            claudeModel={claudeModel}
            tokenBudget={tokenUsage}
            permissionMode={permissionMode}
            setPermissionMode={setPermissionMode}
            sendByCtrlEnter={sendByCtrlEnter}
            thinkingMode={thinkingMode}
            setThinkingMode={setThinkingMode}
            pendingViewSessionRef={pendingViewSessionRef}
            onInputFocusChange={onInputFocusChange}
            safeLocalStorage={safeLocalStorage}
            isTextareaExpanded={isTextareaExpanded}
            setIsTextareaExpanded={setIsTextareaExpanded}
          />
        </div>
      </div>

      {/* Global image preview modal - unified style with ImageViewer */}
      <ImagePreviewModal image={globalPreviewImage} onClose={() => setGlobalPreviewImage(null)} />
    </>
  );
};

export default React.memo(ChatInterface);
