import React, { useCallback, useRef, useState, useEffect } from 'react';

import CommandMenu from '@/components/CommandMenu';
import AttachedImagesBar from '@/features/chat/components/AttachedImagesBar';
import SessionMentionDropdown from '@/features/chat/components/ChatInput/SessionMentionDropdown';
import TextareaWithHighlight from '@/features/chat/components/ChatInput/TextareaWithHighlight';
import { useKeyboardHandlers } from '@/features/chat/components/ChatInput/useKeyboardHandlers';
import { useMessageSubmit } from '@/features/chat/components/ChatInput/useMessageSubmit';
import { useSelectionHandlers } from '@/features/chat/components/ChatInput/useSelectionHandlers';
import FileDropdown from '@/features/chat/components/FileDropdown';
import InputControls from '@/features/chat/components/InputControls';
import { useFileMentions } from '@/hooks/useFileMentions';
import { useImageAttachments } from '@/hooks/useImageOperations';
import { useKnowledgeMentions } from '@/hooks/useKnowledgeMentions';
import { useSessionMentions } from '@/hooks/useSessionMentions';
import { useVideoAttachments } from '@/hooks/useVideoAttachments';
import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type { TokenBudget } from '@/features/chat/types';
import type { AppChatMessage } from '@/types/ui-message';
import type { Command } from '@/utils/commandGrouper';
import type { ProjectViewModel, SessionListItem, WsCommand } from '@shared/models';

const log = createLogger('ChatInput');

/** Provider type for chat sessions */
type Provider = 'claude' | 'cursor' | 'codex' | 'opencode' | 'dsh';

interface PendingViewSession {
  sessionId: string | null;
  startedAt: number;
}

/** Thinking mode configuration */
interface ThinkingMode {
  id: string;
  prefix?: string;
}

interface CommandStats {
  count: number;
  recent: number;
}

type SubmitChatMessage = AppChatMessage;

const THINKING_MODES: ThinkingMode[] = [
  { id: 'none' },
  { id: 'think', prefix: 'think' },
  { id: 'think-hard', prefix: 'think hard' },
  { id: 'think-harder', prefix: 'think harder' },
  { id: 'ultrathink', prefix: 'ultrathink' },
];

/** Safe localStorage interface */
interface SafeLocalStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

/** ChatInput component props */
interface ChatInputProps {
  selectedProject: ProjectViewModel | null;
  selectedSession: SessionListItem | null;
  currentSessionId: string | null;
  input: string;
  setInput: React.Dispatch<React.SetStateAction<string>>;
  isLoading: boolean;
  setIsLoading: React.Dispatch<React.SetStateAction<boolean>>;
  provider: Provider;
  sendMessage: (message: WsCommand) => void;
  onSessionActive: (
    sessionId: string,
    context?: { projectName?: string; session?: SessionListItem }
  ) => void;
  onNavigateToSession?: (projectId: string, sessionId: string) => void;
  chatMessages?: SubmitChatMessage[];
  setChatMessages: React.Dispatch<React.SetStateAction<SubmitChatMessage[]>>;
  scrollToBottom: () => void;
  cursorModel: string;
  codexModel: string;
  claudeModel: string;
  opencodeModel: string;
  dshModel: string;
  tokenBudget?: TokenBudget;
  permissionMode: string;
  setPermissionMode: React.Dispatch<React.SetStateAction<string>>;
  sendByCtrlEnter: boolean;
  thinkingMode: string;
  setThinkingMode: React.Dispatch<React.SetStateAction<string>>;
  pendingViewSessionRef: React.MutableRefObject<PendingViewSession | null>;
  onInputFocusChange?: (focused: boolean) => void;
  safeLocalStorage: SafeLocalStorage;
  isTextareaExpanded: boolean;
  setIsTextareaExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  /** Command menu state from useCommandHandling in ChatInterface */
  showCommandMenu: boolean;
  filteredCommands: Command[];
  commandQuery: string;
  selectedCommandIndex: number;
  commandQueryTimerRef: React.MutableRefObject<NodeJS.Timeout | null>;
  setShowCommandMenu: React.Dispatch<React.SetStateAction<boolean>>;
  setCommandQuery: React.Dispatch<React.SetStateAction<string>>;
  setSelectedCommandIndex: React.Dispatch<React.SetStateAction<number>>;
  /** All available slash commands for command interception */
  slashCommands: Command[];
  /** Execute a slash command through the command handling pipeline */
  executeCommand: (command: Command) => void;
  /** Pending resumeSessionAt UUID for conversation rewind */
  pendingResumeSessionAt?: string | null;
  /** Clear the pending resumeSessionAt after it's been used */
  clearPendingResumeSessionAt?: () => void;
  /** Canvas integration */
  onEditImage?: (fileId: string, file: File) => void;
  /** Called with handleImageFiles so parent can add images programmatically */
  onImageFilesHandlerReady?: (handlers: {
    handleImageFiles: (files: File[]) => void;
    handleReplaceImage: (fileId: string, newFile: File) => void;
  }) => void;
  /** Disable input (e.g. when viewing an abandoned branch) */
  disabled?: boolean;
  /** Prompt suggestion text to display as gray placeholder */
  promptSuggestion?: string | null;
  /** Called when suggestion should be cleared (user starts typing) */
  onClearSuggestion?: () => void;
  /** Called when user accepts suggestion (Tab/Right Arrow) — returns text */
  onAcceptSuggestion?: () => string | null;
  /** Refresh knowledge refs after message submit (for per-message injection) */
  onRefreshKnowledgeRefs?: (sessionId: string) => void;
  /** Pre-selected linked session IDs for knowledge injection on new sessions */
  linkedSessionIds?: string[];
}

