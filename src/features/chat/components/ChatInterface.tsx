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

import React, { useState, useEffect, useRef, useMemo, useCallback, memo } from 'react';
import MessageComponent from './MessageComponent';
import ChatInput from './ChatInput';
import PermissionBanner from './PermissionBanner';
import { useTranslation } from 'react-i18next';
import { calculateDiff } from '../../../utils/diffUtils';
import { useSessionMessages } from '../hooks/useSessionMessages';
import { useChatScroll, useTextareaEffects } from '../hooks/useChatScroll';
import { useFileMentions } from '../../../hooks/useFileMentions';
import { useProviderState } from '../../../hooks/useProviderState';
import { useCommandHandling } from '../../../hooks/useCommandHandling';
import { useFileManagement } from '../../../hooks/useFileOperations';
import { useSessionLoader, useExternalMessageUpdates } from '../hooks/useSessionLoader';
import { useMessageProcessor } from '../hooks/useMessageProcessor';
import { usePermissionHandling } from '../../../hooks/usePermissions';
import { useSessionActions } from '../hooks/useSessionActions';
import { useImageTracking } from '../../../hooks/useImageOperations';
import EmptyStateView from './EmptyStateView';
import ThinkingIndicator from './ThinkingIndicator';
import IdleSessionBar from './IdleSessionBar';
import ImagePreviewModal from './ImagePreviewModal';
import PaginationIndicators from './PaginationIndicators';
import ModeControlsRow from './ModeControlsRow';
import StatusBarControls from './StatusBarControls';
import type { Message, Model, Permission, Project, Provider, Session, Task, User } from '../../../types/domain';

interface ChatInterfaceProps {
  selectedProject: Project | null;
  selectedSession: Session | null;
  ws: WebSocket | null;
  sendMessage: (message: any) => void;
  messages: Message[];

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
import { authenticatedFetch } from '../../../utils/api';
import { thinkingModes } from '../../../components/ThinkingModeSelector';
import { decodeHtmlEntities } from '../../../utils/htmlUtils';

import { safeJsonParse } from '../../../lib/utils.js';
import { safeLocalStorage } from '../../../utils/storageManager';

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
const ChatInterface: React.FC<ChatInterfaceProps> = ({  selectedProject, selectedSession, ws, sendMessage, messages, onFileOpen, onInputFocusChange, onSessionActive, onSessionInactive, onSessionProcessing, onSessionNotProcessing, processingSessions, onReplaceTemporarySession, onNavigateToSession, onShowSettings, autoExpandTools, showRawParameters, showThinking, autoScrollToBottom, sendByCtrlEnter, externalMessageUpdate, onTaskClick, onShowAllTasks, panelId, isFocused = true  }) => {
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
    messagesOffset,
    messagesOffsetRef,
    hasMoreMessages,
    totalMessages,
    convertedMessages,
    convertSessionMessages,
    loadSessionMessages,
    loadCursorSessionMessages,
    setIsLoadingSessionMessages,
    setIsLoadingMoreMessages,
    setMessagesOffset,
    setHasMoreMessages,
    setTotalMessages
  } = useSessionMessages(setTokenBudget);

  // Refs needed by scroll management (must be declared before useChatScroll)
  const isLoadingSessionRef = useRef<HTMLDivElement>(false);

  // Scroll management hook (consolidated from useScrollManagement + useScrollEffects)
  const [isUserScrolledUp, setIsUserScrolledUp] = useState<boolean>(false);
  const {
    scrollContainerRef,
    scrollToBottom,
    isNearBottom,
    navigateUserMessages,
    handleScroll,
    loadingTargetSessionIdRef
  } = useChatScroll({
    hasMoreMessages,
    isLoadingMoreMessages,
    selectedSession,
    selectedProject,
    loadSessionMessages,
    setSessionMessages,
    setIsUserScrolledUp,
    chatMessages,
    autoScrollToBottom,
    isUserScrolledUp,
    isLoadingSessionRef
  });

