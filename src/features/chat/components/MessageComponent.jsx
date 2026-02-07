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
const MessageComponent = memo(({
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

  const handleGrantPermission = () => {
    const grantHandler = handlePermissionGrant(onGrantToolPermission);
    return grantHandler(permissionSuggestion);
  };

  return (
    <div
      data-testid="message-item"
      ref={messageRef}
      data-role={message.type}
      className={`chat-message ${message.type} ${isGrouped ? 'grouped' : ''} ${message.type === 'user' && !message.isSkillContent ? 'flex justify-end px-3 sm:px-0' : 'px-3 sm:px-0'}`}
    >
      {message.type === 'user' ? (
        <UserMessage
          message={message}
          isGrouped={isGrouped}
          selectedProject={selectedProject}
          onPreviewImage={onPreviewImage}
        />
      ) : (
        /* Claude/Error/Tool messages on the left */
        <div className="w-full group">
          {!isGrouped && (
            <MessageHeader message={message} t={t} />
          )}

          <div className="w-full">
            <MessageContent
              message={message}
              autoExpandTools={autoExpandTools}
              onFileOpen={onFileOpen}
              selectedProject={selectedProject}
              createDiff={createDiff}
              showRawParameters={showRawParameters}
              onShowSettings={onShowSettings}
              renderMessageContent={renderMessageContent}
              onGrantToolPermission={handleGrantPermission}
              permissionSuggestion={permissionSuggestion}
              permissionGrantState={permissionGrantState}
              onRegisterImage={onRegisterImage}
              authenticatedFetch={authenticatedFetch}
            />
            <MessageTimestamp message={message} isGrouped={isGrouped} CopyButton={CopyButton} />
          </div>
        </div>
      )}
    </div>
  );
});

/**
 * MessageHeader component - Renders message type header with icon
 */
const MessageHeader = ({ message, t }) => (
  <div className="flex items-center space-x-3 mb-2">
    {message.type === 'error' ? (
      <div className="w-8 h-8 bg-red-600 rounded-full flex items-center justify-center text-white text-sm flex-shrink-0">
        !
      </div>
    ) : message.type === 'tool' ? (
      <div className="w-8 h-8 bg-gray-600 dark:bg-gray-700 rounded-full flex items-center justify-center text-white text-sm flex-shrink-0">
        🔧
      </div>
    ) : (
      <div className="w-8 h-8 rounded-full flex items-center justify-center text-white text-sm flex-shrink-0 p-1">
        {(localStorage.getItem('selected-provider') || 'claude') === 'cursor' ? (
          <CursorLogo className="w-full h-full" />
        ) : (localStorage.getItem('selected-provider') || 'claude') === 'codex' ? (
          <CodexLogo className="w-full h-full" />
        ) : (
          <ClaudeLogo className="w-full h-full" />
        )}
      </div>
    )}
    <div className="text-sm font-medium text-gray-900 dark:text-white">
      {message.type === 'error' ? t('messageTypes.error') :
       message.type === 'tool' ? t('messageTypes.tool') :
       ((localStorage.getItem('selected-provider') || 'claude') === 'cursor' ? t('messageTypes.cursor') :
        (localStorage.getItem('selected-provider') || 'claude') === 'codex' ? t('messageTypes.codex') :
        t('messageTypes.claude'))}
    </div>
  </div>
);

/**
 * MessageContent component - Renders the main message content based on type
 */
const MessageContent = (props) => {
  const { message } = props;

  if (message.isToolUse && !['Read', 'TodoWrite', 'TodoRead'].includes(message.toolName)) {
    return <FullToolUse {...props} />;
  } else if (message.isInteractivePrompt) {
    return <InteractivePrompt message={message} />;
  } else if (message.isToolUse && message.toolName === 'Read') {
    return renderReadTool(message, props.onFileOpen, props.onRegisterImage);
  } else if (message.isToolUse && message.toolName === 'TodoWrite') {
    return renderTodoWriteTool(message);
  } else if (message.isToolUse && message.toolName === 'TodoRead') {
    return renderTodoReadTool();
  } else if (message.isThinking) {
    return <ThinkingMessage message={message} />;
  } else {
    return <div>{props.renderMessageContent()}</div>;
  }
};

/**
 * FullToolUse component - Renders full tool use UI
 */
const FullToolUse = (props) => {
  const { message, onShowSettings } = props;
  const { t } = useTranslation('chat');

  // Minimize Grep and Glob tools since they happen frequently
  const isSearchTool = ['Grep', 'Glob'].includes(message.toolName);

  if (isSearchTool) {
    return <SearchTool message={message} onFileOpen={props.onFileOpen} />;
  }

  // Full display for other tools
  return (
    <div className="group relative bg-gradient-to-br from-blue-50/50 to-indigo-50/50 dark:from-blue-950/20 dark:to-indigo-950/20 border border-blue-100/30 dark:border-blue-800/30 rounded-lg p-3 mb-2">
      {/* Decorative gradient overlay */}
      <div className="absolute inset-0 bg-gradient-to-br from-blue-500/3 to-indigo-500/3 dark:from-blue-400/3 dark:to-indigo-400/3 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>

      <div className="relative flex items-center justify-between mb-3">
        <ToolHeader message={message} />
        {onShowSettings && (
          <SettingsButton onShowSettings={onShowSettings} t={t} />
        )}
      </div>
      <ToolInput {...props} />
      <ToolResult {...props} />
    </div>
  );
};

/**
 * ToolHeader component - Renders tool header with icon and name
 */
const ToolHeader = ({ message }) => (
  <div className="flex items-center gap-3">
    <div className="relative w-8 h-8 bg-gradient-to-br from-blue-500 to-indigo-600 dark:from-blue-400 dark:to-indigo-500 rounded-lg flex items-center justify-center shadow-lg shadow-blue-500/20 dark:shadow-blue-400/20">
      <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
      <div className="absolute inset-0 rounded-lg bg-blue-500 dark:bg-blue-400 animate-pulse opacity-20"></div>
    </div>
    <div className="flex flex-col">
      <span className="font-semibold text-gray-900 dark:text-white text-sm">
        {message.toolName}
      </span>
      <span className="text-xs text-gray-500 dark:text-gray-400 font-mono">
        {message.toolId}
      </span>
    </div>
  </div>
);

/**
 * SettingsButton component - Renders settings button
 */
const SettingsButton = ({ onShowSettings, t }) => (
  <button
    onClick={(e) => {
      e.stopPropagation();
      onShowSettings();
    }}
    className="p-2 rounded-lg hover:bg-white/60 dark:hover:bg-gray-800/60 transition-all duration-200 group/btn backdrop-blur-sm"
    title={t('tools.settings')}
  >
    <svg className="w-4 h-4 text-gray-600 dark:text-gray-400 group-hover/btn:text-blue-600 dark:group-hover/btn:text-blue-400 transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  </button>
);

/**
 * ToolInput component - Renders tool input section
 */
const ToolInput = ({ message, autoExpandTools, onFileOpen, selectedProject, createDiff, showRawParameters }) => {
  if (!message.toolInput) return null;

  const renderRawParameters = () => (
    <details className="relative mt-3 pl-6 group/raw" open={autoExpandTools}>
      <summary className="flex items-center gap-2 text-xs font-medium text-gray-600 dark:text-gray-400 cursor-pointer hover:text-blue-600 dark:hover:text-blue-400 transition-colors duration-200 p-2 rounded-lg hover:bg-white/50 dark:hover:bg-gray-800/50">
        <svg className="w-3 h-3 transition-transform duration-200 group-open/raw:rotate-180" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
        View raw parameters
      </summary>
      <pre className="mt-2 text-xs bg-gray-50 dark:bg-gray-800/50 border border-gray-200/60 dark:border-gray-700/60 p-3 rounded-lg whitespace-pre-wrap break-words overflow-hidden text-gray-700 dark:text-gray-300 font-mono">
        {message.toolInput}
      </pre>
    </details>
  );

  // Special handling for different tools
  switch (message.toolName) {
    case 'Edit':
      return renderEditToolInput(message, autoExpandTools, onFileOpen, selectedProject, createDiff, showRawParameters, renderRawParameters);
    case 'Write':
      return renderWriteToolInput(message, autoExpandTools, onFileOpen, selectedProject, createDiff, showRawParameters, renderRawParameters);
    case 'TodoWrite':
      return renderTodoWriteInput(message, autoExpandTools, showRawParameters, renderRawParameters);
    case 'Bash':
      return renderBashToolInput(message);
    case 'Read':
      return renderReadToolInput(message, onFileOpen);
    case 'exit_plan_mode':
      return renderExitPlanModeInput(message, autoExpandTools);
    default:
      return renderGenericToolInput(message, autoExpandTools);
  }
};

/**
 * ToolResult component - Renders tool result section
 */
const ToolResult = ({ message, permissionSuggestion, permissionGrantState, onGrantToolPermission, onShowSettings, autoExpandTools, onFileOpen, selectedProject, authenticatedFetch }) => {
  if (!message.toolResult) return null;

  // Hide tool results for Edit/Write/Bash unless there's an error
  const shouldHideResult = !message.toolResult.isError &&
    (message.toolName === 'Edit' || message.toolName === 'Write' || message.toolName === 'ApplyPatch' || message.toolName === 'Bash');

  if (shouldHideResult) {
    return null;
  }

  return (
    <div
      id={`tool-result-${message.toolId}`}
      className={`relative mt-4 p-4 rounded-lg border backdrop-blur-sm scroll-mt-4 ${
      message.toolResult.isError
        ? 'bg-gradient-to-br from-red-50 to-rose-50 dark:from-red-950/20 dark:to-rose-950/20 border-red-200/60 dark:border-red-800/60'
        : 'bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-950/20 dark:to-emerald-950/20 border-green-200/60 dark:border-green-800/60'
    }`}>
      <ToolResultHeader isError={message.toolResult.isError} />
      <div className={`relative text-sm ${
        message.toolResult.isError
          ? 'text-red-900 dark:text-red-100'
          : 'text-green-900 dark:text-green-100'
      }`}>
        <ToolResultContent
          message={message}
          autoExpandTools={autoExpandTools}
          onFileOpen={onFileOpen}
          selectedProject={selectedProject}
          authenticatedFetch={authenticatedFetch}
        />
        <PermissionSuggestion
          permissionSuggestion={permissionSuggestion}
          permissionGrantState={permissionGrantState}
          onGrantPermission={onGrantToolPermission}
          onShowSettings={onShowSettings}
        />
      </div>
    </div>
  );
};

/**
 * ToolResultHeader component - Renders tool result header with status icon
 */
const ToolResultHeader = ({ isError }) => (
  <>
    <div className={`absolute inset-0 rounded-lg opacity-50 ${
      isError
        ? 'bg-gradient-to-br from-red-500/5 to-rose-500/5 dark:from-red-400/5 dark:to-rose-400/5'
        : 'bg-gradient-to-br from-green-500/5 to-emerald-500/5 dark:from-green-400/5 dark:to-emerald-400/5'
    }`}></div>

    <div className="relative flex items-center gap-2.5 mb-3">
      <div className={`w-6 h-6 rounded-lg flex items-center justify-center shadow-md ${
        isError
          ? 'bg-gradient-to-br from-red-500 to-rose-600 dark:from-red-400 dark:to-rose-500 shadow-red-500/20'
          : 'bg-gradient-to-br from-green-500 to-emerald-600 dark:from-green-400 dark:to-emerald-500 shadow-green-500/20'
      }`}>
        <svg className="w-3.5 h-3.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          {isError ? (
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
          ) : (
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
          )}
        </svg>
      </div>
      <span className={`text-sm font-semibold ${
        isError
          ? 'text-red-800 dark:text-red-200'
          : 'text-green-800 dark:text-green-200'
      }`}>
        {isError ? 'Tool Error' : 'Tool Result'}
      </span>
    </div>
  </>
);

