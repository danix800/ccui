import { useCallback } from 'react';

import { authenticatedFetch } from '@/utils/api';
import { createLogger } from '@/utils/logger';

import type { AttachedImageItem } from '@/hooks/useImageOperations';
import type { AttachedVideoItem } from '@/hooks/useVideoAttachments';
import type { AppChatMessage } from '@/types/ui-message';
import type { ProjectViewModel, SessionListItem, WsCommand } from '@shared/models';

const log = createLogger('useMessageSubmit');

interface ThinkingMode {
  id: string;
  prefix?: string;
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

type SendMessageOptions = Extract<
  WsCommand,
  {
    type:
      | 'cursor-command'
      | 'codex-command'
      | 'claude-command'
      | 'opencode-command'
      | 'dsh-command';
  }
>;

interface UseMessageSubmitParams {
  selectedProject: ProjectViewModel | null;
  selectedSession: SessionListItem | null;
  currentSessionId: string | null;
  provider: 'cursor' | 'codex' | 'claude' | 'opencode' | 'dsh';
  thinkingModes: ThinkingMode[];
  thinkingMode: string;
  setChatMessages: React.Dispatch<React.SetStateAction<AppChatMessage[]>>;
  scrollToBottom: () => void;
  onSessionActive?: (
    sessionId: string,
    context?: { projectName?: string; session?: SessionListItem }
  ) => void;
  onNavigateToSession?: (projectId: string, sessionId: string) => void;
  sendMessage: (options: SendMessageOptions) => void;
  cursorModel: string;
  codexModel: string;
  claudeModel: string;
  opencodeModel: string;
  dshModel: string;
  permissionMode: string;
  setInput: React.Dispatch<React.SetStateAction<string>>;
  setIsLoading: React.Dispatch<React.SetStateAction<boolean>>;
  setIsTextareaExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  setThinkingMode: React.Dispatch<React.SetStateAction<string>>;
  pendingViewSessionRef: React.MutableRefObject<PendingViewSession | null>;
  safeLocalStorage: SafeLocalStorage;
  clearImages: () => void;
  clearVideo: () => void;
  setFileMentions: React.Dispatch<React.SetStateAction<string[]>>;
  textareaRef: React.RefObject<HTMLTextAreaElement>;
  pendingResumeSessionAt?: string | null;
  clearPendingResumeSessionAt?: () => void;
  attachedVideo: AttachedVideoItem | null;
  setVideoUploading: (v: boolean) => void;
  setVideoError: (v: string | null) => void;
  setVideoProcessingStatus: (v: string | null) => void;
  onRefreshKnowledgeRefs?: (sessionId: string) => void;
  linkedSessionIds?: string[];
}

// Use the canonical type from useImageOperations
interface UseMessageSubmitReturn {
  handleSubmit: (
    e: React.FormEvent | React.KeyboardEvent,
    input: string,
    attachedImages: AttachedImageItem[],
    attachedVideo?: AttachedVideoItem | null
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
  onNavigateToSession,
  sendMessage,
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
  textareaRef,
  pendingResumeSessionAt,
  clearPendingResumeSessionAt,
  attachedVideo,
  setVideoUploading,
  setVideoError,
  setVideoProcessingStatus,
  onRefreshKnowledgeRefs,
  linkedSessionIds,
}: UseMessageSubmitParams): UseMessageSubmitReturn {
  const handleSubmit = useCallback(
    async (
      e: React.FormEvent | React.KeyboardEvent,
      input: string,
      attachedImages: AttachedImageItem[],
      videoAttachment?: AttachedVideoItem | null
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
      // Display images are for showing in the chat bubble (excludes video frames)
      let displayImages: Array<{ url: string; filename: string }> = [];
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
          displayImages = result.images;
        } catch (error) {
          log.error('image upload failed', { err: error });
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

      // Upload video and extract frames if attached
      const activeVideo = videoAttachment ?? attachedVideo;
      let videoInfo: AppChatMessage['video'] = undefined;
      let videoPathForCommand: string | undefined;
      if (activeVideo) {
        setVideoUploading(true);
        setVideoProcessingStatus('Extracting frames...');
        const formData = new FormData();
        formData.append('video', activeVideo.file);

        try {
          const response = await authenticatedFetch(
            `/api/projects/${selectedProject.name}/upload-videos`,
            {
              method: 'POST',
              headers: {},
              body: formData,
            }
          );

          if (!response.ok) {
            throw new Error('Failed to process video');
          }

          const result = await response.json();
          // Add extracted frames to LLM images (not displayed in chat)
          let videoFrames: Array<{ data: string; name: string }> = [];
          if (result.frames && Array.isArray(result.frames)) {
            const frameImages = result.frames.map(
              (frame: { data: string; name: string; size: number }) => ({
                data: frame.data,
                name: frame.name,
              })
            );
            videoFrames = frameImages;
            uploadedImages = [...uploadedImages, ...frameImages];
          }

          // Create object URL for video playback in chat bubble
          videoInfo = {
            url: URL.createObjectURL(activeVideo.file),
            name: activeVideo.name,
            duration: result.duration || undefined,
            transcription: result.transcription || null,
            videoPath: result.videoPath || undefined,
            frames: videoFrames.length > 0 ? videoFrames : undefined,
          };
          videoPathForCommand = result.videoPath || undefined;

          // Prepend transcription if available
          if (result.transcription) {
            messageContent = `[Video transcription: "${result.transcription}"]\n\n${messageContent}`;
          }
        } catch (error) {
          log.error('video upload failed', { err: error });
          setVideoError(error instanceof Error ? error.message : 'Failed to process video');
          setChatMessages((prev) => [
            ...prev,
            {
              type: 'error',
              content: `Failed to process video: ${error instanceof Error ? error.message : 'Unknown error'}`,
              timestamp: new Date(),
            },
          ]);
          setVideoUploading(false);
          setVideoProcessingStatus(null);
          return false;
        } finally {
          setVideoUploading(false);
          setVideoProcessingStatus(null);
        }
      }

      const createClientMessageId = () => {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
          return crypto.randomUUID();
        }
        return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      };
      const clientMessageId = createClientMessageId();

      const userMessage: AppChatMessage = {
        type: 'user',
        content: input,
        images: displayImages.length > 0 ? displayImages : undefined,
        video: videoInfo,
        timestamp: new Date(),
        clientMessageId,
      };

      setChatMessages((prev) => [...prev, userMessage]);
      setIsLoading(true);
      setTimeout(() => scrollToBottom(), 100);

      const isAppSessionId = (value?: string | null) =>
        typeof value === 'string' && value.startsWith('app-');
      const createAppSessionId = () => {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
          return `app-${crypto.randomUUID()}`;
        }
        return `app-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      };

      const existingSessionId =
        currentSessionId ||
        selectedSession?.id ||
        sessionStorage.getItem('cursorSessionId') ||
        undefined;

      const providerSessionId =
        selectedSession?.provider_session_id ||
        (existingSessionId && !isAppSessionId(existingSessionId) ? existingSessionId : undefined) ||
        (existingSessionId
          ? sessionStorage.getItem(`providerSessionId:${existingSessionId}`)
          : null) ||
        undefined;

      const appSessionId = existingSessionId || createAppSessionId();
      const isNewAppSession = !existingSessionId;

      if (isNewAppSession && !selectedSession?.id) {
        pendingViewSessionRef.current = { sessionId: appSessionId, startedAt: Date.now() };
        sessionStorage.setItem('pendingAppSessionId', appSessionId);
      }
      if (onSessionActive) {
        onSessionActive(appSessionId, {
          projectName: selectedProject?.name,
          session: {
            id: appSessionId,
            session_id: appSessionId,
            summary: input?.slice(0, 120) || 'New session',
            lastActivity: new Date().toISOString(),
            messageCount: 1,
            provider_session_id: providerSessionId,
            provider,
            projectPath: selectedProject.path,
            projectName: selectedProject.name,
          },
        });
      }

      if (isNewAppSession && onNavigateToSession) {
        onNavigateToSession(selectedProject?.id || '', appSessionId);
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
            const parsed = JSON.parse(savedSettings);
            // Only extract permission-related fields, not UI cruft like projectSortOrder
            return {
              allowedTools: parsed.allowedTools || parsed.allowedCommands || [],
              disallowedTools: parsed.disallowedTools || parsed.disallowedCommands || [],
              skipPermissions: parsed.skipPermissions || false,
            };
          }
        } catch (error) {
          log.error('error loading tools settings', { err: error });
        }
        return {
          allowedTools: [],
          disallowedTools: [],
          skipPermissions: false,
        };
      };

      const toolsSettings = getToolsSettings();

      const userPreferences = {
        theme: safeLocalStorage.getItem('theme') || 'light',
        language: safeLocalStorage.getItem('userLanguage') || 'en',
      };

      if (provider === 'cursor') {
        sendMessage({
          type: 'cursor-command',
          command: messageContent,
          options: {
            cwd: selectedProject.path,
            projectPath: selectedProject.path,
            sessionId: providerSessionId,
            resume: !!providerSessionId,
            model: cursorModel,
            skipPermissions: toolsSettings?.skipPermissions || false,
            toolsSettings: toolsSettings,
            appSessionId: appSessionId,
            clientMessageId: clientMessageId,
            userPreferences,
          },
        });
      } else if (provider === 'codex') {
        sendMessage({
          type: 'codex-command',
          command: messageContent,
          options: {
            cwd: selectedProject.path,
            projectPath: selectedProject.path,
            sessionId: providerSessionId,
            resume: !!providerSessionId,
            model: codexModel,
            permissionMode: permissionMode === 'plan' ? 'default' : permissionMode,
            appSessionId: appSessionId,
            clientMessageId: clientMessageId,
            userPreferences,
          },
        });
      } else if (provider === 'opencode') {
        const selectedModel =
          opencodeModel && opencodeModel.trim() ? opencodeModel : 'openai/gpt-5.3-codex';
        sendMessage({
          type: 'opencode-command',
          command: messageContent,
          options: {
            projectPath: selectedProject.path,
            cwd: selectedProject.path,
            sessionId: providerSessionId,
            model: selectedModel,
            appSessionId: appSessionId,
            clientMessageId: clientMessageId,
            userPreferences,
          },
        });
      } else if (provider === 'dsh') {
        sendMessage({
          type: 'dsh-command',
          command: messageContent,
          options: {
            projectPath: selectedProject.path,
            cwd: selectedProject.path,
            sessionId: providerSessionId,
            model: dshModel && dshModel.trim() ? dshModel : undefined,
            permissionMode: permissionMode === 'plan' ? 'default' : permissionMode,
            appSessionId: appSessionId,
            clientMessageId: clientMessageId,
            userPreferences,
          },
        });
      } else {
        // Append video path to command for session history persistence
        let finalMessageContent = messageContent;
        if (videoPathForCommand) {
          finalMessageContent += `\n\n[Video provided at the following path:]\n${videoPathForCommand}`;
        }
        sendMessage({
          type: 'claude-command',
          command: finalMessageContent,
          options: {
            projectPath: selectedProject.path,
            cwd: selectedProject.path,
            sessionId: providerSessionId,
            resume: !!providerSessionId,
            toolsSettings: toolsSettings,
            permissionMode: permissionMode,
            model: claudeModel,
            images: uploadedImages,
            appSessionId: appSessionId,
            clientMessageId: clientMessageId,
            userPreferences,
            ...(pendingResumeSessionAt ? { resumeSessionAt: pendingResumeSessionAt } : {}),
            ...(linkedSessionIds?.length && !providerSessionId ? { linkedSessionIds } : {}),
          },
        });
        // Clear pendingResumeSessionAt after sending
        if (pendingResumeSessionAt && clearPendingResumeSessionAt) {
          clearPendingResumeSessionAt();
        }
      }

      // Refresh knowledge session refs after backend writes injection refs.
      // Backend writes refs synchronously before SDK stream starts; the first
      // fetch at 800ms usually succeeds.  A second fetch at 3s acts as fallback
      // in case the backend was slow (e.g., LLM-assisted selection enabled).
      if (appSessionId && onRefreshKnowledgeRefs) {
        setTimeout(() => onRefreshKnowledgeRefs(appSessionId), 800);
        setTimeout(() => onRefreshKnowledgeRefs(appSessionId), 3000);
      }

      setInput('');
      clearImages();
      clearVideo();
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
      textareaRef,
      onNavigateToSession,
      pendingResumeSessionAt,
      clearPendingResumeSessionAt,
      attachedVideo,
      setVideoUploading,
      setVideoError,
      setVideoProcessingStatus,
      onRefreshKnowledgeRefs,
      linkedSessionIds,
    ]
  );

  return { handleSubmit };
}
