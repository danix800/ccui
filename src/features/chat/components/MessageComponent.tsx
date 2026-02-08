import React, { memo } from 'react';
import { useTranslation } from 'react-i18next';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import CopyButton from '../../../components/shared/CopyButton';
import ClaudeLogo from '../../../components/ClaudeLogo';
import CursorLogo from '../../../components/CursorLogo';
import CodexLogo from '../../../components/CodexLogo';
import { markdownComponents } from '../../../utils/markdownComponents.jsx';
import UserMessage from './UserMessage';
import MessageTimestamp from './MessageTimestamp';
import InteractivePrompt from './InteractivePrompt';
import ThinkingMessage from './ThinkingMessage';
import SearchTool from './SearchTool';
import PermissionSuggestion from './PermissionSuggestion';
import { useMessagePermissions } from '../../../hooks/usePermissions';
import { useToolAutoExpansion } from '../../../hooks/useToolAutoExpansion';
import { useMessageContentRenderer } from '../hooks/useMessageContentRenderer.jsx';
import { shouldGroupMessages } from '../../../utils/messageGrouping';
import { authenticatedFetch } from '../../../utils/api';
import type { Message, Permission, Project, User } from '../../../types/domain';
import {
  renderTodoResult,
  renderExitPlanModeResult,
  renderSearchResult,
  renderInteractivePromptResult,
  renderFileEditResult,
  renderFileCreateResult,
  renderWriteToolResult,
  renderReadToolResult,
  renderLongContent
} from './ToolResultRenderers';
import {
  renderEditToolInput,
  renderWriteToolInput,
  renderTodoWriteInput,
  renderBashToolInput,
  renderReadToolInput,
  renderExitPlanModeInput,
  renderGenericToolInput
} from './ToolInputRenderers';
import {
  renderReadTool,
  renderTodoWriteTool,
  renderTodoReadTool
} from './SimpleToolRenderers';

interface MessageComponentProps {
  authenticatedFetch?: any;
  autoExpandTools?: any[];
  createDiff?: any;
  isError?: boolean;
  index?: number;
  message?: Message;
  onFileOpen?: () => void;
  onGrantToolPermission?: () => void;
  onPreviewImage?: () => void;
  onRegisterImage?: () => void;
  onShowSettings?: () => void;
  permissionGrantState?: any;
  permissionSuggestion?: any;
  prevMessage?: Message;
  provider?: any;
  renderMessageContent?: any;
  selectedProject?: any;
  showRawParameters?: boolean;
  showThinking?: boolean;
  t?: any;
}

/**
 * MessageComponent - Displays a single message in the chat interface
 *
 * This component handles all message types including:
 * - User messages (with optional images)
 * - Assistant messages (Claude/Cursor/Codex)
 * - Tool use messages (Edit, Write, Read, Bash, etc.)
 * - Error messages
 * - Thinking messages
 * - Interactive prompts
 *
 * @component
 */