function ChatInput({
  selectedProject,
  selectedSession,
  currentSessionId,
  input,
  setInput,
  isLoading,
  setIsLoading,
  provider,
  sendMessage,
  onSessionActive,
  onNavigateToSession,
  setChatMessages,
  scrollToBottom,
  cursorModel,
  codexModel,
  claudeModel,
  opencodeModel,
  dshModel,
  permissionMode,
  setPermissionMode,
  sendByCtrlEnter,
  thinkingMode,
  setThinkingMode,
  pendingViewSessionRef,
  onInputFocusChange,
  safeLocalStorage,
  isTextareaExpanded,
  setIsTextareaExpanded,
  showCommandMenu,
  filteredCommands,
  commandQuery,
  selectedCommandIndex,
  commandQueryTimerRef,
  setShowCommandMenu,
  setCommandQuery,
  setSelectedCommandIndex,
  slashCommands,
  executeCommand,
  pendingResumeSessionAt,
  clearPendingResumeSessionAt,
  onEditImage,
  onImageFilesHandlerReady,
  disabled,
  promptSuggestion,
  onClearSuggestion,
  onAcceptSuggestion,
  onRefreshKnowledgeRefs,
  linkedSessionIds,
}: ChatInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [isInputFocused, setIsInputFocused] = useState<boolean>(false);
  const [cursorPosition, setCursorPosition] = useState<number>(0);
  const [debouncedInput, setDebouncedInput] = useState<string>('');
  const [slashPosition, setSlashPosition] = useState<number>(-1);
  const [frequentCommands, setFrequentCommands] = useState<string[]>([]);

  const {
    attachedVideo,
    videoUploading,
    videoError,
    videoProcessingStatus,
    handleVideoFile,
    handleRemoveVideo,
    clearVideo,
    setVideoUploading,
    setVideoError,
    setVideoProcessingStatus,
  } = useVideoAttachments();

  const {
    attachedImages,
    uploadingImages,
    imageErrors,
    handleRemoveImage,
    handleReplaceImage,
    handlePaste,
    clearImages,
    getRootProps,
    getInputProps,
    open,
    handleImageFiles,
  } = useImageAttachments({ onVideoFile: handleVideoFile });

  // Expose image handlers to parent for canvas integration
  useEffect(() => {
    onImageFilesHandlerReady?.({ handleImageFiles, handleReplaceImage });
  }, [handleImageFiles, handleReplaceImage, onImageFilesHandlerReady]);

  // Wrap paste handler to also detect video
  const handlePasteWithVideo = useCallback(
    (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      if (e.clipboardData) {
        const items = Array.from(e.clipboardData.items) as DataTransferItem[];
        for (const item of items) {
          if (item.type.startsWith('video/')) {
            const file = item.getAsFile();
            if (file) {
              e.preventDefault();
              handleVideoFile(file);
              return;
            }
          }
        }
      }
      handlePaste(e);
    },
    [handlePaste, handleVideoFile]
  );

  // Handle edit image from AttachedImagesBar → find file → pass to parent
  const handleEditImageInternal = useCallback(
    (fileId: string) => {
      if (!onEditImage) return;
      const image = attachedImages.find((img) => img.id === fileId);
      if (image?.file) {
        onEditImage(fileId, image.file);
      }
    },
    [attachedImages, onEditImage]
  );

  // Load frequent commands from localStorage
  useEffect(() => {
    const saved = safeLocalStorage.getItem('commandStats');
    if (saved) {
      try {
        const stats: Record<string, CommandStats> = JSON.parse(saved);
        const sorted = Object.entries(stats)
          .sort(([, a], [, b]) => b.count + b.recent * 2 - (a.count + a.recent * 2))
          .slice(0, 3)
          .map(([name]) => name);
        setFrequentCommands(sorted);
      } catch (_e) {
        log.error('failed to parse command stats', { err: _e });
      }
    }
  }, [safeLocalStorage]);

  // Reset the command menu state
  const resetCommandMenu = useCallback(() => {
    setShowCommandMenu(false);
    setSlashPosition(-1);
    setCommandQuery('');
    setSelectedCommandIndex(-1);
    if (commandQueryTimerRef.current) {
      clearTimeout(commandQueryTimerRef.current);
    }
  }, [setShowCommandMenu, setCommandQuery, setSelectedCommandIndex, commandQueryTimerRef]);

  // Detect slash command in input and update menu state
  const detectCommand = useCallback(
    (inputValue: string, cursorPos: number) => {
      if (!inputValue.trim()) {
        setShowCommandMenu(false);
        setSlashPosition(-1);
        setCommandQuery('');
        return;
      }

      const textBeforeCursor = inputValue.slice(0, cursorPos);

      // Check if we're in a code block
      const backticksBefore = (textBeforeCursor.match(/```/g) || []).length;
      const inCodeBlock = backticksBefore % 2 === 1;

      if (inCodeBlock) {
        setShowCommandMenu(false);
        setSlashPosition(-1);
        setCommandQuery('');
        return;
      }

      // Find the last slash before cursor that could start a command
      const slashPattern = /(^|\s)\/(\S*)$/;
      const match = textBeforeCursor.match(slashPattern);

      if (match) {
        const slashPos = match.index! + match[1].length;
        const query = match[2];

        setSlashPosition(slashPos);
        setCommandQuery(query);
        setSelectedCommandIndex(-1);

        if (commandQueryTimerRef.current) {
          clearTimeout(commandQueryTimerRef.current);
        }

        commandQueryTimerRef.current = setTimeout(() => {
          setShowCommandMenu(true);
        }, 100);
      } else {
        setShowCommandMenu(false);
        setSlashPosition(-1);
        setCommandQuery('');
        setSelectedCommandIndex(-1);
        if (commandQueryTimerRef.current) {
          clearTimeout(commandQueryTimerRef.current);
        }
      }
    },
    [setShowCommandMenu, setCommandQuery, setSelectedCommandIndex, commandQueryTimerRef]
  );

  // Update command usage stats in localStorage
  const updateCommandStats = useCallback(
    (commandName: string) => {
      const stats = safeLocalStorage.getItem('commandStats');
      let commandStats: Record<string, CommandStats> = {};

      try {
        if (stats) commandStats = JSON.parse(stats);
      } catch (_e) {
        log.error('failed to parse command stats', { err: _e });
      }

      if (!commandStats[commandName]) {
        commandStats[commandName] = { count: 0, recent: 0 };
      }

      commandStats[commandName].count++;
      commandStats[commandName].recent = Date.now();

      safeLocalStorage.setItem('commandStats', JSON.stringify(commandStats));
    },
    [safeLocalStorage]
  );

  // Handle keyboard navigation in command menu
  const handleCommandKeyDown = useCallback(
    (e: React.KeyboardEvent): boolean => {
      if (!showCommandMenu || filteredCommands.length === 0) {
        return false;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedCommandIndex((prev) => (prev < filteredCommands.length - 1 ? prev + 1 : 0));
        return true;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedCommandIndex((prev) => (prev > 0 ? prev - 1 : filteredCommands.length - 1));
        return true;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        resetCommandMenu();
        return true;
      }

      return false;
    },
    [showCommandMenu, filteredCommands.length, resetCommandMenu, setSelectedCommandIndex]
  );

  const {
    showFileDropdown,
    filteredFiles,
    selectedFileIndex,
    atSymbolPosition,
    fileMentionRegex,
    fileMentionSet,
    setShowFileDropdown,
    setFileList,
    setFileMentions,
    setSelectedFileIndex,
    setAtSymbolPosition,
  } = useFileMentions(input, cursorPosition);

  const {
    showKnowledgeDropdown,
    filteredEntries: knowledgeEntries,
    selectedIndex: knowledgeSelectedIndex,
    hashPosition,
    knowledgeMentions,
    knowledgeMentionRegex,
    knowledgeMentionSet,
    setShowKnowledgeDropdown,
    setSelectedIndex: setKnowledgeSelectedIndex,
    addMention,
  } = useKnowledgeMentions(input, cursorPosition);

  const {
    showSessionDropdown,
    filteredSessions,
    selectedIndex: sessionSelectedIndex,
    starPosition,
    sessionMentionRegex,
    sessionMentionSet,
    setShowSessionDropdown,
    setSelectedIndex: setSessionSelectedIndex,
  } = useSessionMentions(input, cursorPosition, {
    currentProjectPath: selectedProject?.path ?? '',
    excludeIds: currentSessionId ? [currentSessionId] : [],
  });

  const selectKnowledge = useCallback(
    (entry: { id: string; content: string }) => {
      const mention = addMention(entry);
      const before = input.slice(0, hashPosition);
      const afterCursor = input.slice(cursorPosition);
      setInput(before + mention + ' ' + afterCursor);
      setShowKnowledgeDropdown(false);
    },
    [addMention, input, hashPosition, cursorPosition, setInput, setShowKnowledgeDropdown]
  );

  const { handleSubmit: submitMessage } = useMessageSubmit({
    selectedProject,
    selectedSession: selectedSession,
    currentSessionId,
    provider,
    thinkingModes: THINKING_MODES,
    thinkingMode,
    setChatMessages,
    scrollToBottom,
    onSessionActive,
    onNavigateToSession,
    sendMessage: sendMessage,
    cursorModel,
    codexModel,
    claudeModel,
    opencodeModel,
    dshModel,
    permissionMode,
    setInput,
    setIsLoading,
    setIsTextareaExpanded,
    setThinkingMode,
    pendingViewSessionRef,
    safeLocalStorage,
    clearImages,
    clearVideo,
    setFileMentions,
    textareaRef: textareaRef,
    pendingResumeSessionAt,
    clearPendingResumeSessionAt,
    attachedVideo,
    setVideoUploading,
    setVideoError,
    setVideoProcessingStatus,
    onRefreshKnowledgeRefs,
    linkedSessionIds,
  });

  const { selectFile, selectCommand, selectSession } = useSelectionHandlers({
    input,
    atSymbolPosition,
    slashPosition,
    cursorPosition,
    setInput,
    setCursorPosition,
    setFileMentions,
    setShowFileDropdown,
    setAtSymbolPosition,
    resetCommandMenu,
    updateCommandStats,
    textareaRef,
  });

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();

      const trimmedInput = input.trim();
      if (!trimmedInput) return;

      // Process knowledge mentions: extract them and build context block
      let processedInput = trimmedInput;
      if (knowledgeMentions.length > 0) {
        // Strip mention syntax from display text, keep just the label
        processedInput = trimmedInput.replace(
          /#\[([^\]]*)\]\([a-f0-9-]+\)/g,
          (_, label) => `[${label}]`
        );

        // Append referenced knowledge context
        const entryIds = knowledgeMentions.map((m) => m.entryId);
        const refsBlock = knowledgeMentions.map((m) => `- ${m.label} (${m.entryId})`).join('\n');
        processedInput += `\n\n<referenced-knowledge>\n${refsBlock}\n</referenced-knowledge>`;

        // Write session refs (best-effort, don't block send)
        if (currentSessionId) {
          authenticatedFetch('/api/internal/knowledge/session-refs', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionId: currentSessionId,
              entryIds,
              refType: 'mention',
            }),
          }).catch(() => {});
        }
      }

      // Intercept slash commands — execute through the command pipeline
      if (trimmedInput.startsWith('/')) {
        const commandName = trimmedInput.split(/\s/)[0];
        const matchingCommand = slashCommands.find((c) => c.name === commandName);
        if (matchingCommand) {
          executeCommand(matchingCommand);
          return;
        }
      }

      // When agent is running, inject message via REST API instead of WebSocket
      if (isLoading && currentSessionId && selectedProject) {
        const userMessage: AppChatMessage = {
          type: 'user',
          content: processedInput,
          timestamp: new Date(),
        };
        setChatMessages((prev) => [...prev, userMessage]);
        setInput('');
        setIsTextareaExpanded(false);
        if (textareaRef.current) {
          textareaRef.current.style.height = 'auto';
        }
        setTimeout(() => scrollToBottom(), 100);

        try {
          const response = await authenticatedFetch(
            `/api/internal/sessions/${currentSessionId}/message`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                projectPath: selectedProject.path,
                message: processedInput,
              }),
            }
          );
          if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error((errorData as { error?: string }).error || 'Failed to inject message');
          }
        } catch (error) {
          setChatMessages((prev) => [
            ...prev,
            {
              type: 'error',
              content: `Failed to inject message: ${error instanceof Error ? error.message : 'Unknown error'}`,
              timestamp: new Date(),
            },
          ]);
        }
        return;
      }

      await submitMessage(e, processedInput, attachedImages, attachedVideo);
    },
    [
      isLoading,
      currentSessionId,
      selectedProject,
      submitMessage,
      input,
      attachedImages,
      attachedVideo,
      slashCommands,
      executeCommand,
      setChatMessages,
      setInput,
      setIsTextareaExpanded,
      scrollToBottom,
      knowledgeMentions,
    ]
  );

  const { handleKeyDown } = useKeyboardHandlers({
    showCommandMenu,
    filteredCommands,
    selectedCommandIndex,
    handleCommandKeyDown: handleCommandKeyDown,
    selectCommand,
    showFileDropdown,
    filteredFiles,
    selectedFileIndex,
    setSelectedFileIndex,
    selectFile,
    setShowFileDropdown,
    showKnowledgeDropdown,
    knowledgeEntries,
    knowledgeSelectedIndex,
    setKnowledgeSelectedIndex,
    selectKnowledge,
    setShowKnowledgeDropdown,
    showSessionDropdown,
    sessionSelectedIndex,
    filteredSessions,
    setSessionSelectedIndex,
    setShowSessionDropdown,
    onSelectSession: (s) =>
      selectSession(
        { id: s.id, projectPath: s.projectPath, title: s.lastUserMessage || s.summary || s.id },
        starPosition,
        input,
        setInput,
        setCursorPosition,
        textareaRef
      ),
    provider,
    permissionMode,
    setPermissionMode,
    selectedSession: selectedSession,
    sendByCtrlEnter,
    handleSubmit,
    promptSuggestion,
    onAcceptSuggestion,
    input,
    setInput,
  });

  useEffect(() => {
    if (onInputFocusChange) onInputFocusChange(isInputFocused);
  }, [isInputFocused, onInputFocusChange]);

  useEffect(() => {
    if (selectedProject && input !== '') {
      safeLocalStorage.setItem(`draft_input_${selectedProject.name}`, input);
    } else if (selectedProject && input === '') {
      safeLocalStorage.removeItem(`draft_input_${selectedProject.name}`);
    }
  }, [input, selectedProject, safeLocalStorage]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedInput(input), 150);
    return () => clearTimeout(timer);
  }, [input]);

  useEffect(() => {
    const loadProjectFiles = async () => {
      if (!selectedProject || !debouncedInput.includes('@')) return;
      try {
        const response = await authenticatedFetch(`/api/projects/${selectedProject.name}/files`);
        if (!response.ok) return;
        const tree = (await response.json()) || [];

        // Flatten the nested file tree into a flat list of files
        interface TreeNode {
          name: string;
          path: string;
          type: string;
          children?: TreeNode[];
        }
        const flatFiles: { name: string; path: string }[] = [];
        const flatten = (nodes: TreeNode[]) => {
          for (const node of nodes) {
            if (node.type === 'file') {
              flatFiles.push({ name: node.name, path: node.path });
            }
            if (node.children) {
              flatten(node.children);
            }
          }
        };
        flatten(tree);
        setFileList(flatFiles);
      } catch (error) {
        log.error('failed to load project files', { err: error });
      }
    };
    loadProjectFiles();
  }, [selectedProject, selectedProject?.name, debouncedInput, setFileList]);

  const handleTranscript = useCallback(
    (text: string) => {
      if (text.trim()) {
        setInput((prevInput: string) => {
          const newInput = prevInput.trim() ? `${prevInput} ${text}` : text;
          setTimeout(() => {
            if (textareaRef.current) {
              textareaRef.current.style.height = 'auto';
              textareaRef.current.style.height = textareaRef.current.scrollHeight + 'px';
              const lineHeight = parseInt(window.getComputedStyle(textareaRef.current).lineHeight);
              setIsTextareaExpanded(textareaRef.current.scrollHeight > lineHeight * 2);
            }
          }, 0);
          return newInput;
        });
      }
    },
    [setInput, setIsTextareaExpanded]
  );

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const newValue = e.target.value;
      const cursorPos = e.target.selectionStart;
      setInput(newValue);
      setCursorPosition(cursorPos);
      if (!newValue.trim()) {
        e.target.style.height = 'auto';
        setIsTextareaExpanded(false);
      }
      detectCommand(newValue, cursorPos);
      // Clear suggestion when user starts typing
      if (newValue && onClearSuggestion) {
        onClearSuggestion();
      }
    },
    [setInput, setIsTextareaExpanded, detectCommand, onClearSuggestion]
  );

  // Handle file drops — route to image or video handler based on MIME type
  const handleFileDrop = useCallback(
    (e: React.DragEvent) => {
      if (!e.dataTransfer?.files) return;
      const files = Array.from(e.dataTransfer.files);
      const videoFiles = files.filter((f) => f.type.startsWith('video/'));
      const imageFiles = files.filter((f) => f.type.startsWith('image/'));

      if (videoFiles.length > 0) {
        handleVideoFile(videoFiles[0]); // only one video at a time
      }
      if (imageFiles.length > 0) {
        handleImageFiles(imageFiles);
      }
    },
    [handleVideoFile, handleImageFiles]
  );

  const handleClearInput = useCallback(() => {
    setInput('');
    setIsTextareaExpanded(false);
    resetCommandMenu();
    clearImages();
    clearVideo();
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.focus();
    }
  }, [setInput, setIsTextareaExpanded, resetCommandMenu, clearImages, clearVideo]);

  return (
    <form onSubmit={handleSubmit} className="relative max-w-4xl mx-auto">
      <AttachedImagesBar
        attachedImages={attachedImages}
        uploadingImages={uploadingImages}
        imageErrors={imageErrors}
        onRemoveImage={handleRemoveImage}
        onEditImage={handleEditImageInternal}
        attachedVideo={attachedVideo}
        videoUploading={videoUploading}
        videoProcessingStatus={videoProcessingStatus}
        videoError={videoError}
        onRemoveVideo={handleRemoveVideo}
      />
      <FileDropdown
        files={filteredFiles}
        selectedIndex={selectedFileIndex}
        onSelectFile={selectFile}
        isVisible={showFileDropdown}
      />
      {showKnowledgeDropdown && knowledgeEntries.length > 0 && (
        <div className="absolute bottom-full left-0 right-0 mb-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg max-h-64 overflow-y-auto z-50">
          {knowledgeEntries.map((entry, idx) => (
            <button
              key={entry.id}
              onClick={() => selectKnowledge(entry)}
              className={`w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-gray-100 dark:hover:bg-gray-700 ${
                idx === knowledgeSelectedIndex ? 'bg-blue-50 dark:bg-blue-900/30' : ''
              }`}
            >
              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300">
                {entry.category}
              </span>
              <span className="flex-1 truncate text-gray-700 dark:text-gray-300">
                {entry.content.slice(0, 60)}
              </span>
              <span className="text-xs text-gray-400 tabular-nums">
                {entry.confidence.toFixed(2)}
              </span>
            </button>
          ))}
        </div>
      )}
      {showSessionDropdown && (
        <SessionMentionDropdown
          sessions={filteredSessions}
          selectedIndex={sessionSelectedIndex}
          onSelect={(s) => {
            selectSession(
              {
                id: s.id,
                projectPath: s.projectPath,
                title: s.lastUserMessage || s.summary || s.id,
              },
              starPosition,
              input,
              setInput,
              setCursorPosition,
              textareaRef
            );
            setShowSessionDropdown(false);
          }}
          onHover={setSessionSelectedIndex}
        />
      )}
      <CommandMenu
        commands={filteredCommands}
        selectedIndex={selectedCommandIndex}
        onSelect={(command: Command, index: number, isHover: boolean) => {
          if (isHover) {
            // Hover: only update highlight, don't select the command
            setSelectedCommandIndex(index);
          } else {
            // Click: actually select and insert the command
            selectCommand(command);
          }
        }}
        onClose={resetCommandMenu}
        position={{
          top: textareaRef.current
            ? Math.max(16, textareaRef.current.getBoundingClientRect().top - 316)
            : 0,
          left: textareaRef.current ? textareaRef.current.getBoundingClientRect().left : 16,
        }}
        isOpen={showCommandMenu}
        frequentCommands={
          commandQuery
            ? []
            : frequentCommands
                .map((name) => slashCommands.find((c) => c.name === name))
                .filter((c): c is Command => c != null)
        }
      />
      <div
        {...getRootProps()}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          handleFileDrop(e);
        }}
        className={`relative bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-600 focus-within:ring-2 focus-within:ring-blue-500 dark:focus-within:ring-blue-500 focus-within:border-blue-500 transition-all duration-200 overflow-hidden ${isTextareaExpanded ? 'chat-input-expanded' : ''}`}
        style={{ boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)' }}
      >
        <input {...getInputProps()} />
        <TextareaWithHighlight
          ref={textareaRef}
          input={input}
          promptSuggestion={!input && promptSuggestion ? promptSuggestion : undefined}
          onInputChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onPaste={handlePasteWithVideo}
          onFocus={() => setIsInputFocused(true)}
          onBlur={() => setIsInputFocused(false)}
          onClick={(e: React.MouseEvent<HTMLTextAreaElement>) =>
            setCursorPosition((e.target as HTMLTextAreaElement).selectionStart)
          }
          isLoading={isLoading}
          disabled={disabled}
          provider={provider}
          isTextareaExpanded={isTextareaExpanded}
          setIsTextareaExpanded={setIsTextareaExpanded}
          fileMentionRegex={fileMentionRegex}
          fileMentionSet={fileMentionSet}
          knowledgeMentionRegex={knowledgeMentionRegex}
          knowledgeMentionSet={knowledgeMentionSet}
          sessionMentionRegex={sessionMentionRegex}
          sessionMentionSet={sessionMentionSet}
        >
          <InputControls
            onAttachFiles={open}
            onClear={handleClearInput}
            onTranscript={handleTranscript}
            onStreamingUpdate={(text: string) => {
              setInput(text);
              setTimeout(() => {
                if (textareaRef.current) {
                  textareaRef.current.style.height = 'auto';
                  textareaRef.current.style.height = textareaRef.current.scrollHeight + 'px';
                  const lineHeight = parseInt(
                    window.getComputedStyle(textareaRef.current).lineHeight
                  );
                  setIsTextareaExpanded(textareaRef.current.scrollHeight > lineHeight * 2);
                }
              }, 0);
            }}
            onSubmit={handleSubmit}
            isLoading={isLoading}
            hasInput={input.trim() || attachedImages.length > 0 || !!attachedVideo}
            sendByCtrlEnter={sendByCtrlEnter}
          />
        </TextareaWithHighlight>
      </div>
    </form>
  );
}

export default React.memo(ChatInput);
