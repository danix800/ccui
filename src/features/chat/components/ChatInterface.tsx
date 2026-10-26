/*
 * ChatInterface.jsx - Chat Component with SessionListItem Protection Integration
 *
 * SESSION PROTECTION INTEGRATION:
 * ===============================
 *
 * This component integrates with the SessionListItem Protection System to prevent project updates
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

import { CalendarClock, Share2 } from 'lucide-react';
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Virtuoso } from 'react-virtuoso';

import ClaudeStatus from '@/components/ClaudeStatus';
import MemoryDebugWindow from '@/components/debug/MemoryDebugWindow';
import FloatingCanvas from '@/components/FloatingCanvas';
import FloatingHarness from '@/components/FloatingHarness';
import FloatingHub from '@/components/FloatingHub';
import FloatingMemory from '@/components/FloatingMemory';
import FloatingNotebook from '@/components/FloatingNotebook';
import FloatingScheduler from '@/components/FloatingScheduler';
import RewindMessageSelector from '@/components/RewindMessageSelector';
import ShareDialog from '@/components/ShareDialog';
import { BranchBanner } from '@/features/chat/components/BranchBanner';
import ChatInput from '@/features/chat/components/ChatInput';
import { LinkedSessionsPickerModal } from '@/features/chat/components/ChatInput/LinkedSessionsPicker';
import { CompactBoundaryDivider } from '@/features/chat/components/CompactBoundaryDivider';
import CompactingIndicator from '@/features/chat/components/CompactingIndicator';
import { DateSeparator } from '@/features/chat/components/DateSeparator';
import EditorPanel from '@/features/chat/components/EditorPanel';
import EmptyStateView from '@/features/chat/components/EmptyStateView';
import IdleSessionBar from '@/features/chat/components/IdleSessionBar';
import { KnowledgeInjectionCard } from '@/features/chat/components/KnowledgeInjectionCard';
import MessageComponent from '@/features/chat/components/MessageComponent';
import ModeControlsRow from '@/features/chat/components/ModeControlsRow';
import PaginationIndicators from '@/features/chat/components/PaginationIndicators';
import PermissionBanner from '@/features/chat/components/PermissionBanner';
import { SessionOutlinePanel } from '@/features/chat/components/SessionOutlinePanel';
import StatusBarControls from '@/features/chat/components/StatusBarControls';
import ThinkingIndicator from '@/features/chat/components/ThinkingIndicator';
import { useChatScroll, useTextareaEffects } from '@/features/chat/hooks/useChatScroll';
import { useInputAutoHide } from '@/features/chat/hooks/useInputAutoHide';
import { useMessageProcessor } from '@/features/chat/hooks/useMessageProcessor';
import { useSessionActions } from '@/features/chat/hooks/useSessionActions';
import {
  useExternalMessageUpdates,
  useSessionLoader,
} from '@/features/chat/hooks/useSessionLoader';
import { useSessionMessages } from '@/features/chat/hooks/useSessionMessages';
import { useSessionOutline } from '@/features/chat/hooks/useSessionOutline';
import { PresentationOverlay, usePresentationMode } from '@/features/presentation';
import { useBookmarks } from '@/hooks/useBookmarks';
import { useCacheTtl } from '@/hooks/useCacheTtl';
import { useCanvasState } from '@/hooks/useCanvasState';
import { useCommandHandling } from '@/hooks/useCommandHandling';
import { useFabDraggable } from '@/hooks/useFabDraggable';
import { useFileMentions } from '@/hooks/useFileMentions';
import { useFileManagement } from '@/hooks/useFileOperations';
import { useHubEnabled } from '@/hooks/useHubEnabled';
import { useImageTracking } from '@/hooks/useImageOperations';
import { useKnowledgeFeedback } from '@/hooks/useKnowledgeFeedback';
import { useMemoryDebugAvailable } from '@/hooks/useMemoryDebug';
import { usePermissionHandling } from '@/hooks/usePermissions';
import { usePromptSuggestion } from '@/hooks/usePromptSuggestion';
import { useProviderState } from '@/hooks/useProviderState';
import { useTurnReviews } from '@/hooks/useTurnReviews';
import { useTTS } from '@/tts/useTTS';
import { authenticatedFetch } from '@/utils/api';
import { getDateLabel, isDifferentDay } from '@/utils/dateUtils';
import { calculateDiff } from '@/utils/diffUtils';
import { decodeHtmlEntities } from '@/utils/htmlUtils';
import { safeJsonParse } from '@/utils/jsonUtils';
import { createLogger } from '@/utils/logger';
import { mergeChildMessages, buildLinearView } from '@/utils/messageConverter';
import { safeLocalStorage } from '@/utils/storageManager';
import { isRecord } from '@shared/utils/record';

const log = createLogger('ChatInterface');

import type { PendingViewSession, TokenBudget } from '@/features/chat/types';
import type { BookmarkState } from '@/hooks/useBookmarks';
import type { DiffInfo } from '@/hooks/useCodeEditor';
import type { UnifiedImage } from '@/hooks/useImageOperations';
import type { KnowledgeEntry } from '@/hooks/useKnowledge';
import type { AppChatMessage } from '@/types/ui-message';
import type { ChatMessage as BuiltInChatMessage } from '@/utils/builtInCommands';
import type { Command as GrouperCommand } from '@/utils/commandGrouper';
import type { InboundWsEventWithMeta } from '@/utils/websocket';
import type { WsCommand, ProjectViewModel, SessionListItem } from '@shared/models';

// --- Virtuoso dynamic defaultItemHeight ---
const VIRTUOSO_HEIGHT_KEY = 'ccui-virtuoso-item-height';
const VIRTUOSO_DEFAULT_HEIGHT = 120;
const VIRTUOSO_MIN_HEIGHT = 40;
const VIRTUOSO_MAX_HEIGHT = 600;
// Cap cumulative values to prevent overflow after very long usage
const MAX_CUMULATIVE_COUNT = 100_000;

interface StoredHeight {
  totalSize: number;
  totalCount: number;
  avgSize: number;
}

function readStoredHeight(): StoredHeight | null {
  try {
    const raw = localStorage.getItem(VIRTUOSO_HEIGHT_KEY);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as StoredHeight;
    if (
      typeof parsed.totalSize === 'number' &&
      typeof parsed.totalCount === 'number' &&
      typeof parsed.avgSize === 'number' &&
      Number.isFinite(parsed.totalSize) &&
      Number.isFinite(parsed.totalCount) &&
      Number.isFinite(parsed.avgSize) &&
      parsed.totalCount > 0
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function getDefaultItemHeight(): number {
  const stored = readStoredHeight();
  if (!stored) return VIRTUOSO_DEFAULT_HEIGHT;
  return Math.max(VIRTUOSO_MIN_HEIGHT, Math.min(VIRTUOSO_MAX_HEIGHT, Math.round(stored.avgSize)));
}

interface ChatInterfaceProps {
  selectedProject: ProjectViewModel | null;
  selectedSession: SessionListItem | null;
  ws: WebSocket | null;
  sendMessage: (message: WsCommand) => void;
  messages: InboundWsEventWithMeta[];

  // File handling
  onFileOpen: (
    filePath: string,
    diffInfo?: DiffInfo | null,
    imageList?: UnifiedImage[],
    currentImage?: UnifiedImage | null
  ) => void;

  // Input focus
  onInputFocusChange?: (focused: boolean) => void;

  // SessionListItem Protection Props - properly typed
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
  showBashOutput: boolean;
  showThinking: boolean;
  autoScrollToBottom: boolean;
  sendByCtrlEnter: boolean;
  inputAutoHide?: boolean;

  // External updates
  externalMessageUpdate: number;

  // Panel-specific props (for split view)
  panelId?: string;
  isFocused?: boolean;
  isSplitEnabled?: boolean;
  onSplitChange?: (enabled: boolean) => void;

  // Bookmark state notification
  onBookmarkStateChange?: (state: BookmarkState | null) => void;
}

// Constants

type MessageComponentMessage = NonNullable<
  React.ComponentProps<typeof MessageComponent>['message']
>;

type UseChatScrollParams = Parameters<typeof useChatScroll>[0];
type UseCommandHandlingArgs = Parameters<typeof useCommandHandling>;
type UseSessionLoaderArgs = Parameters<typeof useSessionLoader<MessageComponentMessage>>[0];

type ClaudeStatusState = React.ComponentProps<typeof ClaudeStatus>['status'] | null;

function toBuiltInChatMessage(message: MessageComponentMessage): BuiltInChatMessage {
  const roleCandidate = typeof message.role === 'string' ? message.role : undefined;
  const typeCandidate = typeof message.type === 'string' ? message.type : undefined;
  const role =
    roleCandidate === 'user' || roleCandidate === 'assistant' || roleCandidate === 'system'
      ? roleCandidate
      : typeCandidate === 'user' || typeCandidate === 'assistant' || typeCandidate === 'system'
        ? typeCandidate
        : 'assistant';
  const content =
    typeof message.content === 'string' ? message.content : String(message.content ?? '');
  const timestampValue = message.timestamp;
  const timestamp =
    typeof timestampValue === 'number'
      ? timestampValue
      : typeof timestampValue === 'string'
        ? Date.parse(timestampValue) || Date.now()
        : Date.now();
  return { role, content, timestamp };
}

function toMessageComponentMessage(message: BuiltInChatMessage): MessageComponentMessage {
  return {
    role: message.role,
    type: message.role,
    content: message.content,
    timestamp: new Date(message.timestamp).toISOString(),
  };
}

function toMessageComponentMessageFromUnknown(value: unknown): MessageComponentMessage {
  if (!isRecord(value)) {
    return {
      type: 'assistant',
      content: String(value ?? ''),
      timestamp: new Date().toISOString(),
    };
  }

  const typeCandidate = value['type'];
  const roleCandidate = value['role'];
  const type =
    typeof typeCandidate === 'string'
      ? typeCandidate
      : typeof roleCandidate === 'string'
        ? roleCandidate
        : 'assistant';

  const contentCandidate = value['content'];
  const content =
    typeof contentCandidate === 'string' ? contentCandidate : String(contentCandidate ?? '');

  const timestampCandidate = value['timestamp'];
  const timestamp =
    timestampCandidate instanceof Date
      ? timestampCandidate.toISOString()
      : typeof timestampCandidate === 'string'
        ? timestampCandidate
        : typeof timestampCandidate === 'number'
          ? new Date(timestampCandidate).toISOString()
          : new Date().toISOString();

  // Preserve all message metadata from converters (isToolUse/toolName/toolInput/toolResult/etc.)
  // while normalizing core fields used by ChatInterface rendering.
  return {
    ...value,
    type,
    role: typeof roleCandidate === 'string' ? roleCandidate : undefined,
    content,
    timestamp,
  };
}

function getTokenUsage(value: unknown): TokenBudget {
  if (!isRecord(value)) return null;

  if (typeof value.used !== 'number' || typeof value.total !== 'number') return null;
  return {
    used: value.used,
    total: value.total,
    inputTokens: typeof value.inputTokens === 'number' ? value.inputTokens : undefined,
    outputTokens: typeof value.outputTokens === 'number' ? value.outputTokens : undefined,
    cacheReadTokens: typeof value.cacheReadTokens === 'number' ? value.cacheReadTokens : undefined,
    cacheCreationTokens:
      typeof value.cacheCreationTokens === 'number' ? value.cacheCreationTokens : undefined,
    model: typeof value.model === 'string' ? value.model : undefined,
    costUsd: typeof value.costUsd === 'number' ? value.costUsd : undefined,
  } as TokenBudget;
}

// ChatInterface: Main chat component with SessionListItem Protection System integration
//
// SessionListItem Protection System prevents automatic project updates from interrupting active conversations:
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
  showBashOutput,
  showThinking,
  autoScrollToBottom,
  sendByCtrlEnter,
  inputAutoHide,
  externalMessageUpdate,
  onTaskClick: _onTaskClick,
  onShowAllTasks,
  panelId: _panelId,
  isFocused = true,
  isSplitEnabled = false,
  onSplitChange,
  onBookmarkStateChange,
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
  const [isCompacting, setIsCompacting] = useState<boolean>(false);
  const [showRewindSelector, setShowRewindSelector] = useState(false);
  const [pendingResumeSessionAt, setPendingResumeSessionAt] = useState<string | null>(null);
  const [linkedSessionIds, setLinkedSessionIds] = useState<string[]>([]);
  const [showLinkedSessionsPicker, setShowLinkedSessionsPicker] = useState(false);
  // Ref to suppress external message reloads and the convertedMessages→chatMessages useEffect
  // while a rewind is in progress (from rewind selection through the next SDK response).
  const rewindActiveRef = useRef(false);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(
    selectedSession?.id ?? null
  );
  const [tokenBudget, setTokenBudget] = useState<TokenBudget>(null);
  const tokenUsage = useMemo(() => getTokenUsage(tokenBudget), [tokenBudget]);
  const cacheTtl = useCacheTtl(chatMessages);

  // Knowledge injection feedback
  const {
    refs: knowledgeRefs,
    feedbackLoading,
    fetchSessionRefs,
    submitFeedback: submitKnowledgeFeedback,
  } = useKnowledgeFeedback();

  // Map<clientMessageId, KnowledgeEntry[]> for injection card matching.
  // clientMessageId is embedded in JSONL by the SDK, so it survives session reload.
  const injectionById = useMemo(() => {
    const byId = new Map<string, KnowledgeEntry[]>();
    for (const ref of knowledgeRefs) {
      if (ref.refType !== 'injection' || !ref.clientMessageId) continue;
      const cid = ref.clientMessageId;
      if (!byId.has(cid)) byId.set(cid, []);
      byId.get(cid)!.push(ref.entry);
    }
    return byId;
  }, [knowledgeRefs]);

  useEffect(() => {
    if (currentSessionId) {
      fetchSessionRefs(currentSessionId);
    }
  }, [currentSessionId, fetchSessionRefs]);

  // Clear linked session picks once a session becomes active
  useEffect(() => {
    if (currentSessionId && linkedSessionIds.length > 0) {
      setLinkedSessionIds([]);
    }
  }, [currentSessionId, linkedSessionIds.length]);

  // Turn reviews
  const {
    reviews: turnReviews,
    submitting: turnReviewSubmitting,
    fetchReviews: fetchTurnReviews,
    submitReview: submitTurnReview,
    deleteReview: deleteTurnReview,
  } = useTurnReviews();

  useEffect(() => {
    if (currentSessionId) {
      fetchTurnReviews(currentSessionId);
    }
  }, [currentSessionId, fetchTurnReviews]);

  // Bookmarks
  const {
    bookmarks,
    bookmarkList,
    toggling: bookmarkToggling,
    fetchBookmarks,
    toggleBookmark,
  } = useBookmarks();

  useEffect(() => {
    if (currentSessionId) {
      fetchBookmarks(currentSessionId);
    }
  }, [currentSessionId, fetchBookmarks]);

  const handleBookmarkToggle = useCallback(
    (messageId: string) => {
      if (currentSessionId) {
        toggleBookmark(currentSessionId, messageId);
      }
    },
    [currentSessionId, toggleBookmark]
  );

  const [showOutline, setShowOutline] = useState(
    () => localStorage.getItem('showOutline') === 'true'
  );
  useEffect(() => {
    localStorage.setItem('showOutline', String(showOutline));
  }, [showOutline]);

  // Outline panel resize
  const OUTLINE_MIN_WIDTH = 200;
  const OUTLINE_MAX_WIDTH = 600;
  const OUTLINE_DEFAULT_WIDTH = 288; // w-72
  const [outlineWidth, setOutlineWidth] = useState<number>(() => {
    const saved = localStorage.getItem('outlineWidth');
    return saved ? Number(saved) : OUTLINE_DEFAULT_WIDTH;
  });
  const [isResizingOutline, setIsResizingOutline] = useState(false);
  const outlineContainerRef = useRef<HTMLDivElement>(null);
  const outlineResizeStartRef = useRef({ x: 0, width: 0 });

  useEffect(() => {
    localStorage.setItem('outlineWidth', String(outlineWidth));
  }, [outlineWidth]);

  const handleOutlineResizeStart = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      outlineResizeStartRef.current = { x: e.clientX, width: outlineWidth };
      setIsResizingOutline(true);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    },
    [outlineWidth]
  );

  const handleOutlineResizeMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isResizingOutline) return;
      const { x: startX, width: startWidth } = outlineResizeStartRef.current;
      const newWidth = Math.min(
        OUTLINE_MAX_WIDTH,
        Math.max(OUTLINE_MIN_WIDTH, startWidth + (startX - e.clientX))
      );
      setOutlineWidth(newWidth);
    },
    [isResizingOutline]
  );

  const handleOutlineResizeEnd = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isResizingOutline) return;
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      setIsResizingOutline(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    },
    [isResizingOutline]
  );

  const handleOutlineResizeDoubleClick = useCallback(() => {
    setOutlineWidth(OUTLINE_DEFAULT_WIDTH);
  }, []);

  const presentation = usePresentationMode();

  const debugAvailable = useMemoryDebugAvailable();
  const [showDebug, setShowDebug] = useState(
    () => localStorage.getItem('showMemoryDebug') === 'true'
  );
  useEffect(() => {
    localStorage.setItem('showMemoryDebug', String(showDebug));
  }, [showDebug]);
  const [showNotebook, setShowNotebook] = useState(
    () => localStorage.getItem('showNotebook') === 'true'
  );
  useEffect(() => {
    localStorage.setItem('showNotebook', String(showNotebook));
  }, [showNotebook]);
  const [showMemory, setShowMemory] = useState(() => localStorage.getItem('showMemory') === 'true');
  useEffect(() => {
    localStorage.setItem('showMemory', String(showMemory));
  }, [showMemory]);
  const hubEnabled = useHubEnabled();
  const [showHub, setShowHub] = useState(() => localStorage.getItem('showHub') === 'true');
  useEffect(() => {
    localStorage.setItem('showHub', String(showHub));
  }, [showHub]);
  const [showHarness, setShowHarness] = useState(
    () => localStorage.getItem('showHarness') === 'true'
  );
  useEffect(() => {
    localStorage.setItem('showHarness', String(showHarness));
  }, [showHarness]);
  useEffect(() => {
    const onToggleHarness = () => setShowHarness((v) => !v);
    window.addEventListener('toggle-harness', onToggleHarness);
    return () => window.removeEventListener('toggle-harness', onToggleHarness);
  }, []);

  // Scheduler panel state
  const [showScheduler, setShowScheduler] = useState(
    () => localStorage.getItem('showScheduler') === 'true'
  );
  const [schedulerProjectFilter, setSchedulerProjectFilter] = useState<string | null>(null);

  // Share dialog state — ephemeral, no persistence (open only via FAB click)
  const [showShare, setShowShare] = useState(false);
  useEffect(() => {
    localStorage.setItem('showScheduler', String(showScheduler));
  }, [showScheduler]);
  useEffect(() => {
    const onToggleScheduler = (e: Event) => {
      const detail = (e as CustomEvent<{ projectPath?: string }>).detail;
      setShowScheduler(true);
      if (detail?.projectPath) {
        setSchedulerProjectFilter(detail.projectPath);
      }
    };
    window.addEventListener('toggle-scheduler', onToggleScheduler);
    return () => window.removeEventListener('toggle-scheduler', onToggleScheduler);
  }, []);

  // Editor panel state
  const [showEditor, setShowEditor] = useState(() => localStorage.getItem('showEditor') === 'true');
  const [isEditorMaximized, setIsEditorMaximized] = useState(
    () => localStorage.getItem('isEditorMaximized') === 'true'
  );
  const [editorWidth, setEditorWidth] = useState(() =>
    parseInt(localStorage.getItem('editorPanelWidth') || '600', 10)
  );
  const [isResizingEditor, setIsResizingEditor] = useState(false);
  const editorResizeStartRef = useRef({ x: 0, width: 0 });

  useEffect(() => {
    localStorage.setItem('showEditor', String(showEditor));
  }, [showEditor]);
  useEffect(() => {
    localStorage.setItem('isEditorMaximized', String(isEditorMaximized));
  }, [isEditorMaximized]);
  useEffect(() => {
    localStorage.setItem('editorPanelWidth', String(editorWidth));
  }, [editorWidth]);

  // Editor resize handlers
  const handleEditorResizeStart = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      editorResizeStartRef.current = { x: e.clientX, width: editorWidth };
      setIsResizingEditor(true);
    },
    [editorWidth]
  );

  const handleEditorResizeMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isResizingEditor) return;
      const { x: startX, width: startWidth } = editorResizeStartRef.current;
      const newWidth = startWidth + (startX - e.clientX);
      setEditorWidth(Math.max(300, Math.min(newWidth, window.innerWidth * 0.7)));
    },
    [isResizingEditor]
  );

  const handleEditorResizeEnd = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isResizingEditor) return;
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      setIsResizingEditor(false);
    },
    [isResizingEditor]
  );

  // Canvas state
  const {
    showCanvas,
    canvasOptions,
    exportPng,
    exportJson,
    setExportPng,
    setExportJson,
    openCanvas,
    closeCanvas,
    toggleCanvas,
  } = useCanvasState();

  // Ref to hold ChatInput's image handlers for canvas attach
  const imageHandlersRef = useRef<{
    handleImageFiles: (files: File[]) => void;
    handleReplaceImage: (fileId: string, newFile: File) => void;
  } | null>(null);
  const handleImageFilesHandlerReady = useCallback(
    (handlers: {
      handleImageFiles: (files: File[]) => void;
      handleReplaceImage: (fileId: string, newFile: File) => void;
    }) => {
      imageHandlersRef.current = handlers;
    },
    []
  );

  // Canvas attach handler
  const handleCanvasAttach = useCallback(
    (pngFile: File | null, jsonText: string | null) => {
      if (pngFile && imageHandlersRef.current) {
        const editingFileId = canvasOptions?.editingImageFileId;
        if (editingFileId) {
          // Annotation mode: replace the original image
          imageHandlersRef.current.handleReplaceImage(editingFileId, pngFile);
        } else {
          // Blank canvas mode: add as new image
          imageHandlersRef.current.handleImageFiles([pngFile]);
        }
      }
      if (jsonText) {
        setInput((prev: string) => {
          const separator = prev.trim() ? '\n\n' : '';
          return prev + separator + '```json\n' + jsonText + '\n```';
        });
      }
      closeCanvas();
    },
    [closeCanvas, setInput, canvasOptions?.editingImageFileId]
  );

  // Edit image handler - reads attached image and opens canvas for annotation
  const handleEditImage = useCallback(
    (fileId: string, file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          openCanvas({
            imageDataUrl: reader.result as string,
            imageWidth: img.width,
            imageHeight: img.height,
            editingImageFileId: fileId,
          });
        };
        img.src = reader.result as string;
      };
      reader.readAsDataURL(file);
    },
    [openCanvas]
  );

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

  const loadSessionMessagesForScroll = useCallback<UseChatScrollParams['loadSessionMessages']>(
    async (projectName, sessionId, loadMore, providerName) => {
      if (!sessionId) return [];
      return loadSessionMessages(projectName, sessionId, loadMore, providerName);
    },
    [loadSessionMessages]
  );

  const setSessionMessagesForScroll = useCallback<UseChatScrollParams['setSessionMessages']>(
    (updater) => {
      setSessionMessages((prev) => updater(prev) as typeof prev);
    },
    [setSessionMessages]
  );

  // Scroll management hook (consolidated from useScrollManagement + useScrollEffects)
  const [isUserScrolledUp, setIsUserScrolledUp] = useState<boolean>(false);
  const [isAtTop, setIsAtTop] = useState<boolean>(false);
  const [isNavigatingToMessage, setIsNavigatingToMessage] = useState<boolean>(false);
  const [visibleMessageIds, setVisibleMessageIds] = useState<Set<string>>(new Set());
  const {
    scrollContainerRef,
    scrollToBottom,
    scrollToTop,
    navigateUserMessages,
    loadingTargetSessionIdRef,
    scrollToMessage,
    isNavigatingRef,
    virtuosoRef,
  } = useChatScroll({
    hasMoreMessages,
    isLoadingMoreMessages,
    selectedSession,
    selectedProject,
    loadSessionMessages: loadSessionMessagesForScroll,
    setSessionMessages: setSessionMessagesForScroll,
    chatMessages,
    onNavigatingLoadingChange: setIsNavigatingToMessage,
  });

  // isNearBottom derived from virtuoso's atBottomStateChange (replaces scroll-based check)
  const isNearBottom = useCallback(() => !isUserScrolledUp, [isUserScrolledUp]);

  // Notify parent about bookmark state changes
  useEffect(() => {
    if (bookmarkList.length > 0) {
      onBookmarkStateChange?.({
        count: bookmarkList.length,
        list: bookmarkList,
        chatMessages: chatMessages,
        onNavigate: scrollToMessage,
        onRemove: handleBookmarkToggle,
      });
    } else {
      onBookmarkStateChange?.(null);
    }
  }, [bookmarkList, chatMessages, scrollToMessage, handleBookmarkToggle, onBookmarkStateChange]);

  // --- Dynamic defaultItemHeight from localStorage ---
  const [storedItemHeight] = useState(getDefaultItemHeight);
  const heightWrittenRef = useRef(false);
  const sessionSizeRef = useRef(0); // cumulative item size this session
  const sessionCountRef = useRef(0); // items measured this session

  // Reset per-session state when session changes
  useEffect(() => {
    heightWrittenRef.current = false;
    sessionSizeRef.current = 0;
    sessionCountRef.current = 0;
  }, [selectedSession?.id]);

  const MIN_SAMPLES = 300;

  // Intercepts every real DOM measurement Virtuoso performs — no estimated heights mixed in
  const handleItemSize = useCallback((el: HTMLElement, field: 'offsetHeight' | 'offsetWidth') => {
    const size = el[field];
    if (!heightWrittenRef.current && size > 0) {
      sessionSizeRef.current += size;
      const n = ++sessionCountRef.current;
      // Write once after enough samples
      if (n >= MIN_SAMPLES) {
        heightWrittenRef.current = true;
        try {
          const prev = readStoredHeight();
          let totalSize = (prev?.totalSize ?? 0) + sessionSizeRef.current;
          let totalCount = (prev?.totalCount ?? 0) + n;
          // Prevent cumulative overflow: halve both when count exceeds cap
          if (totalCount > MAX_CUMULATIVE_COUNT) {
            totalSize = totalSize / 2;
            totalCount = Math.floor(totalCount / 2);
          }
          if (Number.isFinite(totalSize) && totalCount > 0) {
            const avgSize = totalSize / totalCount;
            localStorage.setItem(
              VIRTUOSO_HEIGHT_KEY,
              JSON.stringify({ totalSize, totalCount, avgSize })
            );
          }
        } catch {
          // localStorage full or unavailable — silent fail
        }
      }
    }
    return size;
  }, []);

  // Session outline hook
  const {
    entries: outlineEntries,
    detail: outlineDetail,
    setDetail: setOutlineDetail,
    isLoading: isOutlineLoading,
    treeData: outlineTreeData,
    collapseState: outlineCollapseState,
    toggleNode: outlineToggleNode,
    viewingBranch: outlineViewingBranch,
    switchBranch: outlineSwitchBranch,
    returnToActiveBranch: outlineReturnToActiveBranch,
    isTreeLoading: isOutlineTreeLoading,
    rawData: outlineRawData,
    isRawLoading: isOutlineRawLoading,
    fetchRawEntries: outlineFetchRawEntries,
    loadMoreRawEntries: outlineLoadMoreRawEntries,
    changedFilesData: outlineChangedFilesData,
    isChangedFilesLoading: isOutlineChangedFilesLoading,
    fetchChangedFiles: outlineFetchChangedFiles,
  } = useSessionOutline({
    projectName: selectedProject?.path ?? '',
    sessionId: currentSessionId,
    convertedMessages,
    enabled: showOutline,
  });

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
  // Draggable FAB — anchored from right/bottom so it stays visible on viewport resize
  // Ref for detecting double-tap/double-click on the drag grip
  const fabGripLastPointerDownRef = useRef<number>(0);
  // Refs for detecting double-click on scroll up/down buttons
  const fabScrollUpLastClickRef = useRef<number>(0);
  const fabScrollUpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fabScrollDownLastClickRef = useRef<number>(0);
  const fabScrollDownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const {
    isDragging: isFabDragging,
    style: fabStyle,
    isAboveCenter,
    handlePointerDown: handleFabPointerDown,
    resetToBottomRight: resetFabPosition,
  } = useFabDraggable('chatFabPosition', { right: 24, bottom: 200 });
  // Track the number of processed WebSocket messages to handle batched updates.
  // Initialize from current backlog to avoid replaying historical events into
  // freshly loaded session history.
  const processedMessagesCountRef = useRef<number>(messages.length);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inputContainerRef = useRef<HTMLDivElement>(null);
  const inputAreaRef = useRef<HTMLDivElement>(null);
  // Cached response metrics from DB — applied each time chatMessages are rebuilt
  const responseMetricsCacheRef = useRef<Array<{
    ttftMs: number;
    tps: number;
    totalLatencyMs: number;
  }> | null>(null);
  const { isInputVisible, triggerProps, inputAreaProps } = useInputAutoHide(
    inputAreaRef,
    inputAutoHide ?? false,
    chatMessages.length === 0
  );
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
  const [claudeStatus, setClaudeStatus] = useState<ClaudeStatusState>(null);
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
    opencodeModel,
    dshModel,
    setProvider,
    setCursorModel,
    setClaudeModel,
    setCodexModel,
    setOpencodeModel,
    setDshModel,
  } = useProviderState(selectedSession, setPendingPermissionRequests);

  const setChatMessagesForCommands: UseCommandHandlingArgs[8] = (value) => {
    setChatMessages((prev) => {
      const prevForCommands = prev.map(toBuiltInChatMessage);
      const nextForCommands = typeof value === 'function' ? value(prevForCommands) : value;
      return nextForCommands.map(toMessageComponentMessage);
    });
  };

  const setSessionMessagesForCommands: UseCommandHandlingArgs[9] = () => {
    setSessionMessages([]);
  };

  // Command handling hook
  const handlePassthroughCommand = useCallback(
    (commandText: string) => {
      if (!currentSessionId || !selectedProject) return;

      // currentSessionId is the app-session ID (app-*).
      // Provider commands need the real provider session ID for resume.
      const providerSessionId =
        selectedSession?.provider_session_id ||
        (currentSessionId && !currentSessionId.startsWith('app-') ? currentSessionId : undefined) ||
        (currentSessionId
          ? sessionStorage.getItem(`providerSessionId:${currentSessionId}`)
          : null) ||
        undefined;

      if (provider === 'cursor') {
        sendMessage({
          type: 'cursor-command',
          command: commandText,
          options: {
            cwd: selectedProject.path,
            projectPath: selectedProject.path,
            sessionId: providerSessionId,
            resume: !!providerSessionId,
            model: cursorModel,
            appSessionId: currentSessionId,
          },
        });
      } else if (provider === 'opencode') {
        sendMessage({
          type: 'opencode-command',
          command: commandText,
          options: {
            projectPath: selectedProject.path,
            cwd: selectedProject.path,
            sessionId: providerSessionId,
            appSessionId: currentSessionId,
          },
        });
      } else if (provider === 'dsh') {
        sendMessage({
          type: 'dsh-command',
          command: commandText,
          options: {
            projectPath: selectedProject.path,
            cwd: selectedProject.path,
            sessionId: providerSessionId,
            model: dshModel || undefined,
            permissionMode: permissionMode === 'plan' ? 'default' : permissionMode,
            appSessionId: currentSessionId,
          },
        });
      } else {
        sendMessage({
          type: 'claude-command',
          command: commandText,
          options: {
            projectPath: selectedProject.path,
            cwd: selectedProject.path,
            sessionId: providerSessionId,
            resume: !!providerSessionId,
            model: claudeModel,
            permissionMode,
            appSessionId: currentSessionId,
          },
        });
      }
    },
    [
      currentSessionId,
      selectedProject,
      selectedSession,
      provider,
      cursorModel,
      claudeModel,
      dshModel,
      permissionMode,
      sendMessage,
    ]
  );

  const {
    showCommandMenu,
    slashCommands,
    filteredCommands,
    commandQuery,
    selectedCommandIndex,
    commandQueryTimerRef,
    setShowCommandMenu,
    setSlashCommands: _setSlashCommands,
    setFilteredCommands,
    setCommandQuery,
    setSelectedCommandIndex,
    executeCommand,
    selectCommand: _selectCommand,
    toggleCommandMenu: _toggleCommandMenu,
  } = useCommandHandling(
    selectedProject,
    currentSessionId,
    provider,
    cursorModel,
    claudeModel,
    tokenBudget,
    input,
    setInput,
    setChatMessagesForCommands,
    setSessionMessagesForCommands,
    onFileOpen,
    onShowSettings,
    handlePassthroughCommand,
    useCallback(
      (model: string) => {
        switch (provider) {
          case 'claude':
            setClaudeModel(model);
            break;
          case 'cursor':
            setCursorModel(model);
            break;
          case 'codex':
            setCodexModel(model);
            break;
          case 'opencode':
            setOpencodeModel(model);
            break;
          case 'dsh':
            setDshModel(model);
            break;
        }
      },
      [provider, setClaudeModel, setCursorModel, setCodexModel, setOpencodeModel, setDshModel]
    ),
    useCallback(() => setShowRewindSelector(true), [])
  );

  // Handle rewind message selection
  const handleRewindSelect = useCallback(
    (assistantUuid: string, messageIndex: number) => {
      // Mark rewind as active to suppress external reloads and the
      // convertedMessages→chatMessages useEffect until the next response completes.
      rewindActiveRef.current = true;

      // Store the assistant message UUID for the next message send
      // SDK's resumeSessionAt requires an SDKAssistantMessage.uuid
      if (assistantUuid) {
        setPendingResumeSessionAt(assistantUuid);
      }
      // Truncate chat messages to just before the selected user message
      setChatMessages((prev) => prev.slice(0, messageIndex));

      // Also truncate sessionMessages to prevent the useEffect that derives
      // chatMessages from convertedMessages from overwriting the truncation.
      // Find the raw message with id === assistantUuid (JSONL top-level uuid),
      // then keep only messages up to and including it (and any subsequent
      // tool_result entries that belong to the same assistant turn).
      setSessionMessages((prev) => {
        const uuidIndex = prev.findIndex((msg) => msg.id === assistantUuid);
        if (uuidIndex === -1) return prev; // UUID not found, keep all

        // Include the assistant message and any immediately following tool_result
        // entries that are part of the same assistant turn
        let endIndex = uuidIndex + 1;
        while (endIndex < prev.length) {
          const next = prev[endIndex];
          if (next.type === 'tool_result') {
            endIndex++;
          } else {
            break;
          }
        }
        return prev.slice(0, endIndex);
      });

      setShowRewindSelector(false);
    },
    [setSessionMessages]
  );

  // File management hook
  useFileManagement(selectedProject, setFileList);

  // Wrap onFileOpen to open code files in VS Code (code-server) instead of CodeMirror
  const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico'];

  const handleFileOpenViaVSCode = useCallback(
    (
      filePath: string,
      diffInfo?: DiffInfo | null,
      imageList?: UnifiedImage[],
      currentImage?: UnifiedImage | null
    ) => {
      const isDataUrl = filePath.startsWith('__data_url__:');
      const isImage =
        isDataUrl || IMAGE_EXTENSIONS.some((ext) => filePath.toLowerCase().endsWith(ext));

      if (isImage) {
        // Images still use the original handler (image viewer)
        onFileOpen(filePath, diffInfo, imageList, currentImage);
        return;
      }

      // For code files, open in VS Code editor panel
      setShowEditor(true);
      void (async () => {
        try {
          const res = await authenticatedFetch('/api/editor/open-file', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filePath }),
          });
          if (!res.ok) {
            const data = (await res.json()) as { error?: string };
            log.warn('failed to open file in VS Code', { err: data.error });
          }
        } catch (err: unknown) {
          log.warn('failed to open file in VS Code', { err });
        }
      })();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onFileOpen]
  );

  // Image tracking hook
  const { registerImage, registerImagePath, handleFileOpenWithImages, handleUnifiedImageOpen } =
    useImageTracking({
      selectedSession,
      onFileOpen: handleFileOpenViaVSCode,
    });

  // Reset streaming state helper
  const resetStreamingState = useCallback(() => {
    if (streamTimerRef.current) {
      clearTimeout(streamTimerRef.current);
      streamTimerRef.current = null;
    }
    streamBufferRef.current = '';
  }, []);

  const setClaudeStatusText = useCallback((status: string | null) => {
    if (status === null) {
      setClaudeStatus(null);
      return;
    }
    setClaudeStatus({ text: status });
  }, []);

  const sendMessageToServer = useCallback(
    (message: WsCommand) => {
      sendMessage(message);
    },
    [sendMessage]
  );

  // Permission handling hook
  const { handleGrantToolPermission, handlePermissionDecision } = usePermissionHandling({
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
    setClaudeStatus,
  });

  // SessionListItem actions hook
  const {
    handleNewSession: _handleNewSession,
    handleAbortSession,
    handleModeSwitch,
    handleEndSession,
  } = useSessionActions({
    currentSessionId,
    selectedSession,
    processingSessions,
    isLoading,
    canAbortSession,
    provider,
    permissionMode,
    sendMessage: sendMessageToServer,
    onSessionProcessing,
    setChatMessages,
    setInput,
    setIsLoading,
    setCanAbortSession,
    setPermissionMode,
    setClaudeStatus: setClaudeStatusText,
  });

  const loadSessionMessagesOptional = useCallback<UseSessionLoaderArgs['loadSessionMessages']>(
    async (projectName, sessionId, loadMore, providerName) => {
      if (!sessionId) return [];
      return loadSessionMessages(projectName, sessionId, loadMore, providerName);
    },
    [loadSessionMessages]
  );

  const loadCursorSessionMessagesForChat = useCallback<
    UseSessionLoaderArgs['loadCursorSessionMessages']
  >(
    async (projectPath, sessionId) => {
      if (!sessionId) return [];
      const rawCursorMessages = await loadCursorSessionMessages(projectPath, sessionId);
      return rawCursorMessages.map(toMessageComponentMessageFromUnknown);
    },
    [loadCursorSessionMessages]
  );

  const convertSessionMessagesForChat = useCallback<UseSessionLoaderArgs['convertSessionMessages']>(
    (rawMessages) => convertSessionMessages(rawMessages).map(toMessageComponentMessageFromUnknown),
    [convertSessionMessages]
  );

  // SessionListItem loader hook
  useSessionLoader<MessageComponentMessage>({
    selectedSession,
    selectedProject,
    currentSessionId,
    ws,
    sendMessage,
    loadCursorSessionMessages: loadCursorSessionMessagesForChat,
    loadSessionMessages: loadSessionMessagesOptional,
    convertSessionMessages: convertSessionMessagesForChat,
    resetStreamingState,
    hasInitialLoadRef,
    loadingTargetSessionIdRef,
    isLoadingSessionRef,
    isSystemSessionChangeRef,
    messagesOffsetRef,
    pendingViewSessionRef,
    setChatMessages,
    setSessionMessages,
    setClaudeStatus: setClaudeStatusText,
    setCanAbortSession,
    setIsLoading,
    setMessagesOffset,
    setHasMoreMessages,
    setTotalMessages,
    setTokenBudget,
    setCurrentSessionId: (sessionId) => setCurrentSessionId(sessionId ?? null),
    setIsSystemSessionChange,
    setPendingPermissionRequests,
    setIsCompacting,
    setPermissionMode,
    setShowRewindSelector,
  });

  const mergeWithPreviousMessages = useCallback(
    (newMsgs: MessageComponentMessage[], prevMsgs: MessageComponentMessage[]) => {
      // Preserve childMessages (subagent activity) collected during real-time streaming.
      // JSONL history doesn't contain parent_tool_use_id, so childMessages would be lost on reload.
      return mergeChildMessages(
        newMsgs as Parameters<typeof mergeChildMessages>[0],
        prevMsgs as Parameters<typeof mergeChildMessages>[1]
      ) as MessageComponentMessage[];
    },
    []
  );

  // External message updates hook
  useExternalMessageUpdates<MessageComponentMessage>({
    externalMessageUpdate,
    selectedSession,
    selectedProject,
    loadCursorSessionMessages: loadCursorSessionMessagesForChat,
    loadSessionMessages: loadSessionMessagesOptional,
    convertSessionMessages: convertSessionMessagesForChat,
    loadingTargetSessionIdRef,
    messagesOffsetRef,
    autoScrollToBottom,
    isNearBottom,
    scrollToBottom,
    setChatMessages,
    setSessionMessages,
    mergeWithPreviousMessages,
    skipReloadRef: rewindActiveRef,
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
    loadSessionMessages: loadSessionMessages,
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
    setClaudeStatus: setClaudeStatusText,
    setIsCompacting,
    setShowPermissionBanner,
    onReplaceTemporarySession,
    onNavigateToSession,
    onSessionInactive,
    onSessionNotProcessing,
  });

  // Prompt suggestion hook
  const {
    suggestion: promptSuggestion,
    clearSuggestion,
    acceptSuggestion,
  } = usePromptSuggestion(messages, currentSessionId, isLoading);

  // TTS auto-read: speak new assistant messages when continuous mode is on
  const tts = useTTS();
  const lastAutoReadIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!tts.autoReadEnabled || !chatMessages || chatMessages.length === 0) return;

    const lastMsg = chatMessages[chatMessages.length - 1];
    // Only auto-read assistant text messages that are done streaming
    if (
      lastMsg &&
      lastMsg.type === 'assistant' &&
      lastMsg.content &&
      !lastMsg.isToolUse &&
      !lastMsg.isThinking &&
      !lastMsg.isStreaming
    ) {
      const msgId = String(lastMsg.id ?? `msg-${lastMsg.timestamp}`);
      if (msgId !== lastAutoReadIdRef.current) {
        lastAutoReadIdRef.current = msgId;
        tts.speak(msgId, String(lastMsg.content), 'message');
      }
    }
  }, [chatMessages, tts]);

  // Textarea effects hook
  useTextareaEffects({
    textareaRef,
    input,
    setIsTextareaExpanded,
  });

  // Keyboard shortcut: toggle outline panel (via custom event from useGlobalShortcuts)
  useEffect(() => {
    const onToggleOutline = () => setShowOutline((v) => !v);
    const onToggleDebug = () => setShowDebug((v) => !v);
    const onToggleNotebook = () => setShowNotebook((v) => !v);
    const onToggleMemory = () => setShowMemory((v) => !v);
    const onToggleCanvas = () => toggleCanvas();
    const onToggleEditor = () => setShowEditor((v) => !v);
    window.addEventListener('toggle-outline', onToggleOutline);
    window.addEventListener('toggle-debug', onToggleDebug);
    window.addEventListener('toggle-notebook', onToggleNotebook);
    window.addEventListener('toggle-memory', onToggleMemory);
    window.addEventListener('toggle-canvas', onToggleCanvas);
    window.addEventListener('toggle-editor', onToggleEditor);
    return () => {
      window.removeEventListener('toggle-outline', onToggleOutline);
      window.removeEventListener('toggle-debug', onToggleDebug);
      window.removeEventListener('toggle-notebook', onToggleNotebook);
      window.removeEventListener('toggle-memory', onToggleMemory);
      window.removeEventListener('toggle-canvas', onToggleCanvas);
      window.removeEventListener('toggle-editor', onToggleEditor);
    };
  }, [toggleCanvas]);

  // When the user navigates to a *different* session, clear any pending "new session" marker.
  // Do NOT clear if selectedSession matches the pending session (this means the pending
  // session's placeholder just arrived from useURLManagement, not a user switch).
  useEffect(() => {
    if (
      selectedSession?.id &&
      pendingViewSessionRef.current &&
      pendingViewSessionRef.current.sessionId !== selectedSession.id
    ) {
      pendingViewSessionRef.current = null;
    }
  }, [selectedSession?.id]);

  // Update chatMessages when convertedMessages changes
  // Remove isLoading from dependencies to prevent chatMessages from being reset
  // when Claude finishes thinking (isLoading changes from true to false)
  useEffect(() => {
    // Skip during rewind - chatMessages were explicitly truncated and should not
    // be overwritten from convertedMessages until the rewind cycle completes.
    if (rewindActiveRef.current) return;
    // Skip when viewing an abandoned branch — branch messages are derived separately
    if (outlineViewingBranch) return;

    if (sessionMessages.length > 0) {
      const msgs = convertedMessages.map(toMessageComponentMessageFromUnknown);
      // Apply cached response metrics from DB if available
      const cached = responseMetricsCacheRef.current;
      if (cached && cached.length > 0) {
        let metricIdx = 0;
        for (let i = 0; i < msgs.length && metricIdx < cached.length; i++) {
          const m = msgs[i] as AppChatMessage;
          if (m.type === 'assistant' && !m.parentToolUseId && !m.isThinking) {
            msgs[i] = { ...m, responseMetrics: cached[metricIdx] } as typeof m;
            metricIdx++;
          }
        }
      }
      setChatMessages(msgs);
    }
  }, [convertedMessages, sessionMessages, outlineViewingBranch]);

  // When viewing an abandoned branch, derive messages from the branch path
  useEffect(() => {
    if (!outlineViewingBranch || sessionMessages.length === 0) return;
    const branchMessages = buildLinearView(sessionMessages, outlineViewingBranch.path);
    const converted = convertSessionMessages(branchMessages);
    setChatMessages(converted.map(toMessageComponentMessageFromUnknown));
  }, [outlineViewingBranch, sessionMessages, convertSessionMessages]);

  // Clear rewindActiveRef when the SDK response completes (isLoading false after rewind)
  useEffect(() => {
    if (!isLoading && rewindActiveRef.current && !pendingResumeSessionAt) {
      rewindActiveRef.current = false;
    }
  }, [isLoading, pendingResumeSessionAt]);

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
        // Prefer provider_session_id (the real CLI session ID) for JSONL file lookup;
        // fall back to app session ID (backend will resolve via database)
        const sessionIdForApi = selectedSession.provider_session_id || selectedSession.id;
        const encodedSessionId = encodeURIComponent(sessionIdForApi);
        const url = `/api/projects/${encodedProjectName}/sessions/${encodedSessionId}/token-usage`;
        const response = await authenticatedFetch(url);
        if (response.ok) {
          const data = await response.json();
          setTokenBudget(data);
        } else {
          setTokenBudget(null);
        }
      } catch (error) {
        log.error('failed to fetch initial token usage', { err: error });
      }
    };

    fetchInitialTokenUsage();
  }, [
    selectedProjectName,
    selectedSession?.id,
    selectedSession?.provider,
    selectedSession?.provider_session_id,
  ]);

  // Enrich chat messages with response metrics from DB (persists across refresh)
  // Fetches metrics and caches in ref; the convertedMessages effect applies them.
  useEffect(() => {
    const providerSessionId = selectedSession?.provider_session_id;
    // Clear cache when session changes
    responseMetricsCacheRef.current = null;
    if (!providerSessionId || isLoadingSessionMessages) return;

    let cancelled = false;
    const fetchMetrics = async () => {
      try {
        const res = await authenticatedFetch(
          `/api/internal/response-metrics/session/${encodeURIComponent(providerSessionId)}`
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          metrics: Array<{ ttft_ms: number; tps: number; total_latency_ms: number }>;
        };
        log.debug('[response-metrics] fetched from DB', {
          metricsCount: data.metrics.length,
        });
        if (cancelled || data.metrics.length === 0) return;

        // Cache metrics in ref
        responseMetricsCacheRef.current = data.metrics.map((row) => ({
          ttftMs: row.ttft_ms,
          tps: row.tps,
          totalLatencyMs: row.total_latency_ms,
        }));

        // Apply to current chatMessages
        setChatMessages((prev) => {
          const cached = responseMetricsCacheRef.current;
          if (!cached || cached.length === 0) return prev;

          let metricIdx = 0;
          let changed = false;
          const updated = prev.map((m) => {
            const msg = m as AppChatMessage;
            if (
              msg.type === 'assistant' &&
              !msg.parentToolUseId &&
              !msg.isThinking &&
              metricIdx < cached.length &&
              !msg.responseMetrics
            ) {
              changed = true;
              const enriched = { ...msg, responseMetrics: cached[metricIdx] };
              metricIdx++;
              return enriched as typeof m;
            }
            return m;
          });
          return changed ? updated : prev;
        });
      } catch {
        // Non-critical — silently ignore
      }
    };

    void fetchMetrics();
    return () => {
      cancelled = true;
    };
  }, [selectedSession?.provider_session_id, isLoadingSessionMessages]);

  // Memoized diff calculation to prevent recalculating on every render
  const createDiff = useMemo(() => {
    const cache = new Map<string, ReturnType<typeof calculateDiff>>();
    return (oldStr: string, newStr: string) => {
      const key = `${oldStr.length}-${newStr.length}-${oldStr.slice(0, 50)}`;
      const cached = cache.get(key);
      if (cached !== undefined) return cached;

      const result = calculateDiff(oldStr, newStr);
      cache.set(key, result);
      if (cache.size > 100) {
        const firstKey = cache.keys().next().value;
        if (firstKey) cache.delete(firstKey);
      }
      return result;
    };
  }, []);

  // Show messages — all messages passed through deduplication
  const visibleMessages = useMemo(() => {
    // Defensive dedupe at render layer for occasional replay races after refresh.
    // Keep first occurrence and drop near-identical duplicates.
    const deduped: typeof chatMessages = [];
    const recent = new Set<string>();

    for (const msg of chatMessages) {
      const ts =
        msg.timestamp instanceof Date
          ? msg.timestamp.getTime()
          : typeof msg.timestamp === 'string'
            ? new Date(msg.timestamp).getTime() || Date.now()
            : Date.now();
      const content = typeof msg.content === 'string' ? msg.content : '';
      const key = [
        msg.type,
        msg.isThinking ? 'thinking' : 'normal',
        msg.isToolUse ? `tool:${msg.toolId ?? ''}` : '',
        content,
        Math.floor(ts / 5000),
      ].join('|');

      if (recent.has(key)) {
        continue;
      }

      deduped.push(msg);
      recent.add(key);
      if (recent.size > 200) {
        // Keep memory bounded in long chats.
        recent.clear();
        for (const kept of deduped.slice(-50)) {
          const keptTs =
            kept.timestamp instanceof Date
              ? kept.timestamp.getTime()
              : typeof kept.timestamp === 'string'
                ? new Date(kept.timestamp).getTime() || Date.now()
                : Date.now();
          const keptContent = typeof kept.content === 'string' ? kept.content : '';
          recent.add(
            [
              kept.type,
              kept.isThinking ? 'thinking' : 'normal',
              kept.isToolUse ? `tool:${kept.toolId ?? ''}` : '',
              keptContent,
              Math.floor(keptTs / 5000),
            ].join('|')
          );
        }
      }
    }

    return deduped;
  }, [chatMessages]);

  // Compute turn index for each message index.
  // A turn starts at each 'user' message. Returns -1 for messages before the first user message.
  const turnIndexByMessageIndex = useMemo(() => {
    const map: Record<number, number> = {};
    let turnIdx = -1;
    for (let i = 0; i < visibleMessages.length; i++) {
      const msg = visibleMessages[i];
      if (msg.type === 'user' && !(msg as Record<string, unknown>).isCompactBoundary) {
        turnIdx++;
      }
      map[i] = turnIdx;
    }
    return map;
  }, [visibleMessages]);

  // Check if a message is the last in its turn (next message is user or end of list)
  const isTurnEnd = useCallback(
    (index: number): boolean => {
      const currentTurn = turnIndexByMessageIndex[index];
      if (currentTurn == null || currentTurn < 0) return false;
      if (index === visibleMessages.length - 1) return true;
      const nextTurn = turnIndexByMessageIndex[index + 1];
      return nextTurn != null && nextTurn > currentTurn;
    },
    [turnIndexByMessageIndex, visibleMessages.length]
  );

  const handleTurnReviewSubmit = useCallback(
    (turnIndex: number, rating: 'good' | 'poor', reason?: string) => {
      if (currentSessionId) {
        submitTurnReview(currentSessionId, turnIndex, rating, reason);
      }
    },
    [currentSessionId, submitTurnReview]
  );

  const handleTurnReviewDelete = useCallback(
    (turnIndex: number) => {
      if (currentSessionId) {
        deleteTurnReview(currentSessionId, turnIndex);
      }
    },
    [currentSessionId, deleteTurnReview]
  );

  // Stable callback refs for itemContent (avoids breaking MessageComponent memo)
  const handlePreviewImage = useCallback(
    (img?: { src: string; alt?: string }) => {
      if (img) {
        handleUnifiedImageOpen({
          type: 'data-url',
          src: img.src,
          alt: img.alt || 'Image',
        });
      }
    },
    [handleUnifiedImageOpen]
  );

  const handleKnowledgeFeedback = useCallback(
    (entryId: string, rating: 'good' | 'poor') =>
      submitKnowledgeFeedback(entryId, rating, 'tool_query', currentSessionId!),
    [submitKnowledgeFeedback, currentSessionId]
  );

  const handleInjectionFeedback = useCallback(
    (entryId: string, rating: 'good' | 'poor') =>
      submitKnowledgeFeedback(entryId, rating, 'injection', currentSessionId!),
    [submitKnowledgeFeedback, currentSessionId]
  );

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
      <div ref={outlineContainerRef} className="h-full flex flex-row relative">
        {/* Left column: messages + input */}
        <div
          className={`flex-1 flex flex-col min-w-0 relative${isEditorMaximized && showEditor ? ' hidden' : ''}`}
        >
          {/* Messages Area - Scrollable */}
          <div className="flex-1 flex flex-col min-h-0 relative border-b border-gray-200 dark:border-gray-700">
            <div className="flex-1 flex flex-col min-w-0 min-h-0">
              {outlineViewingBranch && (
                <BranchBanner
                  label={outlineViewingBranch.label}
                  onReturn={outlineReturnToActiveBranch}
                />
              )}
              <div
                ref={scrollContainerRef}
                className={`flex-1 overflow-x-hidden relative ${
                  chatMessages.length > 0 ? 'overflow-hidden' : 'overflow-y-auto'
                }`}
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
                    opencodeModel={opencodeModel}
                    setOpencodeModel={setOpencodeModel}
                    dshModel={dshModel}
                    setDshModel={setDshModel}
                    textareaRef={textareaRef}
                    setInput={setInput}
                    onShowAllTasks={onShowAllTasks}
                  />
                ) : (
                  <Virtuoso
                    ref={virtuosoRef}
                    scrollerRef={(el) => {
                      if (el instanceof HTMLElement) {
                        el.setAttribute('data-chat-scroll', '');
                        el.tabIndex = -1; // Make focusable for browser extensions like Vimium
                      }
                    }}
                    data={visibleMessages}
                    defaultItemHeight={storedItemHeight}
                    overscan={400}
                    itemSize={handleItemSize}
                    followOutput={(isAtBottom) => {
                      if (isNavigatingRef.current) return false;
                      return isAtBottom ? 'auto' : false;
                    }}
                    initialTopMostItemIndex={
                      visibleMessages.length > 0 ? visibleMessages.length - 1 : 0
                    }
                    alignToBottom
                    skipAnimationFrameInResizeObserver={true}
                    atBottomStateChange={(atBottom) => {
                      setIsUserScrolledUp(!atBottom);
                    }}
                    atBottomThreshold={30}
                    atTopStateChange={(atTop) => {
                      setIsAtTop(atTop);
                    }}
                    increaseViewportBy={{ top: 300, bottom: 200 }}
                    rangeChanged={({ startIndex, endIndex }) => {
                      const ids = new Set<string>();
                      for (let i = startIndex; i <= endIndex; i++) {
                        const msg = visibleMessages[i];
                        if (msg?.id) ids.add(String(msg.id));
                      }
                      setVisibleMessageIds(ids);
                    }}
                    itemContent={(index, message) => {
                      const prevMessage = index > 0 ? visibleMessages[index - 1] : null;

                      if (message.isCompactBoundary) {
                        return (
                          <div className="px-0 py-1.5 sm:px-4 sm:py-2">
                            <CompactBoundaryDivider
                              trigger={message.compactTrigger}
                              preTokens={message.compactPreTokens}
                            />
                          </div>
                        );
                      }

                      const isUserMsg =
                        message.type === 'user' &&
                        !(message as Record<string, unknown>).isCompactBoundary;
                      const turnEntries =
                        isUserMsg && message.clientMessageId
                          ? (injectionById.get(message.clientMessageId) ?? [])
                          : [];

                      const showDateSeparator =
                        message.timestamp &&
                        isDifferentDay(
                          prevMessage?.timestamp as string | undefined,
                          message.timestamp as string | undefined
                        );

                      return (
                        <>
                          {showDateSeparator && (
                            <DateSeparator
                              label={getDateLabel(
                                message.timestamp as string,
                                t('common:time.today'),
                                t('common:time.yesterday')
                              )}
                            />
                          )}
                          {turnEntries.length > 0 && (
                            <KnowledgeInjectionCard
                              entries={turnEntries}
                              feedbackLoading={feedbackLoading}
                              onFeedback={handleInjectionFeedback}
                            />
                          )}
                          <div className="px-0 py-1.5 sm:px-4 sm:py-2">
                            <MessageComponent
                              message={message}
                              index={index}
                              prevMessage={prevMessage ?? undefined}
                              createDiff={createDiff}
                              onFileOpen={handleFileOpenWithImages}
                              onShowSettings={onShowSettings}
                              onGrantToolPermission={
                                handleGrantToolPermission as React.ComponentProps<
                                  typeof MessageComponent
                                >['onGrantToolPermission']
                              }
                              onPermissionDecision={handlePermissionDecision}
                              pendingPermissionRequests={pendingPermissionRequests}
                              autoExpandTools={autoExpandTools}
                              showRawParameters={showRawParameters}
                              showBashOutput={showBashOutput}
                              showThinking={showThinking}
                              selectedProject={selectedProject}
                              provider={provider}
                              model={
                                provider === 'cursor'
                                  ? cursorModel
                                  : provider === 'codex'
                                    ? codexModel
                                    : provider === 'opencode'
                                      ? opencodeModel
                                      : provider === 'dsh'
                                        ? dshModel
                                        : claudeModel
                              }
                              onRegisterImage={registerImagePath}
                              onRegisterUnifiedImage={registerImage}
                              onPreviewImage={handlePreviewImage}
                              onKnowledgeFeedback={handleKnowledgeFeedback}
                              sessionId={selectedSession?.id ?? currentSessionId ?? undefined}
                              isBookmarked={bookmarks.has(String(message?.id ?? ''))}
                              bookmarkToggling={
                                bookmarkToggling[String(message?.id ?? '')] ?? false
                              }
                              onBookmarkToggle={handleBookmarkToggle}
                              turnIndex={
                                isTurnEnd(index) && turnIndexByMessageIndex[index] >= 0
                                  ? turnIndexByMessageIndex[index]
                                  : undefined
                              }
                              turnReview={
                                isTurnEnd(index) && turnIndexByMessageIndex[index] >= 0
                                  ? turnReviews[turnIndexByMessageIndex[index]]
                                  : undefined
                              }
                              turnReviewSubmitting={
                                isTurnEnd(index) && turnIndexByMessageIndex[index] >= 0
                                  ? (turnReviewSubmitting[turnIndexByMessageIndex[index]] ?? false)
                                  : undefined
                              }
                              onTurnReviewSubmit={handleTurnReviewSubmit}
                              onTurnReviewDelete={handleTurnReviewDelete}
                              cacheTtlMs={
                                index === visibleMessages.length - 1 && !isLoading
                                  ? cacheTtl.remainingMs
                                  : undefined
                              }
                              onNavigateToSession={(_projectPath, appSessionId) =>
                                onNavigateToSession('', appSessionId)
                              }
                            />
                          </div>
                        </>
                      );
                    }}
                    components={{
                      Header: () => (
                        <PaginationIndicators
                          isLoadingMoreMessages={isLoadingMoreMessages}
                          hasMoreMessages={hasMoreMessages}
                          totalMessages={totalMessages}
                          sessionMessagesCount={sessionMessages.length}
                          chatMessagesCount={chatMessages.length}
                        />
                      ),
                      Footer: () => (
                        <div>
                          {isCompacting && (
                            <CompactingIndicator onTimeout={() => setIsCompacting(false)} />
                          )}
                          {isLoading && !isCompacting && <ThinkingIndicator />}
                          <div ref={messagesEndRef} />
                        </div>
                      ),
                    }}
                  />
                )}
              </div>
            </div>

            {/* Loading overlay shown while navigating to an outline entry */}
            {isNavigatingToMessage && (
              <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/50 dark:bg-gray-900/50 backdrop-blur-[1px]">
                <div className="flex items-center gap-2 rounded-lg bg-white dark:bg-gray-800 px-4 py-2.5 shadow-lg border border-gray-200 dark:border-gray-700">
                  <div className="animate-spin rounded-full h-4 w-4 border-2 border-gray-300 dark:border-gray-600 border-t-blue-500 dark:border-t-blue-400" />
                  <span className="text-sm text-gray-600 dark:text-gray-300">Navigating...</span>
                </div>
              </div>
            )}
          </div>

          {/* Draggable FAB + Scroll buttons container — rendered outside Messages Area to avoid CSS containment issues */}
          {chatMessages.length > 0 && (
            <div
              className={`fixed z-50 pointer-events-none group/fab-zone ${isFabDragging ? '' : 'transition-shadow duration-200'}`}
              style={fabStyle}
            >
              <div
                className="pointer-events-auto flex items-center gap-1 p-1 rounded-full bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm shadow-lg border border-gray-200/60 dark:border-gray-700/60 hover:shadow-xl hover:border-gray-300 dark:hover:border-gray-600 transition-all duration-200"
                style={{
                  cursor: isFabDragging ? 'grabbing' : 'grab',
                  userSelect: isFabDragging ? 'none' : undefined,
                  touchAction: 'none',
                }}
                onPointerDown={(e) => {
                  // Don't initiate drag when clicking on buttons
                  if ((e.target as HTMLElement).closest('button')) return;
                  handleFabPointerDown(e);
                }}
              >
                {/* Drag grip — dedicated touch target for mobile drag; double-tap to reset to bottom-right */}
                <div
                  className="w-8 h-8 rounded-full text-gray-300 dark:text-gray-600 flex items-center justify-center flex-shrink-0 cursor-grab active:cursor-grabbing"
                  aria-label="Drag to move; double-tap to reset position"
                  title="Drag to move · Double-click to reset to bottom-right"
                  onPointerDown={(e) => {
                    const now = Date.now();
                    if (now - fabGripLastPointerDownRef.current < 300) {
                      // Double-tap detected — reset FAB position, block drag
                      e.stopPropagation();
                      fabGripLastPointerDownRef.current = 0;
                      resetFabPosition();
                    } else {
                      fabGripLastPointerDownRef.current = now;
                      // Let event bubble to container to start drag
                    }
                  }}
                >
                  <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24">
                    <circle cx={8} cy={5} r={2} />
                    <circle cx={16} cy={5} r={2} />
                    <circle cx={8} cy={12} r={2} />
                    <circle cx={16} cy={12} r={2} />
                    <circle cx={8} cy={19} r={2} />
                    <circle cx={16} cy={19} r={2} />
                  </svg>
                </div>
                {/* Scroll up — shown when not at top; single-click: prev user message; double-click: scroll to top */}
                {!isAtTop && (
                  <button
                    onClick={() => {
                      const now = Date.now();
                      if (now - fabScrollUpLastClickRef.current < 300) {
                        // Double-click — scroll to top
                        if (fabScrollUpTimerRef.current) {
                          clearTimeout(fabScrollUpTimerRef.current);
                          fabScrollUpTimerRef.current = null;
                        }
                        fabScrollUpLastClickRef.current = 0;
                        scrollToTop(true);
                      } else {
                        // Possible single click — wait to confirm it's not a double
                        fabScrollUpLastClickRef.current = now;
                        fabScrollUpTimerRef.current = setTimeout(() => {
                          navigateUserMessages('backward');
                          fabScrollUpTimerRef.current = null;
                        }, 300);
                      }
                    }}
                    className="w-8 h-8 rounded-full text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors flex items-center justify-center flex-shrink-0"
                    aria-label="Click: previous user message; Double-click: scroll to top"
                    title="Click: previous user message · Double-click: scroll to top"
                  >
                    <svg
                      className="w-4 h-4"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 19V5M5 12l7-7 7 7" />
                    </svg>
                  </button>
                )}

                {/* Scroll down — shown when not at bottom; single-click: next user message; double-click: scroll to bottom */}
                {isUserScrolledUp && (
                  <button
                    onClick={() => {
                      const now = Date.now();
                      if (now - fabScrollDownLastClickRef.current < 300) {
                        // Double-click — scroll to bottom
                        if (fabScrollDownTimerRef.current) {
                          clearTimeout(fabScrollDownTimerRef.current);
                          fabScrollDownTimerRef.current = null;
                        }
                        fabScrollDownLastClickRef.current = 0;
                        scrollToBottom(true);
                      } else {
                        // Possible single click — wait to confirm it's not a double
                        fabScrollDownLastClickRef.current = now;
                        fabScrollDownTimerRef.current = setTimeout(() => {
                          navigateUserMessages('forward');
                          fabScrollDownTimerRef.current = null;
                        }, 300);
                      }
                    }}
                    className="w-8 h-8 rounded-full text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors flex items-center justify-center flex-shrink-0"
                    aria-label="Click: next user message; Double-click: scroll to bottom"
                    title="Click: next user message · Double-click: scroll to bottom"
                  >
                    <svg
                      className="w-4 h-4"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 5v14M19 12l-7 7-7-7" />
                    </svg>
                  </button>
                )}

                {/* FAB trigger (hidden in split view) */}
                {!isSplitEnabled && (
                  <div className="relative group/fab">
                    <button
                      className="w-8 h-8 rounded-full text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors flex items-center justify-center"
                      aria-label="Tools"
                    >
                      <svg
                        className="w-4 h-4 transition-transform duration-200"
                        fill="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <circle cx={12} cy={5} r={2} />
                        <circle cx={12} cy={12} r={2} />
                        <circle cx={12} cy={19} r={2} />
                      </svg>
                    </button>

                    {/* Sub-buttons — direction based on vertical position */}
                    <div
                      className={`absolute right-0 ${
                        isAboveCenter ? 'top-full pt-2' : 'bottom-full pb-2'
                      } flex flex-col items-end gap-2 transition-all duration-200 opacity-0 scale-95 pointer-events-none group-hover/fab:opacity-100 group-hover/fab:scale-100 group-hover/fab:pointer-events-auto`}
                    >
                      {/* Outline */}
                      <button
                        onClick={() => setShowOutline((v) => !v)}
                        className={`flex items-center gap-2 rounded-full shadow-md border pl-3 pr-2 py-1.5 transition-colors ${
                          showOutline
                            ? 'bg-blue-500 border-blue-500 text-white'
                            : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                        }`}
                        title="Toggle outline (⌃⌘⇧O)"
                      >
                        <span className="text-xs font-medium whitespace-nowrap min-w-[3.5rem]">
                          {t('fab.outline')}
                        </span>
                        <svg
                          className="w-4 h-4 flex-shrink-0"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <line x1="8" y1="6" x2="21" y2="6" />
                          <line x1="8" y1="12" x2="21" y2="12" />
                          <line x1="8" y1="18" x2="21" y2="18" />
                          <line x1="3" y1="6" x2="3.01" y2="6" />
                          <line x1="3" y1="12" x2="3.01" y2="12" />
                          <line x1="3" y1="18" x2="3.01" y2="18" />
                        </svg>
                      </button>

                      {/* Notebook */}
                      <button
                        onClick={() => setShowNotebook((v) => !v)}
                        className={`flex items-center gap-2 rounded-full shadow-md border pl-3 pr-2 py-1.5 transition-colors ${
                          showNotebook
                            ? 'bg-blue-500 border-blue-500 text-white'
                            : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                        }`}
                        title="Toggle notebook"
                      >
                        <span className="text-xs font-medium whitespace-nowrap min-w-[3.5rem]">
                          {t('fab.notebook')}
                        </span>
                        <svg
                          className="w-4 h-4 flex-shrink-0"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M4 19.5A2.5 2.5 0 016.5 17H20" />
                          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z" />
                        </svg>
                      </button>

                      {/* Memory */}
                      <button
                        onClick={() => setShowMemory((v) => !v)}
                        className={`flex items-center gap-2 rounded-full shadow-md border pl-3 pr-2 py-1.5 transition-colors ${
                          showMemory
                            ? 'bg-blue-500 border-blue-500 text-white'
                            : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                        }`}
                        title="Toggle memory (⌃⌘⇧M)"
                      >
                        <span className="text-xs font-medium whitespace-nowrap min-w-[3.5rem]">
                          {t('fab.memory')}
                        </span>
                        <svg
                          className="w-4 h-4 flex-shrink-0"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M12 2a7 7 0 0 1 7 7c0 2.38-1.19 4.47-3 5.74V17a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-2.26C6.19 13.47 5 11.38 5 9a7 7 0 0 1 7-7z" />
                          <path d="M10 21h4" />
                        </svg>
                      </button>

                      {/* Hub — gated on conductor_hub.enabled */}
                      {hubEnabled === true && (
                        <button
                          data-testid="fab-hub-button"
                          onClick={() => setShowHub((v) => !v)}
                          className={`flex items-center gap-2 rounded-full shadow-md border pl-3 pr-2 py-1.5 transition-colors ${
                            showHub
                              ? 'bg-blue-500 border-blue-500 text-white'
                              : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                          }`}
                          title="Toggle Conductor Hub"
                        >
                          <span className="text-xs font-medium whitespace-nowrap min-w-[3.5rem]">
                            {t('common:fab.hub', 'Hub')}
                          </span>
                          <svg
                            className="w-4 h-4 flex-shrink-0"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
                          </svg>
                        </button>
                      )}

                      {/* Canvas */}
                      <button
                        onClick={() => (showCanvas ? closeCanvas() : openCanvas())}
                        className={`flex items-center gap-2 rounded-full shadow-md border pl-3 pr-2 py-1.5 transition-colors ${
                          showCanvas
                            ? 'bg-blue-500 border-blue-500 text-white'
                            : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                        }`}
                        title="Toggle canvas"
                      >
                        <span className="text-xs font-medium whitespace-nowrap min-w-[3.5rem]">
                          {t('fab.canvas', 'Canvas')}
                        </span>
                        <svg
                          className="w-4 h-4 flex-shrink-0"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M17 3a2.828 2.828 0 114 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
                        </svg>
                      </button>

                      {/* Harness */}
                      <button
                        onClick={() => setShowHarness((v) => !v)}
                        className={`flex items-center gap-2 rounded-full shadow-md border pl-3 pr-2 py-1.5 transition-colors ${
                          showHarness
                            ? 'bg-blue-500 border-blue-500 text-white'
                            : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                        }`}
                        title="Toggle tasks panel (⌘⌃⇧W)"
                      >
                        <span className="text-xs font-medium whitespace-nowrap min-w-[3.5rem]">
                          {t('fab.harness', 'Harness')}
                        </span>
                        <svg
                          className="w-4 h-4 flex-shrink-0"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
                          <path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2" />
                          <path d="M12 11h4" />
                          <path d="M12 16h4" />
                          <path d="M8 11h.01" />
                          <path d="M8 16h.01" />
                        </svg>
                      </button>

                      {/* Scheduler */}
                      <button
                        onClick={() => setShowScheduler((v) => !v)}
                        className={`flex items-center gap-2 rounded-full shadow-md border pl-3 pr-2 py-1.5 transition-colors ${
                          showScheduler
                            ? 'bg-blue-500 border-blue-500 text-white'
                            : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                        }`}
                        title="Toggle scheduler panel"
                      >
                        <span className="text-xs font-medium whitespace-nowrap min-w-[3.5rem]">
                          {t('fab.scheduler', 'Scheduler')}
                        </span>
                        <CalendarClock className="w-4 h-4 flex-shrink-0" />
                      </button>

                      {/* Share — owner-side session share link; gated on having a session id */}
                      {selectedSession?.id && (
                        <button
                          data-testid="fab-share-button"
                          onClick={() => setShowShare(true)}
                          className="flex items-center gap-2 rounded-full shadow-md border pl-3 pr-2 py-1.5 transition-colors bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
                          title={t('share:fab.tooltip')}
                        >
                          <span className="text-xs font-medium whitespace-nowrap min-w-[3.5rem]">
                            {t('share:fab.label', 'Share')}
                          </span>
                          <Share2 className="w-4 h-4 flex-shrink-0" />
                        </button>
                      )}

                      {/* Split View */}
                      <button
                        onClick={() => onSplitChange?.(!isSplitEnabled)}
                        className={`flex items-center gap-2 rounded-full shadow-md border pl-3 pr-2 py-1.5 transition-colors ${
                          isSplitEnabled
                            ? 'bg-blue-500 border-blue-500 text-white'
                            : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                        }`}
                        title={
                          isSplitEnabled
                            ? t('fab.splitDisable', 'Exit split view')
                            : t('fab.splitEnable', 'Split view')
                        }
                      >
                        <span className="text-xs font-medium whitespace-nowrap min-w-[3.5rem]">
                          {t('fab.split', 'Split')}
                        </span>
                        <svg
                          className="w-4 h-4 flex-shrink-0"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7"
                          />
                        </svg>
                      </button>

                      {/* Presentation Mode */}
                      <button
                        onClick={presentation.enter}
                        className="flex items-center gap-2 rounded-full shadow-md border pl-3 pr-2 py-1.5 transition-colors bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
                        title={t('fab.presentEnable', 'Enter presentation mode')}
                      >
                        <span className="text-xs font-medium whitespace-nowrap min-w-[3.5rem]">
                          {t('fab.present', 'Present')}
                        </span>
                        <svg
                          className="w-4 h-4 flex-shrink-0"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M7 4v16M17 4v16M3 8h4m10 0h4M3 12h18M3 16h4m10 0h4M4 20h16a1 1 0 001-1V5a1 1 0 00-1-1H4a1 1 0 00-1 1v14a1 1 0 001 1z"
                          />
                        </svg>
                      </button>

                      {/* Memory Debug (dev only) */}
                      {debugAvailable && (
                        <button
                          onClick={() => setShowDebug((v) => !v)}
                          className={`flex items-center gap-2 rounded-full shadow-md border pl-3 pr-2 py-1.5 transition-colors ${
                            showDebug
                              ? 'bg-blue-500 border-blue-500 text-white'
                              : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                          }`}
                          title="Debug"
                        >
                          <span className="text-xs font-medium whitespace-nowrap min-w-[3.5rem]">
                            {t('fab.debug')}
                          </span>
                          <svg
                            className="w-4 h-4 flex-shrink-0"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M12 2a4 4 0 0 0-4 4v2H6a2 2 0 0 0-2 2v1h16v-1a2 2 0 0 0-2-2h-2V6a4 4 0 0 0-4-4z" />
                            <path d="M4 13h16" />
                            <path d="M4 17h16" />
                            <path d="M8 21h8" />
                            <path d="M2 10h2" />
                            <path d="M20 10h2" />
                          </svg>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Memory Debug Window (dev only) */}
          {showDebug && <MemoryDebugWindow onClose={() => setShowDebug(false)} />}

          {/* Floating Notebook */}
          {showNotebook && (
            <FloatingNotebook visible={showNotebook} onClose={() => setShowNotebook(false)} />
          )}

          {/* Floating Hub */}
          {showHub && hubEnabled === true && (
            <FloatingHub visible={showHub} onClose={() => setShowHub(false)} />
          )}

          {/* Floating Memory */}
          {showMemory && (
            <FloatingMemory
              visible={showMemory}
              projectName={selectedProject?.name}
              onClose={() => setShowMemory(false)}
            />
          )}

          {/* Floating Canvas */}
          {showCanvas && (
            <FloatingCanvas
              visible={showCanvas}
              options={canvasOptions}
              exportPng={exportPng}
              exportJson={exportJson}
              onExportPngChange={setExportPng}
              onExportJsonChange={setExportJson}
              onClose={closeCanvas}
              onAttach={handleCanvasAttach}
            />
          )}

          {/* Floating Harness */}
          {showHarness && (
            <FloatingHarness
              visible={showHarness}
              onClose={() => setShowHarness(false)}
              currentMainSessionId={currentSessionId}
              onNavigateToSession={(sid) => onNavigateToSession('', sid)}
            />
          )}

          {/* Floating Scheduler */}
          {showScheduler && (
            <FloatingScheduler
              visible={showScheduler}
              onClose={() => setShowScheduler(false)}
              onNavigateToSession={(sid) => onNavigateToSession('', sid)}
              initialProjectFilter={schedulerProjectFilter}
            />
          )}

          {/* Share Dialog — owner-side share link management */}
          {showShare && selectedSession?.id && (
            <ShareDialog
              appSessionId={selectedSession.id}
              open={showShare}
              onClose={() => setShowShare(false)}
            />
          )}

          {/* Auto-hide trigger zone */}
          <div
            className="flex-shrink-0"
            style={{ height: isInputVisible ? 0 : 8 }}
            {...triggerProps}
          />

          {/* Input Area - Fixed Bottom */}
          <div
            ref={inputAreaRef}
            className={`p-2 sm:p-3 md:p-3 flex-shrink-0 ${
              isInputFocused ? 'pb-2 sm:pb-3 md:pb-3' : 'pb-2 sm:pb-3 md:pb-3'
            }`}
            {...inputAreaProps}
          >
            <div className="flex-1">
              <ClaudeStatus
                status={claudeStatus ?? undefined}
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
                  onThinkingModeChange={(mode) => setThinkingMode(mode)}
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
              {/* End SessionListItem button - shows when session exists but not loading (stuck state) */}
              {!isLoading &&
                (currentSessionId || selectedSession?.id) &&
                chatMessages.length > 0 && (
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
                    onScrollToBottom={() => scrollToBottom(true)}
                    linkedSessionCount={linkedSessionIds.length}
                    onToggleLinkedSessions={() => setShowLinkedSessionsPicker(true)}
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
              setChatMessages={(value) => {
                if (typeof value === 'function') {
                  const produced = value([]);
                  setChatMessages((prev) => [
                    ...prev,
                    ...produced.map(toMessageComponentMessageFromUnknown),
                  ]);
                  return;
                }
                setChatMessages(value.map(toMessageComponentMessageFromUnknown));
              }}
              scrollToBottom={scrollToBottom}
              cursorModel={cursorModel}
              codexModel={codexModel}
              claudeModel={claudeModel}
              opencodeModel={opencodeModel}
              dshModel={dshModel}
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
              showCommandMenu={showCommandMenu}
              filteredCommands={filteredCommands}
              commandQuery={commandQuery}
              selectedCommandIndex={selectedCommandIndex}
              commandQueryTimerRef={commandQueryTimerRef}
              setShowCommandMenu={setShowCommandMenu}
              setCommandQuery={setCommandQuery}
              setSelectedCommandIndex={setSelectedCommandIndex}
              slashCommands={slashCommands}
              executeCommand={executeCommand as (command: GrouperCommand) => void}
              pendingResumeSessionAt={pendingResumeSessionAt}
              clearPendingResumeSessionAt={() => setPendingResumeSessionAt(null)}
              onEditImage={handleEditImage}
              onImageFilesHandlerReady={handleImageFilesHandlerReady}
              disabled={!!outlineViewingBranch}
              promptSuggestion={promptSuggestion}
              onClearSuggestion={clearSuggestion}
              onAcceptSuggestion={acceptSuggestion}
              onRefreshKnowledgeRefs={fetchSessionRefs}
              linkedSessionIds={linkedSessionIds}
            />
            {showLinkedSessionsPicker && selectedProject && (
              <LinkedSessionsPickerModal
                projectPath={selectedProject.path}
                linkedSessionIds={linkedSessionIds}
                onChange={setLinkedSessionIds}
                onClose={() => setShowLinkedSessionsPicker(false)}
              />
            )}
          </div>
        </div>

        {/* Outline resize handle */}
        {showOutline && !(isEditorMaximized && showEditor) && (
          <div
            className={`h-full w-1 cursor-col-resize flex-shrink-0 group touch-none ${
              isResizingOutline ? 'bg-primary' : 'hover:bg-primary/50'
            }`}
            onPointerDown={handleOutlineResizeStart}
            onPointerMove={handleOutlineResizeMove}
            onPointerUp={handleOutlineResizeEnd}
            onDoubleClick={handleOutlineResizeDoubleClick}
            title="拖动调整宽度，双击重置"
          >
            <div
              className={`h-full w-full ${isResizingOutline ? '' : 'group-hover:bg-primary/30'}`}
            />
          </div>
        )}

        {/* Outline Panel - right side, full height */}
        <SessionOutlinePanel
          visible={showOutline && !(isEditorMaximized && showEditor)}
          entries={outlineEntries}
          detail={outlineDetail}
          onDetailChange={setOutlineDetail}
          onNavigate={(id, messageIndex) => scrollToMessage(id, messageIndex)}
          isLoading={isOutlineLoading}
          loadedCount={sessionMessages.length}
          totalCount={totalMessages}
          sessionId={currentSessionId}
          activeMessageIds={visibleMessageIds}
          width={outlineWidth}
          treeData={outlineTreeData}
          collapseState={outlineCollapseState}
          onToggleNode={outlineToggleNode}
          onSwitchBranch={outlineSwitchBranch}
          viewingBranch={outlineViewingBranch}
          isTreeLoading={isOutlineTreeLoading}
          rawData={outlineRawData}
          isRawLoading={isOutlineRawLoading}
          onFetchRaw={outlineFetchRawEntries}
          onLoadMoreRaw={outlineLoadMoreRawEntries}
          onClose={() => setShowOutline(false)}
          onNavigateToSession={(sid) => onNavigateToSession('', sid)}
          changedFilesData={outlineChangedFilesData}
          isChangedFilesLoading={isOutlineChangedFilesLoading}
          onFetchChangedFiles={outlineFetchChangedFiles}
          onFileClick={handleFileOpenViaVSCode}
        />

        {/* Editor resize handle */}
        {showEditor && !isEditorMaximized && (
          <div
            className={`h-full w-1 cursor-col-resize flex-shrink-0 group touch-none ${
              isResizingEditor ? 'bg-primary' : 'hover:bg-primary/50'
            }`}
            onPointerDown={handleEditorResizeStart}
            onPointerMove={handleEditorResizeMove}
            onPointerUp={handleEditorResizeEnd}
            title="Drag to resize editor"
          >
            <div
              className={`h-full w-full ${isResizingEditor ? '' : 'group-hover:bg-primary/30'}`}
            />
          </div>
        )}

        {/* Editor Panel - right side, full height */}
        <EditorPanel
          visible={showEditor}
          workspacePath={selectedProject?.path ?? null}
          onClose={() => {
            setShowEditor(false);
          }}
          width={editorWidth}
          isResizing={isResizingEditor}
          isMaximized={isEditorMaximized}
          onMaximizeToggle={() => setIsEditorMaximized((v) => !v)}
        />
      </div>

      {/* Rewind message selector modal */}
      {showRewindSelector && (
        <RewindMessageSelector
          messages={chatMessages}
          onSelect={handleRewindSelect}
          onCancel={() => setShowRewindSelector(false)}
        />
      )}

      {presentation.isActive && (
        <PresentationOverlay
          messages={visibleMessages as unknown as AppChatMessage[]}
          filterLevel={presentation.filterLevel}
          fontSize={presentation.fontSize}
          toolbarVisible={presentation.toolbarVisible}
          onExit={presentation.exit}
          onFilterChange={presentation.setFilterLevel}
          onFontSizeChange={presentation.setFontSize}
        />
      )}
    </>
  );
};

export default React.memo(ChatInterface);
