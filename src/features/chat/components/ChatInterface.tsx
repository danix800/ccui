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
 * 2. session-created handler - Replaces temporary session ID with real WebSocket session ID
 * 3. claude-complete handler - Marks session as inactive when conversation finishes
 * 4. session-aborted handler - Marks session as inactive when conversation is aborted
 *
 * This ensures uninterrupted chat experience by coordinating with App.jsx to pause sidebar updates.
 */

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';

import MessageComponent from './MessageComponent';
import ChatInput from './ChatInput';
import PermissionBanner from './PermissionBanner';

import { useTranslation } from 'react-i18next';

/** Local Session type compatible with hooks */
interface SessionType {
  id: string | number;
  session_id?: string;
  name?: string;
  projectId?: string | number;
  projectPath?: string;
  status?: string;
  __provider?: string;
  [key: string]: unknown;
}

/** Local Project type compatible with hooks */
interface ProjectType {
  id?: string | number;
  name: string;
  path: string;
  fullPath?: string;
  displayName?: string;
  [key: string]: unknown;
}

/** Local Message type compatible with hooks */
interface MessageType {
  id?: string | number;
  role: string;
  content: string | unknown[];
  timestamp?: string;
  type?: string;
  [key: string]: unknown;
}

interface ChatInterfaceProps {
  selectedProject: ProjectType | null;
  selectedSession: SessionType | null;
  ws: WebSocket | null;
  sendMessage: (message: unknown) => void;
  messages: MessageType[];

  // File handling
  onFileOpen: (filePath: string, diffInfo?: any, imageList?: any) => void;

  // Input focus
  onInputFocusChange?: (focused: boolean) => void;

  // Session Protection Props - properly typed
  onSessionActive: (sessionId: string) => void;
  onSessionInactive: (sessionId: string) => void;
  onSessionProcessing: (sessionId: string) => void;
  onSessionNotProcessing: (sessionId: string) => void;
  processingSessions: Set<string>;
  onReplaceTemporarySession: (tempId: string, realId: string) => void;

  // Navigation and settings
  onNavigateToSession: (sessionId: string) => void;
  onShowSettings: () => void;
  onShowAllTasks?: () => void;
  onTaskClick?: (task: any) => void;

  // Chat settings
  autoExpandTools: boolean;
  showRawParameters: boolean;
  showThinking: boolean;
  autoScrollToBottom: boolean;
  sendByCtrlEnter: boolean;

  // External updates
  externalMessageUpdate: any;

  // Panel-specific props (for split view)
  panelId?: string;
  isFocused?: boolean;
}

import ClaudeStatus from '../../../components/ClaudeStatus';
import { thinkingModes } from '../../../components/ThinkingModeSelector';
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

import EmptyStateView from './EmptyStateView';
import IdleSessionBar from './IdleSessionBar';
import ImagePreviewModal from './ImagePreviewModal';
import ModeControlsRow from './ModeControlsRow';
import PaginationIndicators from './PaginationIndicators';
import StatusBarControls from './StatusBarControls';
import ThinkingIndicator from './ThinkingIndicator';

