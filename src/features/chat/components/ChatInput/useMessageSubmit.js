import { useCallback } from 'react';
import { authenticatedFetch } from '../../../../utils/api';

/**
 * Hook for handling message submission logic
 */
export function useMessageSubmit({
  selectedProject,
  selectedSession,
  currentSessionId,
  provider,
  thinkingModes,
  thinkingMode,
  setChatMessages,
  scrollToBottom,
  onSessionActive,
  sendMessage,
  cursorModel,
  codexModel,
  claudeModel,
  permissionMode,
  setInput,
  setIsLoading,
  setIsTextareaExpanded,
  setThinkingMode,
  pendingViewSessionRef,
  safeLocalStorage,
  clearImages,
  setFileMentions,
  textareaRef,
}) {
  const handleSubmit = useCallback(async (e, input, attachedImages) => {
    e.preventDefault();
    if (!input.trim() || !selectedProject) return false;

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
        return false;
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

    if (textareaRef?.current) {
      textareaRef.current.style.height = 'auto';
    }

    setFileMentions([]);
    return true;
  }, [selectedProject, selectedSession, currentSessionId, provider,
      thinkingModes, thinkingMode, setChatMessages, scrollToBottom,
      onSessionActive, sendMessage, cursorModel, codexModel, claudeModel,
      permissionMode, setInput, setIsLoading, setIsTextareaExpanded, setThinkingMode,
      pendingViewSessionRef, safeLocalStorage, clearImages, setFileMentions, textareaRef]);

  return { handleSubmit };
}
