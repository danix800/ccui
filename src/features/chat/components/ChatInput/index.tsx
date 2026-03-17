import React, { useCallback, useRef, useState, useEffect } from 'react';

import CommandMenu from '@/components/CommandMenu';
import AttachedImagesBar from '@/features/chat/components/AttachedImagesBar';
import TextareaWithHighlight from '@/features/chat/components/ChatInput/TextareaWithHighlight';
import { useKeyboardHandlers } from '@/features/chat/components/ChatInput/useKeyboardHandlers';
import { useMessageSubmit } from '@/features/chat/components/ChatInput/useMessageSubmit';
import { useSelectionHandlers } from '@/features/chat/components/ChatInput/useSelectionHandlers';
import FileDropdown from '@/features/chat/components/FileDropdown';
import InputControls from '@/features/chat/components/InputControls';
import { useChatInputCommands } from '@/features/chat/hooks/useChatInputCommands';
import { useFileMentions } from '@/hooks/useFileMentions';
import { useImageAttachments } from '@/hooks/useImageOperations';
import { authenticatedFetch } from '@/utils/api';

import type { TokenBudget } from '@/features/chat/types';
import type { AppChatMessage } from '@/types/ui-message';
import type { Command } from '@/utils/commandGrouper';
import type { ProjectViewModel, SessionListItem, WsCommand } from '@shared/models';

/** Provider type for chat sessions */
type Provider = 'claude' | 'cursor' | 'codex' | 'opencode';

interface PendingViewSession {
  sessionId: string | null;
  startedAt: number;
}

/** Thinking mode configuration */
interface ThinkingMode {
  id: string;
  prefix?: string;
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
  /** Slash commands loaded by ChatInterface via useCommandHandling */
  slashCommands?: Command[];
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
  slashCommands = [],
}: ChatInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [isInputFocused, setIsInputFocused] = useState<boolean>(false);
  const [cursorPosition, setCursorPosition] = useState<number>(0);
  const [debouncedInput, setDebouncedInput] = useState<string>('');

  const {
    attachedImages,
    uploadingImages,
    imageErrors,
    handleRemoveImage,
    handlePaste,
    clearImages,
    getRootProps,
    getInputProps,
    open,
  } = useImageAttachments();

  const {
    showCommandMenu,
    slashPosition,
    commandQuery,
    selectedCommandIndex,
    filteredCommands,
    frequentCommands,
    detectCommand,
    updateCommandStats,
    resetCommandMenu,
    handleCommandKeyDown,
  } = useChatInputCommands({ commands: slashCommands, safeLocalStorage });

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
    permissionMode,
    setInput,
    setIsLoading,
    setIsTextareaExpanded,
    setThinkingMode,
    pendingViewSessionRef,
    safeLocalStorage,
    clearImages,
    setFileMentions,
    textareaRef: textareaRef,
  });

  const { selectFile, selectCommand } = useSelectionHandlers({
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
      if (isLoading) return;
      await submitMessage(e, input, attachedImages);
    },
    [isLoading, submitMessage, input, attachedImages]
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
    provider,
    permissionMode,
    setPermissionMode,
    selectedSession: selectedSession,
    sendByCtrlEnter,
    handleSubmit,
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
        if (response.ok) setFileList((await response.json()) || []);
      } catch (error) {
        console.error('Failed to load project files:', error);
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
    },
    [setInput, setIsTextareaExpanded, detectCommand]
  );

  return (
    <form onSubmit={handleSubmit} className="relative max-w-4xl mx-auto">
      <AttachedImagesBar
        attachedImages={attachedImages}
        uploadingImages={uploadingImages}
        imageErrors={imageErrors}
        onRemoveImage={handleRemoveImage}
      />
      <FileDropdown
        files={filteredFiles}
        selectedIndex={selectedFileIndex}
        onSelectFile={selectFile}
        isVisible={showFileDropdown}
      />
      <CommandMenu
        commands={filteredCommands}
        selectedIndex={selectedCommandIndex}
        onSelect={selectCommand}
        onClose={resetCommandMenu}
        position={{
          top: textareaRef.current
            ? Math.max(16, textareaRef.current.getBoundingClientRect().top - 316)
            : 0,
          left: textareaRef.current ? textareaRef.current.getBoundingClientRect().left : 16,
        }}
        isOpen={showCommandMenu}
        frequentCommands={commandQuery ? [] : (frequentCommands as Command[])}
      />
      <div
        {...getRootProps()}
        className={`relative bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-600 focus-within:ring-2 focus-within:ring-blue-500 dark:focus-within:ring-blue-500 focus-within:border-blue-500 transition-all duration-200 overflow-hidden ${isTextareaExpanded ? 'chat-input-expanded' : ''}`}
        style={{ boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)' }}
      >
        <input {...getInputProps()} />
        <TextareaWithHighlight
          ref={textareaRef}
          input={input}
          onInputChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onFocus={() => setIsInputFocused(true)}
          onBlur={() => setIsInputFocused(false)}
          onClick={(e: React.MouseEvent<HTMLTextAreaElement>) =>
            setCursorPosition((e.target as HTMLTextAreaElement).selectionStart)
          }
          isLoading={isLoading}
          provider={provider}
          isTextareaExpanded={isTextareaExpanded}
          setIsTextareaExpanded={setIsTextareaExpanded}
          fileMentionRegex={fileMentionRegex}
          fileMentionSet={fileMentionSet}
        >
          <InputControls
            onImageUpload={open}
            onTranscript={handleTranscript}
            onSubmit={handleSubmit}
            isLoading={isLoading}
            hasInput={input.trim()}
            sendByCtrlEnter={sendByCtrlEnter}
          />
        </TextareaWithHighlight>
      </div>
    </form>
  );
}

export default React.memo(ChatInput);
