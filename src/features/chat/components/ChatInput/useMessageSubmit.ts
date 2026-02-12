import { useCallback } from 'react';

import { authenticatedFetch } from '../../../../utils/api';

import type { AttachedImageItem } from '../../../../hooks/useImageOperations';

interface Project {
  name: string;
  fullPath?: string;
  path: string;
}

interface Session {
  id: string;
}

interface ThinkingMode {
  id: string;
  prefix?: string;
}

interface ChatMessage {
  type: 'user' | 'error';
  content: string;
  images?: Array<{ url: string; filename: string }>;
  timestamp: Date;
}

interface ToolsSettings {
  allowedTools: string[];
  disallowedTools: string[];
  skipPermissions: boolean;
}

interface PendingViewSession {
  sessionId: string | null;
  startedAt: number;
}

interface SafeLocalStorage {
  getItem: (key: string) => string | null;
}

interface SendMessageOptions {
  type: 'cursor-command' | 'codex-command' | 'claude-command';
  command: string;
  sessionId?: string;
  options?: any;
}

interface UseMessageSubmitParams {
  selectedProject: Project | null;
  selectedSession: Session | null;
  currentSessionId: string | null;
  provider: string;
  thinkingModes: ThinkingMode[];
  thinkingMode: string;
  setChatMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  scrollToBottom: () => void;
  onSessionActive?: (sessionId: string) => void;
  sendMessage: (options: SendMessageOptions) => void;
  cursorModel: string;
  codexModel: string;
  claudeModel: string;
  permissionMode: string;
  setInput: React.Dispatch<React.SetStateAction<string>>;
  setIsLoading: React.Dispatch<React.SetStateAction<boolean>>;
  setIsTextareaExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  setThinkingMode: React.Dispatch<React.SetStateAction<string>>;
  pendingViewSessionRef: React.MutableRefObject<PendingViewSession | null>;
  safeLocalStorage: SafeLocalStorage;
  clearImages: () => void;
  setFileMentions: React.Dispatch<React.SetStateAction<string[]>>;
  textareaRef: React.RefObject<HTMLTextAreaElement>;
}

// Use the canonical type from useImageOperations
interface UseMessageSubmitReturn {
  handleSubmit: (
    e: React.FormEvent | React.KeyboardEvent,
    input: string,
    attachedImages: AttachedImageItem[]
  ) => Promise<boolean>;
}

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
}: UseMessageSubmitParams): UseMessageSubmitReturn {
  const handleSubmit = useCallback(
    async (
      e: React.FormEvent | React.KeyboardEvent,
      input: string,
      attachedImages: AttachedImageItem[]
    ): Promise<boolean> => {
      e.preventDefault();
      if (!input.trim() || !selectedProject) return false;

      // Apply thinking mode prefix if selected
      let messageContent = input;
      const selectedThinkingMode = thinkingModes.find((mode) => mode.id === thinkingMode);
      if (selectedThinkingMode && selectedThinkingMode.prefix) {
        messageContent = `${selectedThinkingMode.prefix}: ${input}`;
      }

      // Upload images first if any
      let uploadedImages: Array<{ url: string; filename: string }> = [];
      if (attachedImages.length > 0) {
        const formData = new FormData();
        attachedImages.forEach((item) => {
          // Extract the actual File object from AttachedImageItem
          formData.append('images', item.file);
        });

        try {
          const response = await authenticatedFetch(
            `/api/projects/${selectedProject.name}/upload-images`,
            {
              method: 'POST',
              headers: {},
              body: formData,
            }
          );

          if (!response.ok) {
            throw new Error('Failed to upload images');
          }

          const result = await response.json();
          uploadedImages = result.images;
        } catch (error) {
          console.error('Image upload failed:', error);
          setChatMessages((prev) => [
            ...prev,
            {
              type: 'error',
              content: `Failed to upload images: ${error instanceof Error ? error.message : 'Unknown error'}`,
              timestamp: new Date(),
            },
          ]);
          return false;
        }
      }

      const userMessage: ChatMessage = {
        type: 'user',
        content: input,
        images: uploadedImages,
        timestamp: new Date(),
      };

      setChatMessages((prev) => [...prev, userMessage]);
      setIsLoading(true);
      setTimeout(() => scrollToBottom(), 100);

      const effectiveSessionId =
        currentSessionId ||
        selectedSession?.id ||
        sessionStorage.getItem('cursorSessionId') ||
        undefined;

      const sessionToActivate = effectiveSessionId || `new-session-${Date.now()}`;
      if (!effectiveSessionId && !selectedSession?.id) {
        pendingViewSessionRef.current = { sessionId: null, startedAt: Date.now() };
      }
      if (onSessionActive) {
        onSessionActive(sessionToActivate);
      }

      const getToolsSettings = (): ToolsSettings => {
        try {
          const settingsKey =
            provider === 'cursor'
              ? 'cursor-tools-settings'
              : provider === 'codex'
                ? 'codex-settings'
                : 'claude-settings';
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
          skipPermissions: false,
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
            toolsSettings: toolsSettings,
          },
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
            permissionMode: permissionMode === 'plan' ? 'default' : permissionMode,
          },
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
            images: uploadedImages,
          },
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
    },
    [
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
    ]
  );

  return { handleSubmit };
}
