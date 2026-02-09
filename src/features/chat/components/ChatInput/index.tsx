import React, { useCallback, useRef, useState, useEffect } from 'react';
import { authenticatedFetch } from '../../../../utils/api';
import { useImageAttachments } from '../../../../hooks/useImageOperations';
import { useChatInputCommands } from '../../hooks/useChatInputCommands';
import { useFileMentions } from '../../../../hooks/useFileMentions';
import { useMessageSubmit } from './useMessageSubmit';
import { useKeyboardHandlers } from './useKeyboardHandlers';
import { useSelectionHandlers } from './useSelectionHandlers';
import CommandMenu from '../../../../components/CommandMenu';
import FileDropdown from '../FileDropdown';
import AttachedImagesBar from '../AttachedImagesBar';
import InputControls from '../InputControls';
import TextareaWithHighlight from './TextareaWithHighlight';
import type { Message, Model, Permission, Project, Session } from '../../../../types/domain';

interface indexProps {
  claudeModel?: any;
  codexModel?: any;
  currentSessionId?: string;
  cursorModel?: any;
  input?: any;
  isLoading?: boolean;
  isTextareaExpanded?: boolean;
  onInputFocusChange?: () => void;
  onSessionActive?: () => void;
  pendingViewSessionRef?: React.RefObject<any>;
  permissionMode?: any;
  provider?: Provider;
  safeLocalStorage?: any;
  scrollToBottom?: any;
  selectedProject?: any;
  selectedSession?: any;
  sendByCtrlEnter?: any;
  sendMessage?: any;
  setChatMessages?: any[];
  setInput?: any;
  setIsLoading?: any;
  setIsTextareaExpanded?: any;
  setPermissionMode?: any;
  setThinkingMode?: any;
  thinkingMode?: any;
  thinkingModes?: any[];
}

