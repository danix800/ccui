import React, { useCallback, useRef, useState, useEffect, useMemo } from 'react';
import { useDropzone } from 'react-dropzone';
import { MicButton } from '../MicButton.jsx';
import ImageAttachment from './ImageAttachment.jsx';
import CommandMenu from '../CommandMenu';
import { authenticatedFetch } from '../../utils/api';
import { useTranslation } from 'react-i18next';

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
  const commandQueryTimerRef = useRef(null);

  const [isInputFocused, setIsInputFocused] = useState(false);
  const [attachedImages, setAttachedImages] = useState([]);
  const [uploadingImages, setUploadingImages] = useState(new Map());
  const [imageErrors, setImageErrors] = useState(new Map());
  const [showFileDropdown, setShowFileDropdown] = useState(false);
  const [fileList, setFileList] = useState([]);
  const [fileMentions, setFileMentions] = useState([]);
  const [filteredFiles, setFilteredFiles] = useState([]);
  const [selectedFileIndex, setSelectedFileIndex] = useState(-1);
  const [cursorPosition, setCursorPosition] = useState(0);
  const [atSymbolPosition, setAtSymbolPosition] = useState(-1);
  const [debouncedInput, setDebouncedInput] = useState('');
  const [showCommandMenu, setShowCommandMenu] = useState(false);
  const [slashCommands, setSlashCommands] = useState([]);
  const [slashPosition, setSlashPosition] = useState(-1);
  const [commandQuery, setCommandQuery] = useState('');
  const [selectedCommandIndex, setSelectedCommandIndex] = useState(-1);
  const [filteredCommands, setFilteredCommands] = useState([]);
  const [recentCommands, setRecentCommands] = useState([]);
  const [frequentCommands, setFrequentCommands] = useState([]);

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

  // Load slash commands
  useEffect(() => {
    const loadSlashCommands = async () => {
      if (!selectedProject) return;

      try {
        const response = await authenticatedFetch(`/api/projects/${selectedProject.name}/slash-commands`);
        if (response.ok) {
          const contentType = response.headers.get('content-type');
          // Only parse JSON if response is actually JSON
          if (contentType && contentType.includes('application/json')) {
            const commands = await response.json();
            setSlashCommands(commands);
          }
        }
        // Silently ignore 404 - slash commands endpoint may not exist
      } catch (error) {
        // Silently ignore - slash commands are optional
        // console.error('Failed to load slash commands:', error);
      }
    };

    loadSlashCommands();
  }, [selectedProject?.name]);

  // Load frequent commands from localStorage
  useEffect(() => {
    const saved = safeLocalStorage.getItem('commandStats');
    if (saved) {
      try {
        const stats = JSON.parse(saved);
        const sorted = Object.entries(stats)
          .sort(([, a], [, b]) => (b.count + b.recent * 2) - (a.count + a.recent * 2))
          .slice(0, 3)
          .map(([name]) => name);
        setFrequentCommands(sorted);
      } catch (e) {
        console.error('Failed to parse command stats:', e);
      }
    }
  }, [safeLocalStorage]);

  // Filter slash commands based on query
  useEffect(() => {
    if (!showCommandMenu) {
      setFilteredCommands([]);
      return;
    }

    const filtered = slashCommands.filter(cmd =>
      cmd.name.toLowerCase().includes(commandQuery.toLowerCase()) ||
      cmd.description?.toLowerCase().includes(commandQuery.toLowerCase())
    );

    setFilteredCommands(filtered);
  }, [commandQuery, slashCommands, showCommandMenu]);

  // Debounced input handling
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedInput(input);
    }, 150); // 150ms debounce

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

      // Check if initially expanded
      const lineHeight = parseInt(window.getComputedStyle(textareaRef.current).lineHeight);
      const isExpanded = textareaRef.current.scrollHeight > lineHeight * 2;
      setIsTextareaExpanded(isExpanded);
    }
  }, []); // Only run once on mount

  const handleImageFiles = useCallback((files) => {
    const validFiles = files.filter(file => {
      const isValid = file.type.startsWith('image/') && file.size <= 5 * 1024 * 1024;
      if (!isValid) {
        setImageErrors(prev => new Map(prev).set(file.name,
          !file.type.startsWith('image/') ? 'Not an image file' : 'File too large (max 5MB)'
        ));
      }
      return isValid;
    });

    if (validFiles.length > 0) {
      setAttachedImages(prev => [...prev, ...validFiles]);
      // Clear any previous errors for valid files
      setImageErrors(prev => {
        const newErrors = new Map(prev);
        validFiles.forEach(file => newErrors.delete(file.name));
        return newErrors;
      });
    }
  }, []);

  const handleRemoveImage = useCallback((fileName) => {
    setAttachedImages(prev => prev.filter(file => file.name !== fileName));
    setUploadingImages(prev => {
      const newMap = new Map(prev);
      newMap.delete(fileName);
      return newMap;
    });
    setImageErrors(prev => {
      const newMap = new Map(prev);
      newMap.delete(fileName);
      return newMap;
    });
  }, []);

  const handleTranscript = useCallback((text) => {
    if (text.trim()) {
      setInput(prevInput => {
        const newInput = prevInput.trim() ? `${prevInput} ${text}` : text;

        // Update textarea height after setting new content
        setTimeout(() => {
          if (textareaRef.current) {
            textareaRef.current.style.height = 'auto';
            textareaRef.current.style.height = textareaRef.current.scrollHeight + 'px';

            // Check if expanded after transcript
            const lineHeight = parseInt(window.getComputedStyle(textareaRef.current).lineHeight);
            const isExpanded = textareaRef.current.scrollHeight > lineHeight * 2;
            setIsTextareaExpanded(isExpanded);
          }
        }, 0);

        return newInput;
      });
    }
  }, [setInput, setIsTextareaExpanded]);

  // Handle clipboard paste for images
  const handlePaste = useCallback(async (e) => {
    const items = Array.from(e.clipboardData.items);

    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          handleImageFiles([file]);
        }
      }
    }

    // Fallback for some browsers/platforms
    if (items.length === 0 && e.clipboardData.files.length > 0) {
      const files = Array.from(e.clipboardData.files);
      const imageFiles = files.filter(f => f.type.startsWith('image/'));
      if (imageFiles.length > 0) {
        handleImageFiles(imageFiles);
      }
    }
  }, [handleImageFiles]);

  // Setup dropzone
  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    accept: {
      'image/*': ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg']
    },
    maxSize: 5 * 1024 * 1024, // 5MB
    maxFiles: 5,
    onDrop: handleImageFiles,
    noClick: true, // We'll use our own button
    noKeyboard: true
  });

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
      attachedImages.forEach(file => {
        formData.append('images', file);
      });

      try {
        const response = await authenticatedFetch(`/api/projects/${selectedProject.name}/upload-images`, {
          method: 'POST',
          headers: {}, // Let browser set Content-Type for FormData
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

    // Always scroll to bottom when user sends a message
    setTimeout(() => scrollToBottom(), 100);

    // Determine effective session id
    const effectiveSessionId = currentSessionId || selectedSession?.id || sessionStorage.getItem('cursorSessionId');

    // Session Protection: Mark session as active
    const sessionToActivate = effectiveSessionId || `new-session-${Date.now()}`;
    if (!effectiveSessionId && !selectedSession?.id) {
      // Track new session
      pendingViewSessionRef.current = { sessionId: null, startedAt: Date.now() };
    }
    if (onSessionActive) {
      onSessionActive(sessionToActivate);
    }

    // Get tools settings from localStorage based on provider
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

    // Send command based on provider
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
      // Claude command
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
    setAttachedImages([]);
    setUploadingImages(new Map());
    setImageErrors(new Map());
    setIsTextareaExpanded(false);
    setThinkingMode('none'); // Reset thinking mode

    // Reset textarea height
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    // Clear file mentions on successful submit
    setFileMentions([]);
  }, [input, isLoading, selectedProject, selectedSession, currentSessionId, provider,
      attachedImages, thinkingModes, thinkingMode, setChatMessages, scrollToBottom,
      onSessionActive, sendMessage, cursorModel, codexModel, claudeModel,
      permissionMode, setInput, setIsTextareaExpanded, setThinkingMode,
      pendingViewSessionRef, safeLocalStorage]);

  const handleKeyDown = (e) => {
    // Handle command menu navigation
    if (showCommandMenu && filteredCommands.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedCommandIndex(prev =>
          prev < filteredCommands.length - 1 ? prev + 1 : 0
        );
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedCommandIndex(prev =>
          prev > 0 ? prev - 1 : filteredCommands.length - 1
        );
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        if (selectedCommandIndex >= 0) {
          selectCommand(filteredCommands[selectedCommandIndex]);
        } else if (filteredCommands.length > 0) {
          selectCommand(filteredCommands[0]);
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowCommandMenu(false);
        setSlashPosition(-1);
        setCommandQuery('');
        setSelectedCommandIndex(-1);
        if (commandQueryTimerRef.current) {
          clearTimeout(commandQueryTimerRef.current);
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

    // Handle Tab key for mode switching (only when dropdowns are not showing)
    if (e.key === 'Tab' && !showFileDropdown && !showCommandMenu) {
      e.preventDefault();
      // Codex doesn't support plan mode
      const modes = provider === 'codex'
        ? ['default', 'acceptEdits', 'bypassPermissions']
        : ['default', 'acceptEdits', 'bypassPermissions', 'plan'];
      const currentIndex = modes.indexOf(permissionMode);
      const nextIndex = (currentIndex + 1) % modes.length;
      const newMode = modes[nextIndex];
      setPermissionMode(newMode);

      // Save mode for this session
      if (selectedSession?.id) {
        localStorage.setItem(`permissionMode-${selectedSession.id}`, newMode);
      }
      return;
    }

    // Handle Enter key
    if (e.key === 'Enter') {
      if (e.nativeEvent.isComposing) {
        return; // Let IME handle the Enter key
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
        // Ctrl+Enter or Cmd+Enter: Send message
        e.preventDefault();
        handleSubmit(e);
      } else if (!e.shiftKey && !e.ctrlKey && !e.metaKey) {
        // Plain Enter: Send message only if not in IME composition
        if (!sendByCtrlEnter) {
          e.preventDefault();
          handleSubmit(e);
        }
      }
      // Shift+Enter: Allow default behavior (new line)
    }
  };

  const selectFile = (file) => {
    const textBeforeAt = input.slice(0, atSymbolPosition);
    const textAfterAtQuery = input.slice(atSymbolPosition);
    const spaceIndex = textAfterAtQuery.indexOf(' ');
    const textAfterQuery = spaceIndex !== -1 ? textAfterAtQuery.slice(spaceIndex) : '';

    const newInput = textBeforeAt + file.path + ' ' + textAfterQuery;
    const newCursorPos = textBeforeAt.length + file.path.length + 1;

    // Immediately ensure focus is maintained
    if (textareaRef.current && !textareaRef.current.matches(':focus')) {
      textareaRef.current.focus();
    }

    // Update input and cursor position
    setInput(newInput);
    setCursorPosition(newCursorPos);
    setFileMentions(prev => (prev.includes(file.path) ? prev : [...prev, file.path]));

    // Hide dropdown
    setShowFileDropdown(false);
    setAtSymbolPosition(-1);

    // Set cursor position synchronously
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
  };

  const selectCommand = (command) => {
    // Replace the partial command with the full command name
    const beforeSlash = input.slice(0, slashPosition);
    const afterCommand = input.slice(cursorPosition);
    const newInput = beforeSlash + '/' + command.name + ' ' + afterCommand;
    const newCursorPos = slashPosition + command.name.length + 2;

    setInput(newInput);
    setCursorPosition(newCursorPos);
    setShowCommandMenu(false);
    setSlashPosition(-1);
    setCommandQuery('');
    setSelectedCommandIndex(-1);

    // Focus and set cursor
    if (textareaRef.current) {
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.setSelectionRange(newCursorPos, newCursorPos);
          textareaRef.current.focus();
        }
      });
    }

    // Update command stats
    updateCommandStats(command.name);
  };

  const updateCommandStats = (commandName) => {
    const stats = safeLocalStorage.getItem('commandStats');
    let commandStats = {};

    try {
      if (stats) commandStats = JSON.parse(stats);
    } catch (e) {
      console.error('Failed to parse command stats:', e);
    }

    if (!commandStats[commandName]) {
      commandStats[commandName] = { count: 0, recent: 0 };
    }

    commandStats[commandName].count++;
    commandStats[commandName].recent = Date.now();

    safeLocalStorage.setItem('commandStats', JSON.stringify(commandStats));
  };

  const handleInputChange = (e) => {
    const newValue = e.target.value;
    const cursorPos = e.target.selectionStart;

    setInput(newValue);
    setCursorPosition(cursorPos);

    // Handle height reset when input becomes empty
    if (!newValue.trim()) {
      e.target.style.height = 'auto';
      setIsTextareaExpanded(false);
      setShowCommandMenu(false);
      setSlashPosition(-1);
      setCommandQuery('');
      return;
    }

    // Detect slash command at cursor position
    const textBeforeCursor = newValue.slice(0, cursorPos);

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
      const slashPos = match.index + match[1].length;
      const query = match[2];

      setSlashPosition(slashPos);
      setCommandQuery(query);
      setSelectedCommandIndex(-1);

      // Debounce command menu display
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

    // Handle @ mentions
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

  const handleTextareaClick = (e) => {
    setCursorPosition(e.target.selectionStart);
  };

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
      {/* Attached Images */}
      {attachedImages.length > 0 && (
        <div className="mb-3">
          <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-600 p-3">
            <div className="text-sm text-gray-600 dark:text-gray-400 mb-2">
              {t('input.attachedImages', { count: attachedImages.length })}
            </div>
            <div className="flex flex-wrap gap-2">
              {attachedImages.map((file) => (
                <ImageAttachment
                  key={file.name}
                  file={file}
                  onRemove={handleRemoveImage}
                  uploading={uploadingImages.get(file.name)}
                  error={imageErrors.get(file.name)}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* File dropdown */}
      {showFileDropdown && filteredFiles.length > 0 && (
        <div className="absolute bottom-full left-0 right-0 mb-2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-lg shadow-lg max-h-48 overflow-y-auto z-50 backdrop-blur-sm">
          {filteredFiles.map((file, index) => (
            <div
              key={file.path}
              className={`px-4 py-3 cursor-pointer border-b border-gray-100 dark:border-gray-700 last:border-b-0 touch-manipulation ${
                index === selectedFileIndex
                  ? 'bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300'
                  : 'hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300'
              }`}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                selectFile(file);
              }}
            >
              <div className="font-medium text-sm">{file.name}</div>
              <div className="text-xs text-gray-500 dark:text-gray-400 font-mono">
                {file.path}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Command Menu */}
      <CommandMenu
        commands={filteredCommands}
        selectedIndex={selectedCommandIndex}
        onSelect={(command) => selectCommand(command)}
        onClose={() => {
          setShowCommandMenu(false);
          setSlashPosition(-1);
          setCommandQuery('');
          setSelectedCommandIndex(-1);
        }}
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
            onClick={handleTextareaClick}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            onScroll={(e) => syncInputOverlayScroll(e.target)}
            onFocus={() => setIsInputFocused(true)}
            onBlur={() => setIsInputFocused(false)}
            onInput={(e) => {
              // Immediate resize on input for better UX
              e.target.style.height = 'auto';
              e.target.style.height = e.target.scrollHeight + 'px';
              setCursorPosition(e.target.selectionStart);
              syncInputOverlayScroll(e.target);

              // Check if textarea is expanded (more than 2 lines worth of height)
              const lineHeight = parseInt(window.getComputedStyle(e.target).lineHeight);
              const isExpanded = e.target.scrollHeight > lineHeight * 2;
              setIsTextareaExpanded(isExpanded);
            }}
            placeholder={t('input.placeholder', { provider: provider === 'cursor' ? t('messageTypes.cursor') : provider === 'codex' ? t('messageTypes.codex') : t('messageTypes.claude') })}
            disabled={isLoading}
            className="chat-input-placeholder block w-full pl-12 pr-20 sm:pr-40 py-1.5 sm:py-4 bg-transparent rounded-2xl focus:outline-none text-gray-900 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 disabled:opacity-50 resize-none min-h-[50px] sm:min-h-[80px] max-h-[40vh] sm:max-h-[300px] overflow-y-auto text-base leading-6 transition-all duration-200"
            style={{ height: '50px' }}
          />
          {/* Image upload button */}
          <button
            type="button"
            onClick={open}
            className="absolute left-2 top-1/2 transform -translate-y-1/2 p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
            title={t('input.attachImages')}
          >
            <svg className="w-5 h-5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          </button>

          {/* Mic button - HIDDEN */}
          <div className="absolute right-16 sm:right-16 top-1/2 transform -translate-y-1/2" style={{ display: 'none' }}>
            <MicButton
              onTranscript={handleTranscript}
              className="w-10 h-10 sm:w-10 sm:h-10"
            />
          </div>

          {/* Send button */}
          <button
            data-testid="send-button"
            type="submit"
            disabled={!input.trim() || isLoading}
            onMouseDown={(e) => {
              e.preventDefault();
              handleSubmit(e);
            }}
            onTouchStart={(e) => {
              e.preventDefault();
              handleSubmit(e);
            }}
            className="absolute right-2 top-1/2 transform -translate-y-1/2 w-12 h-12 sm:w-12 sm:h-12 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed rounded-full flex items-center justify-center transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 dark:ring-offset-gray-800"
          >
            <svg
              className="w-4 h-4 sm:w-5 sm:h-5 text-white transform rotate-90"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"
              />
            </svg>
          </button>

          {/* Hint text inside input box at bottom - Desktop only */}
          <div className={`absolute bottom-1 left-12 right-14 sm:right-40 text-xs text-gray-400 dark:text-gray-500 pointer-events-none hidden sm:block transition-opacity duration-200 ${
            input.trim() ? 'opacity-0' : 'opacity-100'
          }`}>
            {sendByCtrlEnter
              ? t('input.hintText.ctrlEnter')
              : t('input.hintText.enter')}
          </div>
        </div>
      </div>
    </form>
  );
}

export default React.memo(ChatInput);