  // Global image preview state for unified preview experience
  const [globalPreviewImage, setGlobalPreviewImage] = useState<any | null>(null);
  // Track whether we've done the initial message load for this component instance
  const hasInitialLoadRef = useRef<HTMLDivElement>(false);
  const [isInputFocused, setIsInputFocused] = useState<boolean>(false);
  const [isSystemSessionChange, setIsSystemSessionChange] = useState<boolean>(false);
  // Ref to track system session change without triggering useEffect re-runs
  const isSystemSessionChangeRef = useRef<HTMLDivElement>(false);
  const [permissionMode, setPermissionMode] = useState<string>('default');
  // In-memory queue of tool permission prompts for the current UI view
  const [pendingPermissionRequests, setPendingPermissionRequests] = useState<any[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  // Track the number of processed WebSocket messages to handle batched updates
  const processedMessagesCountRef = useRef<HTMLDivElement>(0);
  const textareaRef = useRef<HTMLDivElement>(null);
  const inputContainerRef = useRef<HTMLDivElement>(null);
  // Streaming throttle buffers
  const streamBufferRef = useRef<HTMLDivElement>('');
  const streamTimerRef = useRef<HTMLDivElement>(null);
  // Track the session that this view expects when starting a brand-new chat
  const pendingViewSessionRef = useRef<HTMLDivElement>(null);
  const [cursorPosition, setCursorPosition] = useState<number>(0);

  // File mentions hook
  const {
    showFileDropdown,
    fileList,
    fileMentions,
    filteredFiles,
    selectedFileIndex,
    atSymbolPosition,
    activeFileMentions,
    sortedFileMentions,
    fileMentionRegex,
    fileMentionSet,
    setShowFileDropdown,
    setFileList,
    setFileMentions,
    setFilteredFiles,
    setSelectedFileIndex,
    setAtSymbolPosition
  } = useFileMentions(input, cursorPosition);

  const [canAbortSession, setCanAbortSession] = useState<boolean>(false);
  const [isTextareaExpanded, setIsTextareaExpanded] = useState<boolean>(false);
  const [visibleMessageCount, setVisibleMessageCount] = useState<number>(100);
  const [claudeStatus, setClaudeStatus] = useState<any | null>(null);
  const [thinkingMode, setThinkingMode] = useState<string>('none');
  // Streaming status display
  const [streamingMessage, setStreamingMessage] = useState<string>('');
  const [streamingThinking, setStreamingThinking] = useState<string>('');
  // Permission banner visibility
  const [showPermissionBanner, setShowPermissionBanner] = useState<boolean>(false);

  // Provider state hook
  const {
    provider,
    cursorModel,
    claudeModel,
    codexModel,
    setProvider,
    setCursorModel,
    setClaudeModel,
    setCodexModel
  } = useProviderState(selectedSession, setPendingPermissionRequests);

  // Command handling hook
  const {
    showCommandMenu,
    slashCommands,
    filteredCommands,
    commandQuery,
    selectedCommandIndex,
    commandQueryTimerRef,
    setShowCommandMenu,
    setSlashCommands,
    setFilteredCommands,
    setCommandQuery,
    setSelectedCommandIndex,
    executeCommand,
    selectCommand,
    toggleCommandMenu
  } = useCommandHandling(selectedProject, currentSessionId, provider, cursorModel, claudeModel, tokenBudget, input, setInput, setChatMessages, setSessionMessages, onFileOpen, onShowSettings);

  // File management hook
  useFileManagement(selectedProject, setFileList);

  // Image tracking hook
  const {
    registerImagePath,
    handleFileOpenWithImages
  } = useImageTracking({ selectedSession, onFileOpen });

  // Reset streaming state helper
  const resetStreamingState = useCallback(() => {
    if (streamTimerRef.current) {
      clearTimeout(streamTimerRef.current);
      streamTimerRef.current = null;
    }
    streamBufferRef.current = '';
  }, []);

  // Permission handling hook
  const {
    handleGrantToolPermission,
    handlePermissionDecision
  } = usePermissionHandling({
    selectedSession,
    currentSessionId,
    pendingPermissionRequests,
    isLoading,
    provider,
    sendMessage,
    setPermissionMode,
    setPendingPermissionRequests,
    setIsLoading,
    setCanAbortSession,
    setClaudeStatus
  });

  // Session actions hook
  const {
    handleNewSession,
    handleAbortSession,
    handleModeSwitch,
    handleEndSession
  } = useSessionActions({
    currentSessionId,
    selectedSession,
    processingSessions,
    isLoading,
    canAbortSession,
    provider,
    permissionMode,
    sendMessage,
    onSessionProcessing,
    setChatMessages,
    setInput,
    setIsLoading,
    setCanAbortSession,
    setPermissionMode,
    setClaudeStatus
  });

  // Session loader hook
  useSessionLoader({
    selectedSession,
    selectedProject,
    currentSessionId,
    ws,
    sendMessage,
    loadCursorSessionMessages,
    loadSessionMessages,
    convertSessionMessages,
    resetStreamingState,
    hasInitialLoadRef,
    loadingTargetSessionIdRef,
    isLoadingSessionRef,
    isSystemSessionChangeRef,
    messagesOffsetRef,
    pendingViewSessionRef,
    setChatMessages,
    setSessionMessages,
    setClaudeStatus,
    setCanAbortSession,
    setIsLoading,
    setMessagesOffset,
    setHasMoreMessages,
    setTotalMessages,
    setTokenBudget,
    setCurrentSessionId,
    setIsSystemSessionChange
  });

  // External message updates hook
  useExternalMessageUpdates({
    externalMessageUpdate,
    selectedSession,
    selectedProject,
    loadCursorSessionMessages,
    loadSessionMessages,
    convertSessionMessages,
    loadingTargetSessionIdRef,
    messagesOffsetRef,
    autoScrollToBottom,
    isNearBottom,
    scrollToBottom,
    setChatMessages,
    setSessionMessages
  });

  // Message processor hook
  useMessageProcessor({
    messages,
    currentSessionId,
    selectedSession,
    processingSessions,
    isLoading,
    pendingViewSessionRef,
    isSystemSessionChangeRef,
    provider,
    selectedProject,
    autoScrollToBottom,
    scrollContainerRef,
    isNearBottom,
    scrollToBottom,
    chatMessages,
    loadSessionMessages,
    loadCursorSessionMessages,
    authenticatedFetch,
    decodeHtmlEntities,
    safeJsonParse,
    streamBufferRef,
    streamTimerRef,
    processedMessagesCountRef,
    setIsLoading,
    setCanAbortSession,
    setChatMessages,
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
    onSessionNotProcessing
  });

  // Textarea effects hook
  useTextareaEffects({
    textareaRef,
    input,
    setIsTextareaExpanded
  });

  // When the user navigates to a specific session, clear any pending "new session" marker
  useEffect(() => {
    if (selectedSession?.id) {
      pendingViewSessionRef.current = null;
    }
  }, [selectedSession?.id]);

  // Update chatMessages when convertedMessages changes
  useEffect(() => {
    if (sessionMessages.length > 0 && !isLoading) {
      setChatMessages(convertedMessages);
    }
  }, [convertedMessages, sessionMessages, isLoading]);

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
    if (!selectedProject || !selectedSession?.id || selectedSession.id.startsWith('new-session-')) {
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
    const cache = new Map();
    return (oldStr, newStr) => {
      const key = `${oldStr.length}-${newStr.length}-${oldStr.slice(0, 50)}`;
      if (cache.has(key)) {
        return cache.get(key);
      }

      const result = calculateDiff(oldStr, newStr);
      cache.set(key, result);
      if (cache.size > 100) {
        const firstKey = cache.keys().next().value;
        cache.delete(firstKey);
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
    setVisibleMessageCount(prevCount => prevCount + 100);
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
                  prevMessage={prevMessage}
                  createDiff={createDiff}
                  onFileOpen={handleFileOpenWithImages}
                  onShowSettings={onShowSettings}
                  onGrantToolPermission={handleGrantToolPermission}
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
      <div className={`p-2 sm:p-4 md:p-4 flex-shrink-0 ${
        isInputFocused ? 'pb-2 sm:pb-4 md:pb-6' : 'pb-2 sm:pb-4 md:pb-6'
      }`}>

        <div className="flex-1">
              <ClaudeStatus
                status={claudeStatus}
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
                  onThinkingModeChange={setThinkingMode}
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
                  selectedSession={selectedSession}
                  provider={provider}
                  permissionMode={permissionMode}
                  onModeSwitch={handleModeSwitch}
                  thinkingMode={thinkingMode}
                  onThinkingModeChange={setThinkingMode}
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
            selectedSession={selectedSession}
            isLoading={isLoading}
            pendingViewSessionRef={pendingViewSessionRef}
            handlePermissionDecision={handlePermissionDecision}
            provider={provider}
          />

          {/* Mode selector row - hidden when loading or session is idle (controls shown in status bar) */}
          {!isLoading && !((currentSessionId || selectedSession?.id) && chatMessages.length > 0) && (
            <ModeControlsRow
              provider={provider}
              permissionMode={permissionMode}
              onModeSwitch={handleModeSwitch}
              thinkingMode={thinkingMode}
              onThinkingModeChange={setThinkingMode}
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
              onClearInput={(e) => {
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
          chatMessages={chatMessages}
          setChatMessages={setChatMessages}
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
          pendingViewSessionRef={pendingViewSessionRef}
          onInputFocusChange={onInputFocusChange}
          safeLocalStorage={safeLocalStorage}
          isTextareaExpanded={isTextareaExpanded}
          setIsTextareaExpanded={setIsTextareaExpanded}
        />
      </div>
    </div>

    {/* Global image preview modal - unified style with ImageViewer */}
    <ImagePreviewModal
      image={globalPreviewImage}
      onClose={() => setGlobalPreviewImage(null)}
    />
    </>
  );
}

export default React.memo(ChatInterface);