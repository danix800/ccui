import React, { useCallback, useRef, useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { authenticatedFetch } from '../../utils/api';
import { useImageAttachments } from '../../hooks/useImageAttachments';
import { useChatInputCommands } from '../../hooks/useChatInputCommands';
import CommandMenu from '../CommandMenu';
import FileDropdown from './FileDropdown.jsx';
import AttachedImagesBar from './AttachedImagesBar.jsx';
import InputControls from './InputControls.jsx';

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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
  chatMessages,
  setChatMessages,
  scrollToBottom,
  cursorModel,
  codexModel,
  claudeModel,
  tokenBudget,
  permissionMode,
  setPermissionMode,
  sendByCtrlEnter,
  thinkingMode,
  setThinkingMode,
  thinkingModes,
  pendingViewSessionRef,
  onInputFocusChange,
  safeLocalStorage,
  isTextareaExpanded,
  setIsTextareaExpanded
}) {
  const { t } = useTranslation('chat');
  const textareaRef = useRef(null);
  const inputHighlightRef = useRef(null);

  const [isInputFocused, setIsInputFocused] = useState(false);
  const [showFileDropdown, setShowFileDropdown] = useState(false);
  const [fileList, setFileList] = useState([]);
  const [fileMentions, setFileMentions] = useState([]);
  const [filteredFiles, setFilteredFiles] = useState([]);
  const [selectedFileIndex, setSelectedFileIndex] = useState(-1);
  const [cursorPosition, setCursorPosition] = useState(0);
  const [atSymbolPosition, setAtSymbolPosition] = useState(-1);
  const [debouncedInput, setDebouncedInput] = useState('');

  // Use extracted hooks
  const {
    attachedImages,
    uploadingImages,
    imageErrors,
    handleRemoveImage,
    handlePaste,
    clearImages,
    getRootProps,
    getInputProps,
    isDragActive,
    open
  } = useImageAttachments();

  const {
    showCommandMenu,
    slashPosition,
    commandQuery,
    selectedCommandIndex,
    filteredCommands,
    frequentCommands,
    setSelectedCommandIndex,
    detectCommand,
    updateCommandStats,
    resetCommandMenu,
    handleCommandKeyDown,
    commandQueryTimerRef
  } = useChatInputCommands({ selectedProject, safeLocalStorage });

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
  }, [input, selectedProject, safeLocalStorage]);

  // Debounced input handling
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedInput(input);
    }, 150);
    return () => clearTimeout(timer);
  }, [input]);

  // Load project files for @ mentions
  useEffect(() => {
    const loadProjectFiles = async () => {
      if (!selectedProject || !debouncedInput.includes('@')) return;

      try {
        const response = await authenticatedFetch(`/api/projects/${selectedProject.name}/files`);
        if (response.ok) {
          const files = await response.json();
          setFileList(files || []);
        }
      } catch (error) {
        console.error('Failed to load project files:', error);
      }
    };

    loadProjectFiles();
  }, [selectedProject?.name, debouncedInput]);

  // Filter files based on @ query
  useEffect(() => {
    if (!showFileDropdown || atSymbolPosition === -1) {
      setFilteredFiles([]);
      return;
    }

    const query = input.slice(atSymbolPosition + 1, cursorPosition).toLowerCase();
    const filtered = fileList.filter(file =>
      file.name.toLowerCase().includes(query) ||
      file.path.toLowerCase().includes(query)
    );

    setFilteredFiles(filtered);
  }, [input, atSymbolPosition, cursorPosition, fileList, showFileDropdown]);

  // Reset textarea height when input is cleared programmatically
  useEffect(() => {
    if (textareaRef.current && !input.trim()) {
      textareaRef.current.style.height = 'auto';
      setIsTextareaExpanded(false);
    }
  }, [input, setIsTextareaExpanded]);

  // Initial textarea setup
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = textareaRef.current.scrollHeight + 'px';

      const lineHeight = parseInt(window.getComputedStyle(textareaRef.current).lineHeight);
      const isExpanded = textareaRef.current.scrollHeight > lineHeight * 2;
      setIsTextareaExpanded(isExpanded);
    }
  }, []);

  const handleTranscript = useCallback((text) => {
    if (text.trim()) {
      setInput(prevInput => {
        const newInput = prevInput.trim() ? `${prevInput} ${text}` : text;

        setTimeout(() => {
          if (textareaRef.current) {
            textareaRef.current.style.height = 'auto';
            textareaRef.current.style.height = textareaRef.current.scrollHeight + 'px';

            const lineHeight = parseInt(window.getComputedStyle(textareaRef.current).lineHeight);
            const isExpanded = textareaRef.current.scrollHeight > lineHeight * 2;
            setIsTextareaExpanded(isExpanded);
          }
        }, 0);

        return newInput;
      });
    }
  }, [setInput, setIsTextareaExpanded]);

  const handleSubmit = useCallback(async (e) => {
    e.preventDefault();
    if (!input.trim() || isLoading || !selectedProject) return;

    // Apply thinking mode prefix if selected
    let messageContent = input;
    const selectedThinkingMode = thinkingModes.find(mode => mode.id === thinkingMode);
    if (selectedThinkingMode && selectedThinkingMode.prefix) {
      messageContent = `${selectedThinkingMode.prefix}: ${input}`;
    }

    // Upload images first if any
    let uploadedImages = [];
    if (attachedImages.length > 0) {
      const formData = new FormData();
      attachedImages.forEach(item => {
        formData.append('images', item.file);
      });

      try {
        const response = await authenticatedFetch(`/api/projects/${selectedProject.name}/upload-images`, {
          method: 'POST',
          headers: {},
          body: formData
        });

        if (!response.ok) {
          throw new Error('Failed to upload images');
        }

        const result = await response.json();
        uploadedImages = result.images;
      } catch (error) {
        console.error('Image upload failed:', error);
        setChatMessages(prev => [...prev, {
          type: 'error',
          content: `Failed to upload images: ${error.message}`,
          timestamp: new Date()
        }]);
        return;
      }
    }

    const userMessage = {
      type: 'user',
      content: input,
      images: uploadedImages,
      timestamp: new Date()
    };

    setChatMessages(prev => [...prev, userMessage]);
    setIsLoading(true);
    setTimeout(() => scrollToBottom(), 100);

    const effectiveSessionId = currentSessionId || selectedSession?.id || sessionStorage.getItem('cursorSessionId');

    const sessionToActivate = effectiveSessionId || `new-session-${Date.now()}`;
    if (!effectiveSessionId && !selectedSession?.id) {
      pendingViewSessionRef.current = { sessionId: null, startedAt: Date.now() };
    }
    if (onSessionActive) {
      onSessionActive(sessionToActivate);
    }

    const getToolsSettings = () => {
      try {
        const settingsKey = provider === 'cursor' ? 'cursor-tools-settings' : provider === 'codex' ? 'codex-settings' : 'claude-settings';
        const savedSettings = safeLocalStorage.getItem(settingsKey);
        if (savedSettings) {
          return JSON.parse(savedSettings);
        }
      } catch (error) {
        console.error('Error loading tools settings:', error);
      }
      return {
        allowedTools: [],
        disallowedTools: [],
        skipPermissions: false
      };
    };

    const toolsSettings = getToolsSettings();

    if (provider === 'cursor') {
      sendMessage({
        type: 'cursor-command',
        command: messageContent,
        sessionId: effectiveSessionId,
        options: {
          cwd: selectedProject.fullPath || selectedProject.path,
          projectPath: selectedProject.fullPath || selectedProject.path,
          sessionId: effectiveSessionId,
          resume: !!effectiveSessionId,
          model: cursorModel,
          skipPermissions: toolsSettings?.skipPermissions || false,
          toolsSettings: toolsSettings
        }
      });
    } else if (provider === 'codex') {
      sendMessage({
        type: 'codex-command',
        command: messageContent,
        sessionId: effectiveSessionId,
        options: {
          cwd: selectedProject.fullPath || selectedProject.path,
          projectPath: selectedProject.fullPath || selectedProject.path,
          sessionId: effectiveSessionId,
          resume: !!effectiveSessionId,
          model: codexModel,
          permissionMode: permissionMode === 'plan' ? 'default' : permissionMode
        }
      });
    } else {
      sendMessage({
        type: 'claude-command',
        command: messageContent,
        options: {
          projectPath: selectedProject.path,
          cwd: selectedProject.fullPath,
          sessionId: effectiveSessionId,
          resume: !!effectiveSessionId,
          toolsSettings: toolsSettings,
          permissionMode: permissionMode,
          model: claudeModel,
          images: uploadedImages
        }
      });
    }

    setInput('');
    clearImages();
    setIsTextareaExpanded(false);
    setThinkingMode('none');

    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    setFileMentions([]);
  }, [input, isLoading, selectedProject, selectedSession, currentSessionId, provider,
      attachedImages, thinkingModes, thinkingMode, setChatMessages, scrollToBottom,
      onSessionActive, sendMessage, cursorModel, codexModel, claudeModel,
      permissionMode, setInput, setIsTextareaExpanded, setThinkingMode,
      pendingViewSessionRef, safeLocalStorage, clearImages]);

  const selectFile = useCallback((file) => {
    const textBeforeAt = input.slice(0, atSymbolPosition);
    const textAfterAtQuery = input.slice(atSymbolPosition);
    const spaceIndex = textAfterAtQuery.indexOf(' ');
    const textAfterQuery = spaceIndex !== -1 ? textAfterAtQuery.slice(spaceIndex) : '';

    const newInput = textBeforeAt + file.path + ' ' + textAfterQuery;
    const newCursorPos = textBeforeAt.length + file.path.length + 1;

    if (textareaRef.current && !textareaRef.current.matches(':focus')) {
      textareaRef.current.focus();
    }

    setInput(newInput);
    setCursorPosition(newCursorPos);
    setFileMentions(prev => (prev.includes(file.path) ? prev : [...prev, file.path]));

    setShowFileDropdown(false);
    setAtSymbolPosition(-1);

    if (textareaRef.current) {
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.setSelectionRange(newCursorPos, newCursorPos);
          if (!textareaRef.current.matches(':focus')) {
            textareaRef.current.focus();
          }
        }
      });
    }
  }, [input, atSymbolPosition, setInput]);

  const selectCommand = useCallback((command) => {
    const beforeSlash = input.slice(0, slashPosition);
    const afterCommand = input.slice(cursorPosition);
    const newInput = beforeSlash + '/' + command.name + ' ' + afterCommand;
    const newCursorPos = slashPosition + command.name.length + 2;

    setInput(newInput);
    setCursorPosition(newCursorPos);
    resetCommandMenu();

    if (textareaRef.current) {
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.setSelectionRange(newCursorPos, newCursorPos);
          textareaRef.current.focus();
        }
      });
    }

    updateCommandStats(command.name);
  }, [input, slashPosition, cursorPosition, setInput, resetCommandMenu, updateCommandStats]);

  const handleKeyDown = (e) => {
    // Handle command menu navigation
    if (showCommandMenu && filteredCommands.length > 0) {
      if (handleCommandKeyDown(e)) return;
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        if (selectedCommandIndex >= 0) {
          selectCommand(filteredCommands[selectedCommandIndex]);
        } else if (filteredCommands.length > 0) {
          selectCommand(filteredCommands[0]);
        }
        return;
      }
    }

    // Handle file dropdown navigation
    if (showFileDropdown && filteredFiles.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedFileIndex(prev =>
          prev < filteredFiles.length - 1 ? prev + 1 : 0
        );
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedFileIndex(prev =>
          prev > 0 ? prev - 1 : filteredFiles.length - 1
        );
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        if (selectedFileIndex >= 0) {
          selectFile(filteredFiles[selectedFileIndex]);
        } else if (filteredFiles.length > 0) {
          selectFile(filteredFiles[0]);
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowFileDropdown(false);
        return;
      }
    }

    // Handle Tab key for mode switching
    if (e.key === 'Tab' && !showFileDropdown && !showCommandMenu) {
      e.preventDefault();
      const modes = provider === 'codex'
        ? ['default', 'acceptEdits', 'bypassPermissions']
        : ['default', 'acceptEdits', 'bypassPermissions', 'plan'];
      const currentIndex = modes.indexOf(permissionMode);
      const nextIndex = (currentIndex + 1) % modes.length;
      const newMode = modes[nextIndex];
      setPermissionMode(newMode);

      if (selectedSession?.id) {
        localStorage.setItem(`permissionMode-${selectedSession.id}`, newMode);
      }
      return;
    }

    // Handle Enter key
    if (e.key === 'Enter') {
      if (e.nativeEvent.isComposing) return;

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
        e.preventDefault();
        handleSubmit(e);
      } else if (!e.shiftKey && !e.ctrlKey && !e.metaKey) {
        if (!sendByCtrlEnter) {
          e.preventDefault();
          handleSubmit(e);
        }
      }
    }
  };

  const handleInputChange = (e) => {
    const newValue = e.target.value;
    const cursorPos = e.target.selectionStart;

    setInput(newValue);
    setCursorPosition(cursorPos);

    if (!newValue.trim()) {
      e.target.style.height = 'auto';
      setIsTextareaExpanded(false);
    }

    // Detect slash commands
    detectCommand(newValue, cursorPos);

    // Handle @ mentions
    const textBeforeCursor = newValue.slice(0, cursorPos);
    const lastAtIndex = textBeforeCursor.lastIndexOf('@');
    if (lastAtIndex !== -1 && lastAtIndex === textBeforeCursor.length - 1) {
      setAtSymbolPosition(lastAtIndex);
      setShowFileDropdown(true);
      setSelectedFileIndex(0);
    } else if (lastAtIndex !== -1) {
      const textAfterAt = textBeforeCursor.slice(lastAtIndex + 1);
      if (!textAfterAt.includes(' ')) {
        setAtSymbolPosition(lastAtIndex);
        setShowFileDropdown(true);
      } else {
        setShowFileDropdown(false);
        setAtSymbolPosition(-1);
      }
    } else {
      setShowFileDropdown(false);
      setAtSymbolPosition(-1);
    }
  };

  const syncInputOverlayScroll = useCallback((target) => {
    if (!inputHighlightRef.current || !target) return;
    inputHighlightRef.current.scrollTop = target.scrollTop;
    inputHighlightRef.current.scrollLeft = target.scrollLeft;
  }, []);

  // Render input with highlighted mentions
  const sortedFileMentions = useMemo(() => {
    return [...fileMentions].sort((a, b) => b.length - a.length);
  }, [fileMentions]);

  const fileMentionRegex = useMemo(() => {
    if (sortedFileMentions.length === 0) return null;
    const pattern = sortedFileMentions.map(escapeRegExp).join('|');
    return new RegExp(`(${pattern})`, 'g');
  }, [sortedFileMentions]);

  const fileMentionSet = useMemo(() => new Set(sortedFileMentions), [sortedFileMentions]);

  const renderInputWithMentions = useCallback((text) => {
    if (!text) return '';
    if (!fileMentionRegex) return text;
    const parts = text.split(fileMentionRegex);
    return parts.map((part, index) => (
      fileMentionSet.has(part) ? (
        <span
          key={`mention-${index}`}
          className="bg-blue-200/70 -ml-0.5 dark:bg-blue-300/40 px-0.5 rounded-md box-decoration-clone text-transparent"
        >
          {part}
        </span>
      ) : (
        <span key={`text-${index}`}>{part}</span>
      )
    ));
  }, [fileMentionRegex, fileMentionSet]);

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
        onSelect={(command) => selectCommand(command)}
        onClose={resetCommandMenu}
        position={{
          top: textareaRef.current
            ? Math.max(16, textareaRef.current.getBoundingClientRect().top - 316)
            : 0,
          left: textareaRef.current
            ? textareaRef.current.getBoundingClientRect().left
            : 16,
          bottom: textareaRef.current
            ? window.innerHeight - textareaRef.current.getBoundingClientRect().top + 8
            : 90
        }}
        isOpen={showCommandMenu}
        frequentCommands={commandQuery ? [] : frequentCommands}
      />

      <div {...getRootProps()} className={`relative bg-white dark:bg-gray-800 rounded-2xl shadow-lg border border-gray-200 dark:border-gray-600 focus-within:ring-2 focus-within:ring-blue-500 dark:focus-within:ring-blue-500 focus-within:border-blue-500 transition-all duration-200 overflow-hidden ${isTextareaExpanded ? 'chat-input-expanded' : ''}`}>
        <input {...getInputProps()} />
        <div
          ref={inputHighlightRef}
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none overflow-hidden rounded-2xl"
        >
          <div className="chat-input-placeholder block w-full pl-12 pr-20 sm:pr-40 py-1.5 sm:py-4 text-transparent text-base leading-6 whitespace-pre-wrap break-words">
            {renderInputWithMentions(input)}
          </div>
        </div>
        <div className="relative z-10">
          <textarea
            data-testid="message-input"
            ref={textareaRef}
            value={input}
            onChange={handleInputChange}
            onClick={(e) => setCursorPosition(e.target.selectionStart)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            onScroll={(e) => syncInputOverlayScroll(e.target)}
            onFocus={() => setIsInputFocused(true)}
            onBlur={() => setIsInputFocused(false)}
            onInput={(e) => {
              e.target.style.height = 'auto';
              e.target.style.height = e.target.scrollHeight + 'px';
              setCursorPosition(e.target.selectionStart);
              syncInputOverlayScroll(e.target);

              const lineHeight = parseInt(window.getComputedStyle(e.target).lineHeight);
              const isExpanded = e.target.scrollHeight > lineHeight * 2;
              setIsTextareaExpanded(isExpanded);
            }}
            placeholder={t('input.placeholder', { provider: provider === 'cursor' ? t('messageTypes.cursor') : provider === 'codex' ? t('messageTypes.codex') : t('messageTypes.claude') })}
            disabled={isLoading}
            className="chat-input-placeholder block w-full pl-12 pr-20 sm:pr-40 py-1.5 sm:py-4 bg-transparent rounded-2xl focus:outline-none text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 disabled:opacity-50 resize-none min-h-[50px] sm:min-h-[80px] max-h-[40vh] sm:max-h-[300px] overflow-y-auto text-base leading-6 transition-all duration-200"
            style={{ height: '50px' }}
          />
          <InputControls
            onImageUpload={open}
            onTranscript={handleTranscript}
            onSubmit={handleSubmit}
            isLoading={isLoading}
            hasInput={input.trim()}
            sendByCtrlEnter={sendByCtrlEnter}
          />
        </div>
      </div>
    </form>
  );
}

export default React.memo(ChatInput);