function ChatInput({
  selectedProject, selectedSession, currentSessionId, input, setInput,
  isLoading, setIsLoading, provider, sendMessage, onSessionActive,
  setChatMessages, scrollToBottom, cursorModel, codexModel, claudeModel,
  permissionMode, setPermissionMode, sendByCtrlEnter, thinkingMode,
  setThinkingMode, thinkingModes, pendingViewSessionRef, onInputFocusChange,
  safeLocalStorage, isTextareaExpanded, setIsTextareaExpanded
}) {
  const textareaRef = useRef<HTMLDivElement>(null);
  const [isInputFocused, setIsInputFocused] = useState<boolean>(false);
  const [cursorPosition, setCursorPosition] = useState<number>(0);
  const [debouncedInput, setDebouncedInput] = useState<string>('');

  const {
    attachedImages, uploadingImages, imageErrors, handleRemoveImage,
    handlePaste, clearImages, getRootProps, getInputProps, open
  } = useImageAttachments();

  const {
    showCommandMenu, slashPosition, commandQuery, selectedCommandIndex,
    filteredCommands, frequentCommands, detectCommand,
    updateCommandStats, resetCommandMenu, handleCommandKeyDown
  } = useChatInputCommands({ selectedProject, safeLocalStorage });

  const {
    showFileDropdown, filteredFiles, selectedFileIndex, atSymbolPosition,
    fileMentionRegex, fileMentionSet, setShowFileDropdown, setFileList,
    setFileMentions, setSelectedFileIndex, setAtSymbolPosition
  } = useFileMentions(input, cursorPosition);

  const { handleSubmit: submitMessage } = useMessageSubmit({
    selectedProject, selectedSession, currentSessionId, provider,
    thinkingModes, thinkingMode, setChatMessages, scrollToBottom,
    onSessionActive, sendMessage, cursorModel, codexModel, claudeModel,
    permissionMode, setInput, setIsLoading, setIsTextareaExpanded, setThinkingMode,
    pendingViewSessionRef, safeLocalStorage, clearImages, setFileMentions, textareaRef,
  });

  const { selectFile, selectCommand } = useSelectionHandlers({
    input, atSymbolPosition, slashPosition, cursorPosition,
    setInput, setCursorPosition, setFileMentions, setShowFileDropdown,
    setAtSymbolPosition, resetCommandMenu, updateCommandStats, textareaRef,
  });

  const handleSubmit = useCallback(async (e) => {
    e.preventDefault();
    if (isLoading) return;
    await submitMessage(e, input, attachedImages);
  }, [isLoading, submitMessage, input, attachedImages]);

  const { handleKeyDown } = useKeyboardHandlers({
    showCommandMenu, filteredCommands, selectedCommandIndex, handleCommandKeyDown, selectCommand,
    showFileDropdown, filteredFiles, selectedFileIndex, setSelectedFileIndex, selectFile, setShowFileDropdown,
    provider, permissionMode, setPermissionMode, selectedSession, sendByCtrlEnter, handleSubmit,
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
  }, [selectedProject?.name, debouncedInput, setFileList]);

  const handleTranscript = useCallback((text) => {
    if (text.trim()) {
      setInput(prevInput => {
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
  }, [setInput, setIsTextareaExpanded]);

  const handleInputChange = useCallback((e) => {
    const newValue = e.target.value;
    const cursorPos = e.target.selectionStart;
    setInput(newValue);
    setCursorPosition(cursorPos);
    if (!newValue.trim()) {
      e.target.style.height = 'auto';
      setIsTextareaExpanded(false);
    }
    detectCommand(newValue, cursorPos);
  }, [setInput, setIsTextareaExpanded, detectCommand]);

  return (
    <form onSubmit={handleSubmit} className="relative max-w-4xl mx-auto">
      <AttachedImagesBar
        attachedImages={attachedImages} uploadingImages={uploadingImages}
        imageErrors={imageErrors} onRemoveImage={handleRemoveImage}
      />
      <FileDropdown
        files={filteredFiles} selectedIndex={selectedFileIndex}
        onSelectFile={selectFile} isVisible={showFileDropdown}
      />
      <CommandMenu
        commands={filteredCommands} selectedIndex={selectedCommandIndex}
        onSelect={selectCommand} onClose={resetCommandMenu}
        position={{
          top: textareaRef.current ? Math.max(16, textareaRef.current.getBoundingClientRect().top - 316) : 0,
          left: textareaRef.current ? textareaRef.current.getBoundingClientRect().left : 16,
          bottom: textareaRef.current ? window.innerHeight - textareaRef.current.getBoundingClientRect().top + 8 : 90
        }}
        isOpen={showCommandMenu}
        frequentCommands={commandQuery ? [] : frequentCommands}
      />
      <div {...getRootProps()} className={`relative bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-600 focus-within:ring-2 focus-within:ring-blue-500 dark:focus-within:ring-blue-500 focus-within:border-blue-500 transition-all duration-200 overflow-hidden ${isTextareaExpanded ? 'chat-input-expanded' : ''}`} style={{ boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)' }}>
        <input {...getInputProps()} />
        <TextareaWithHighlight
          ref={textareaRef} input={input} onInputChange={handleInputChange}
          onKeyDown={handleKeyDown} onPaste={handlePaste}
          onFocus={() => setIsInputFocused(true)} onBlur={() => setIsInputFocused(false)}
          onClick={(e) => setCursorPosition(e.target.selectionStart)}
          isLoading={isLoading} provider={provider}
          isTextareaExpanded={isTextareaExpanded} setIsTextareaExpanded={setIsTextareaExpanded}
          fileMentionRegex={fileMentionRegex} fileMentionSet={fileMentionSet}
        >
          <InputControls
            onImageUpload={open} onTranscript={handleTranscript}
            onSubmit={handleSubmit} isLoading={isLoading}
            hasInput={input.trim()} sendByCtrlEnter={sendByCtrlEnter}
          />
        </TextareaWithHighlight>
      </div>
    </form>
  );
}

export default React.memo(ChatInput);