/**
 * ToolResultContent component - Renders the actual tool result content
 */
const ToolResultContent = ({ message, autoExpandTools, onFileOpen, selectedProject, authenticatedFetch }) => {
  const content = String(message.toolResult.content || '');

  // Special handling for TodoWrite/TodoRead results
  if ((message.toolName === 'TodoWrite' || message.toolName === 'TodoRead') &&
      (content.includes('Todos have been modified successfully') ||
       content.includes('Todo list') ||
       (content.startsWith('[') && content.includes('"content"') && content.includes('"status"')))) {
    return renderTodoResult(content);
  }

  // Special handling for exit_plan_mode tool results
  if (message.toolName === 'exit_plan_mode') {
    return renderExitPlanModeResult(content);
  }

  // Special handling for Grep/Glob results with structured data
  if ((message.toolName === 'Grep' || message.toolName === 'Glob') && message.toolResult?.toolUseResult) {
    return renderSearchResult(message, onFileOpen);
  }

  // Special handling for interactive prompts
  if (content.includes('Do you want to proceed?') && message.toolName === 'Bash') {
    return renderInteractivePromptResult(content);
  }

  // Handle file edit/create success messages
  const fileEditMatch = content.match(/The file (.+?) has been updated\./);
  if (fileEditMatch) {
    return renderFileEditResult(fileEditMatch, onFileOpen, selectedProject, authenticatedFetch);
  }

  const fileCreateMatch = content.match(/(?:The file|File) (.+?) has been (?:created|written)(?: successfully)?\.?/);
  if (fileCreateMatch) {
    return renderFileCreateResult(fileCreateMatch, onFileOpen, selectedProject, authenticatedFetch);
  }

  // Special handling for Write tool - hide content if it's just the file content
  if (message.toolName === 'Write' && !message.toolResult.isError) {
    return renderWriteToolResult();
  }

  // Handle Read tool results
  if (content.includes('cat -n') && content.includes('→')) {
    return renderReadToolResult(content, autoExpandTools);
  }

  // Long content with collapsible view
  if (content.length > 300) {
    return renderLongContent(content, autoExpandTools);
  }

  // Regular content
  return (
    <div className="prose prose-sm max-w-none prose-green dark:prose-invert">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={markdownComponents}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};

export default MessageComponent;