// Constants
const MESSAGES_PER_PAGE = 100;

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
  const [input, setInput] = useState<any>(() => {
    if (typeof window !== 'undefined' && selectedProject) {
      return safeLocalStorage.getItem(`draft_input_${selectedProject.name}`) || '';
    }
    return '';
  });
  const [chatMessages, setChatMessages] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [currentSessionId, setCurrentSessionId] = useState<any>(selectedSession?.id || null);
  const [tokenBudget, setTokenBudget] = useState<any | null>(null);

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
  } = useSessionMessages(setTokenBudget);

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
    selectedSession: selectedSession as any,
    selectedProject: selectedProject as any,
    loadSessionMessages: loadSessionMessages as any,
    setSessionMessages: setSessionMessages as any,
    setIsUserScrolledUp,
    chatMessages: chatMessages as any,
    autoScrollToBottom,
    isUserScrolledUp,
    isLoadingSessionRef,
  });

  // Global image preview state for unified preview experience
  const [globalPreviewImage, setGlobalPreviewImage] = useState<any | null>(null);
  // Track whether we've done the initial message load for this component instance
  const hasInitialLoadRef = useRef<boolean>(false);
  const [isInputFocused, _setIsInputFocused] = useState<boolean>(false);

  const [_isSystemSessionChange, setIsSystemSessionChange] = useState<boolean>(false);
  // Ref to track system session change without triggering useEffect re-runs
  const isSystemSessionChangeRef = useRef<boolean>(false);
  const [permissionMode, setPermissionMode] = useState<string>('default');
  // In-memory queue of tool permission prompts for the current UI view
  const [pendingPermissionRequests, setPendingPermissionRequests] = useState<any[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  // Track the number of processed WebSocket messages to handle batched updates
  const processedMessagesCountRef = useRef<number>(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inputContainerRef = useRef<HTMLDivElement>(null);
  // Streaming throttle buffers
  const streamBufferRef = useRef<string>('');
  const streamTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Track the session that this view expects when starting a brand-new chat
  const pendingViewSessionRef = useRef<string | null>(null);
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
  const [claudeStatus, setClaudeStatus] = useState<any | null>(null);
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
  } = useProviderState(selectedSession as any, setPendingPermissionRequests);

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
    selectedProject as any,
    currentSessionId,
    provider,
    cursorModel,
    claudeModel,
    tokenBudget,
    input,
    setInput,
    setChatMessages as any,
    setSessionMessages as any,
    onFileOpen,
    onShowSettings
  );

  // File management hook
  useFileManagement(selectedProject as any, setFileList);

  // Image tracking hook
  const { registerImagePath, handleFileOpenWithImages } = useImageTracking({
    selectedSession: selectedSession as any,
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
    selectedSession: selectedSession as any,
    currentSessionId,
    pendingPermissionRequests,
    isLoading,
    provider,
    sendMessage,
    setPermissionMode,
    setPendingPermissionRequests,
    setIsLoading,
    setCanAbortSession,
    setClaudeStatus,
  });

  // Session actions hook
  const {
    handleNewSession: _handleNewSession,
    handleAbortSession,
    handleModeSwitch,
    handleEndSession,
  } = useSessionActions({
    currentSessionId,
    selectedSession: selectedSession as any,
    processingSessions,
    isLoading,
    canAbortSession,
    provider,
    permissionMode,
    sendMessage,
    onSessionProcessing,
    setChatMessages: setChatMessages as any,
    setInput,
    setIsLoading,
    setCanAbortSession,
    setPermissionMode,
    setClaudeStatus,
  });

  // Session loader hook
  useSessionLoader({
    selectedSession: selectedSession as any,
    selectedProject: selectedProject as any,
    currentSessionId,
    ws,
    sendMessage,
    loadCursorSessionMessages: loadCursorSessionMessages as any,
    loadSessionMessages: loadSessionMessages as any,
    convertSessionMessages: convertSessionMessages as any,
    resetStreamingState,
    hasInitialLoadRef,
    loadingTargetSessionIdRef,
    isLoadingSessionRef,
    isSystemSessionChangeRef,
    messagesOffsetRef,
    pendingViewSessionRef: pendingViewSessionRef as any,
    setChatMessages: setChatMessages as any,
    setSessionMessages: setSessionMessages as any,
    setClaudeStatus,
    setCanAbortSession,
    setIsLoading,
    setMessagesOffset,
    setHasMoreMessages,
    setTotalMessages,
    setTokenBudget,
    setCurrentSessionId,
    setIsSystemSessionChange,
  });

  // External message updates hook
  useExternalMessageUpdates({
    externalMessageUpdate,
    selectedSession: selectedSession as any,
    selectedProject: selectedProject as any,
    loadCursorSessionMessages: loadCursorSessionMessages as any,
    loadSessionMessages: loadSessionMessages as any,
    convertSessionMessages: convertSessionMessages as any,
    loadingTargetSessionIdRef,
    messagesOffsetRef,
    autoScrollToBottom,
    isNearBottom: isNearBottom as any,
    scrollToBottom,
    setChatMessages: setChatMessages as any,
    setSessionMessages: setSessionMessages as any,
  });

  // Message processor hook
  useMessageProcessor({
    messages: messages as any,
    currentSessionId,
    selectedSession: selectedSession as any,
    processingSessions,
    isLoading,
    pendingViewSessionRef: pendingViewSessionRef as any,
    isSystemSessionChangeRef,
    provider,
    selectedProject: selectedProject as any,
    autoScrollToBottom,
    scrollContainerRef,
    isNearBottom: isNearBottom as any,
    scrollToBottom,
    chatMessages: chatMessages as any,
    loadSessionMessages: loadSessionMessages as any,
    loadCursorSessionMessages: loadCursorSessionMessages as any,
    authenticatedFetch: authenticatedFetch as any,
    decodeHtmlEntities,
    safeJsonParse,
    streamBufferRef,
    streamTimerRef: streamTimerRef as any,
    processedMessagesCountRef,
    setIsLoading,
    setCanAbortSession,
    setChatMessages: setChatMessages as any,
    setPendingPermissionRequests,
    setCurrentSessionId,
    setIsSystemSessionChange,
    setTokenBudget,
    setStreamingMessage,
    setStreamingThinking,
    setClaudeStatus,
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
      setChatMessages(convertedMessages);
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

  // Load saved state when project changes
  useEffect(() => {
    if (selectedProject) {
      const savedInput = safeLocalStorage.getItem(`draft_input_${selectedProject.name}`) || '';
      if (savedInput !== input) {
        setInput(savedInput);
      }
    }
  }, [selectedProject?.name]);

  // Load token usage when session changes for Claude sessions only
  useEffect(() => {
    const sessionId = selectedSession?.id;
    if (
      !selectedProject ||
      !sessionId ||
      (typeof sessionId === 'string' && sessionId.startsWith('new-session-'))
    ) {
      setTokenBudget(null);
      return;
    }

    const sessionProvider = selectedSession.__provider || 'claude';

    // Skip for Codex (included in messages) and Cursor (not supported)
    if (sessionProvider !== 'claude') {
      return;
    }

    // Fetch token usage for Claude sessions
    const fetchInitialTokenUsage = async () => {
      try {
        const encodedProjectName = encodeURIComponent(selectedProject.name);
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
  }, [selectedSession?.id, selectedSession?.__provider, selectedProject?.path]);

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
              selectedSession={selectedSession as any}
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
                    message={message as any}
                    index={index}
                    prevMessage={prevMessage as any}
                    createDiff={createDiff}
                    onFileOpen={handleFileOpenWithImages as any}
                    onShowSettings={onShowSettings}
                    onGrantToolPermission={handleGrantToolPermission as any}
                    autoExpandTools={autoExpandTools as any}
                    showRawParameters={showRawParameters}
                    showThinking={showThinking}
                    selectedProject={selectedProject as any}
                    provider={provider}
                    onRegisterImage={registerImagePath as any}
                    onPreviewImage={setGlobalPreviewImage as any}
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
              status={claudeStatus}
              isLoading={isLoading}
              onAbort={handleAbortSession}
              provider={provider as any}
              showThinking={showThinking}
              isFocused={isFocused}
            >
              <StatusBarControls
                provider={provider}
                permissionMode={permissionMode}
                onModeSwitch={handleModeSwitch}
                thinkingMode={thinkingMode}
                onThinkingModeChange={setThinkingMode as any}
                tokenBudget={tokenBudget}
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
                currentSessionId={currentSessionId}
                selectedSession={selectedSession as any}
                provider={provider}
                permissionMode={permissionMode}
                onModeSwitch={handleModeSwitch}
                thinkingMode={thinkingMode}
                onThinkingModeChange={setThinkingMode as any}
                tokenBudget={tokenBudget}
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
              currentSessionId={currentSessionId}
              selectedSession={selectedSession as any}
              isLoading={isLoading}
              pendingViewSessionRef={pendingViewSessionRef as any}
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
                  onThinkingModeChange={setThinkingMode as any}
                  tokenBudget={tokenBudget}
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
            selectedProject={selectedProject as any}
            selectedSession={selectedSession as any}
            currentSessionId={currentSessionId}
            input={input}
            setInput={setInput}
            isLoading={isLoading}
            setIsLoading={setIsLoading}
            provider={provider}
            sendMessage={sendMessage}
            onSessionActive={onSessionActive}
            chatMessages={chatMessages as any}
            setChatMessages={setChatMessages as any}
            scrollToBottom={scrollToBottom}
            cursorModel={cursorModel}
            codexModel={codexModel}
            claudeModel={claudeModel}
            tokenBudget={tokenBudget}
            permissionMode={permissionMode}
            setPermissionMode={setPermissionMode}
            sendByCtrlEnter={sendByCtrlEnter}
            thinkingMode={thinkingMode}
            setThinkingMode={setThinkingMode}
            thinkingModes={thinkingModes}
            pendingViewSessionRef={pendingViewSessionRef as any}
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