const MessageComponent: React.FC<MessageComponentProps> = memo(({
  message,
  index,
  prevMessage,
  createDiff,
  onFileOpen,
  onShowSettings,
  onGrantToolPermission,
  autoExpandTools,
  showRawParameters,
  showThinking,
  selectedProject,
  provider,
  onRegisterImage,
  onPreviewImage
}) => {
  const { t } = useTranslation('chat');
  const isGrouped = shouldGroupMessages(prevMessage, message);

  const { permissionSuggestion, permissionGrantState, handlePermissionGrant } = useMessagePermissions(message, provider);
  const { messageRef } = useToolAutoExpansion(autoExpandTools, message.isToolUse);
  const renderMessageContent = useMessageContentRenderer(message, showThinking);

  const handleGrantPermission = async (): Promise<void> => {
    if (onGrantToolPermission && message?.permissionRequest?.tool_use_id) {
      await handlePermissionGrant(message.permissionRequest.tool_use_id, onGrantToolPermission);
    }
  };

  const renderToolOutput = (tool): JSX.Element | null => {
    const { name, input, output } = tool;

    // Handle simple tool renderers
    if (name === 'read_file' || name === 'str_replace_editor' || name === 'str_replace_based_edit_tool') {
      return renderReadTool(tool, createDiff, onFileOpen, selectedProject, t);
    }
    if (name === 'TodoWrite') {
      return renderTodoWriteTool(tool, t);
    }
    if (name === 'TodoRead') {
      return renderTodoReadTool(tool, t);
    }

    // Handle tool results
    if (output) {
      if (name === 'TodoWrite') {
        return renderTodoResult(output);
      }
      if (name === 'ExitPlanMode') {
        return renderExitPlanModeResult(output);
      }
      if (name === 'Search') {
        return renderSearchResult(output, t);
      }
      if (name === 'InteractivePrompt') {
        return renderInteractivePromptResult(output, t);
      }

      const isFileEdit = name === 'str_replace_editor' || name === 'str_replace_based_edit_tool';
      const isFileCreate = name === 'create_file';
      const isWrite = name === 'write_file' || name === 'Write';
      const isRead = name === 'read_file' || name === 'Read' || name === 'view_file';

      if (isFileEdit && output.success !== false) {
        return renderFileEditResult(input, output, createDiff, onFileOpen, selectedProject, t);
      }
      if (isFileCreate) {
        return renderFileCreateResult(input, output, onFileOpen, selectedProject, t);
      }
      if (isWrite) {
        return renderWriteToolResult(input, output, onFileOpen, selectedProject, t);
      }
      if (isRead && output.content) {
        return renderReadToolResult(input, output, t);
      }
      if (output.content && output.content.length > 1000) {
        return renderLongContent(name, output, t);
      }
    }

    // Handle tool inputs
    if (showRawParameters || (!output && input)) {
      if (name === 'str_replace_based_edit_tool' || name === 'str_replace_editor' || name === 'Edit') {
        return renderEditToolInput(input, t);
      }
      if (name === 'write_file' || name === 'Write' || name === 'create_file') {
        return renderWriteToolInput(input, t);
      }
      if (name === 'TodoWrite') {
        return renderTodoWriteInput(input, t);
      }
      if (name === 'run_bash_command' || name === 'Bash' || name === 'BashCommand') {
        return renderBashToolInput(input, t);
      }
      if (name === 'read_file' || name === 'Read' || name === 'view_file') {
        return renderReadToolInput(input, t);
      }
      if (name === 'ExitPlanMode') {
        return renderExitPlanModeInput(input, t);
      }
      return renderGenericToolInput(name, input, t);
    }

    return null;
  };

  // Handle different message types
  if (message?.type === 'user' || message?.role === 'user') {
    // User messages need flex justify-end to align to the right
    // Skip for skill content which should be full width
    const isSkillContent = message?.isSkillContent;
    return (
      <div className={`${isSkillContent ? 'px-3 sm:px-0' : 'flex justify-end px-3 sm:px-0'}`}>
        <UserMessage
          message={message}
          onRegisterImage={onRegisterImage}
          onPreviewImage={onPreviewImage}
          isGrouped={isGrouped}
          selectedProject={selectedProject}
        />
      </div>
    );
  }

  if (message?.isInteractivePrompt) {
    return <InteractivePrompt message={message} />;
  }

  if (message?.isThinking && showThinking) {
    return <ThinkingMessage message={message} provider={provider} />;
  }

  if (message?.isSearch) {
    return <SearchTool message={message} />;
  }

  const isAssistant = message?.type === 'assistant' || message?.role === 'assistant';
  const isError = message?.isError === true;
  const isToolUse = message?.isToolUse === true;

  return (
    <div ref={messageRef} className={`${isGrouped ? 'mt-1' : 'mt-4'} group`}>
      {!isGrouped && (
        <div className="flex items-start gap-3 mb-2">
          <div className="w-6 h-6 flex-shrink-0 mt-0.5">
            {isAssistant && provider === 'cursor' && <CursorLogo size="sm" />}
            {isAssistant && provider === 'codex' && <CodexLogo size="sm" />}
            {isAssistant && provider !== 'cursor' && provider !== 'codex' && <ClaudeLogo size="sm" />}
          </div>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm dark:text-gray-200">
              {provider === 'cursor' ? 'Cursor' : provider === 'codex' ? 'Codex' : 'Claude'}
            </span>
          </div>
        </div>
      )}

      <div className={`${!isGrouped ? 'ml-9' : 'ml-9'}`}>
        {permissionSuggestion && (
          <PermissionSuggestion
            permissionSuggestion={permissionSuggestion}
            permissionGrantState={permissionGrantState}
            onGrantPermission={handleGrantPermission}
            onShowSettings={onShowSettings}
            t={t}
          />
        )}

        {isError && (
          <div className="rounded-lg p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800">
            <div className="flex items-start gap-2">
              <svg className="w-5 h-5 text-red-600 dark:text-red-400 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <div className="text-sm text-red-800 dark:text-red-200">
                {renderMessageContent()}
              </div>
            </div>
          </div>
        )}

        {isToolUse && message?.tools && (
          <div className="space-y-2">
            {message.tools.map((tool, toolIndex) => (
              <div key={toolIndex}>
                {renderToolOutput(tool)}
              </div>
            ))}
          </div>
        )}

        {!isError && !isToolUse && message?.content && renderMessageContent()}

        {/* Timestamp and copy button - aligned right, copy button shows on hover */}
        <MessageTimestamp message={message} isGrouped={isGrouped} CopyButton={CopyButton} />
      </div>
    </div>
  );
});

MessageComponent.displayName = 'MessageComponent';

export default MessageComponent;