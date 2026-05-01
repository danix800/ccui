import { Info } from 'lucide-react';
import React, { memo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import ClaudeLogo from '@/components/ClaudeLogo';
import CodexLogo from '@/components/CodexLogo';
import CursorLogo from '@/components/CursorLogo';
import OpencodeLogo from '@/components/OpencodeLogo';
import CopyButton from '@/components/shared/CopyButton';
import { useMarkdownReader } from '@/contexts/MarkdownReaderContext';
import AskUserQuestionTool from '@/features/chat/components/AskUserQuestionTool';
import InteractivePrompt from '@/features/chat/components/InteractivePrompt';
import { KnowledgeInjectionCard } from '@/features/chat/components/KnowledgeInjectionCard';
import {
  KnowledgeRefBadge,
  type KnowledgeToolEntry,
} from '@/features/chat/components/KnowledgeRefBadge';
import Markdown from '@/features/chat/components/Markdown';
import { MediaRenderer } from '@/features/chat/components/MediaRenderer';
import MessageTimestamp from '@/features/chat/components/MessageTimestamp';
import SearchTool from '@/features/chat/components/SearchTool';
import {
  renderReadTool,
  renderTodoWriteTool,
  renderTodoReadTool,
} from '@/features/chat/components/SimpleToolRenderers';
import TaskSubagentMessages from '@/features/chat/components/TaskSubagentMessages';
import ThinkingMessage from '@/features/chat/components/ThinkingMessage';
import {
  renderEditToolInput,
  renderWriteToolInput,
  renderTodoWriteInput,
  renderReadToolInput,
  renderExitPlanModeInput,
  renderGenericToolInput,
} from '@/features/chat/components/ToolInputRenderers';
import UserMessage from '@/features/chat/components/UserMessage';
import { useMessageContentRenderer } from '@/features/chat/hooks/useMessageContentRenderer.jsx';
import { useMessagePermissions } from '@/hooks/usePermissions';
import { useToolAutoExpansion } from '@/hooks/useToolAutoExpansion';
import { stripAnsi } from '@/utils/ansi';
import { shouldGroupMessages } from '@/utils/messageGrouping';
import { isRecord } from '@shared/utils/record';

import type { PreviewImageArg } from '@/features/chat/components/UserMessage';
import type { UnifiedImage } from '@/hooks/useImageOperations';
import type { KnowledgeEntry } from '@/hooks/useKnowledge';
import type { TurnReview } from '@/hooks/useTurnReviews';
import type { PermissionRequest } from '@/types/messageHandlers';
import type { UnknownRecord } from '@shared/models/core/common';

type BashToolInput = {
  command: string;
  description?: string;
};

function getBashToolInput(value: unknown): BashToolInput | null {
  if (!isRecord(value) || typeof value.command !== 'string') return null;
  return {
    command: value.command,
    description: typeof value.description === 'string' ? value.description : undefined,
  };
}

function extractGitBranch(cwd: string): string | null {
  const match = /\.worktrees\/([^/]+)/.exec(cwd);
  if (match) return `feature/${match[1]}`;
  return null;
}

function BashInfoPopover({ cwd }: { cwd: string }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const gitBranch = extractGitBranch(cwd);

  const show = () => {
    if (btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      setPos({ top: rect.bottom + 4, left: rect.left });
    }
  };
  const hide = () => setPos(null);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onMouseEnter={show}
        onMouseLeave={hide}
        className="inline-flex items-center ml-2 text-gray-400 hover:text-blue-500 dark:text-gray-500 dark:hover:text-blue-400 transition-colors focus:outline-none"
        tabIndex={-1}
        aria-label="Bash tool info"
      >
        <Info className="w-3.5 h-3.5" />
      </button>
      {pos && (
        <div
          className="fixed z-[9999] w-max bg-gray-900 dark:bg-gray-800 text-gray-100 text-xs rounded-lg shadow-xl border border-gray-700 p-3 pointer-events-none"
          style={{ top: pos.top, left: pos.left }}
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex gap-1.5">
              <span className="text-gray-400 flex-shrink-0 w-12">Dir</span>
              <span className="font-mono whitespace-nowrap text-green-300">{cwd}</span>
            </div>
            {gitBranch && (
              <div className="flex gap-1.5">
                <span className="text-gray-400 flex-shrink-0 w-12">Branch</span>
                <span className="font-mono whitespace-nowrap text-blue-300">{gitBranch}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** Extended message type with UI-specific properties */
interface MessageType {
  id?: string | number;
  type?: string;
  role?: string;
  content?: string | unknown;
  reasoning?: string;
  timestamp?: string | number | Date;
  isError?: boolean;
  isInteractivePrompt?: boolean;
  isThinking?: boolean;
  isSearch?: boolean;
  isSkillContent?: boolean;
  isToolUse?: boolean;
  isStreaming?: boolean;
  toolName?: string;
  toolInput?: unknown;
  toolResult?: unknown;
  toolId?: string;
  permissionRequest?: {
    tool_use_id?: string;
    extra?: UnknownRecord;
  };
  extra?: UnknownRecord;
  parentToolUseId?: string;
  childMessages?: MessageType[];
  /** Compact boundary divider — rendered as a visual separator between segments */
  isCompactBoundary?: boolean;
  compactTrigger?: 'manual' | 'auto';
  compactPreTokens?: number;
  /** Compact summary — the AI-generated context summary after a compact */
  isCompactSummary?: boolean;
  /** Working directory for tool invocations (e.g., Bash) */
  cwd?: string;
  /** Client-generated message ID for correlating knowledge injection refs */
  clientMessageId?: string;
}

interface MessageComponentProps {
  authenticatedFetch?: (url: string, options?: RequestInit) => Promise<Response>;
  autoExpandTools?: boolean;
  createDiff?: Parameters<typeof renderEditToolInput>[4];
  isError?: boolean;
  index?: number;
  message?: MessageType;
  onFileOpen?: Parameters<typeof renderEditToolInput>[2];
  onGrantToolPermission?: Parameters<
    ReturnType<typeof useMessagePermissions>['handlePermissionGrant']
  >[0];
  onPermissionDecision?: (
    requestId: string,
    decision: { allow: boolean; updatedInput?: unknown; message?: string }
  ) => void;
  onPreviewImage?: (img?: PreviewImageArg) => void;
  onRegisterImage?: (path: string) => void;
  onRegisterUnifiedImage?: (image: UnifiedImage) => void;
  onShowSettings?: () => void;
  pendingPermissionRequests?: PermissionRequest[];
  permissionGrantState?: unknown;
  permissionSuggestion?: unknown;
  prevMessage?: MessageType;
  provider?: string;
  model?: string;
  renderMessageContent?: () => unknown;
  selectedProject?: Parameters<typeof renderEditToolInput>[3];
  showRawParameters?: boolean;
  showBashOutput?: boolean;
  showThinking?: boolean;
  t?: unknown;
  onKnowledgeFeedback?: (entryId: string, rating: 'good' | 'poor') => Promise<number | undefined>;
  sessionId?: string;
  // Turn review props
  turnIndex?: number;
  turnReview?: TurnReview;
  turnReviewSubmitting?: boolean;
  onTurnReviewSubmit?: (turnIndex: number, rating: 'good' | 'poor', reason?: string) => void;
  onTurnReviewDelete?: (turnIndex: number) => void;
}

type UseMessagePermissionsArgs = Parameters<typeof useMessagePermissions>;
type PermissionGrantCallbackArgs = Parameters<
  ReturnType<ReturnType<typeof useMessagePermissions>['handlePermissionGrant']>
>;
type RenderExitPlanModeInputArgs = Parameters<typeof renderExitPlanModeInput>;
type RenderGenericToolInputArgs = Parameters<typeof renderGenericToolInput>;

type RenderReadToolArgs = Parameters<typeof renderReadTool>;

/**
 * Parse knowledge entries from MCP tool result text.
 * Handles the `**[id]** [category] (confidence: N.NN, ...)` format.
 */
function parseKnowledgeToolResult(toolResult: unknown): KnowledgeToolEntry[] {
  // Extract content string (unchanged from current)
  let content = '';
  if (typeof toolResult === 'string') {
    content = toolResult;
  } else if (isRecord(toolResult)) {
    const record = toolResult as Record<string, unknown>;
    content =
      typeof record.content === 'string'
        ? record.content
        : typeof record.result === 'string'
          ? record.result
          : '';
  }
  if (!content) return [];

  // Unwrap JSON wrapper if present
  let inner = content;
  if (inner.startsWith('{')) {
    try {
      const parsed = JSON.parse(inner) as Record<string, unknown>;
      if (typeof parsed.result === 'string') inner = parsed.result;
    } catch {
      /* not wrapped */
    }
  }
  // ── NEW: Try structured JSON format {"count": N, "entries": [...]} ──
  // Note: must try JSON parse BEFORE the \\n→\n replace, because that replace
  // corrupts JSON by turning escaped newlines into bare newlines inside string values.
  if (inner.trimStart().startsWith('{')) {
    try {
      const json = JSON.parse(inner) as Record<string, unknown>;
      const entries = Array.isArray(json.entries) ? json.entries : [];
      if (entries.length > 0) {
        return entries
          .filter((e): e is Record<string, unknown> => isRecord(e) && typeof e.id === 'string')
          .map((e) => ({
            id: e.id as string,
            title: typeof e.title === 'string' ? e.title : '',
            content: typeof e.content === 'string' ? e.content : '',
            category: typeof e.category === 'string' ? e.category : 'fact',
            confidence: typeof e.confidence === 'number' ? e.confidence : 0,
            status: typeof e.status === 'string' ? e.status : undefined,
          }));
      }
    } catch {
      /* not valid JSON — fall through to text parsing */
    }
  }

  // ── FALLBACK: Existing regex/text parsing (backward compat) ──
  inner = inner.replace(/\\n/g, '\n');
  const entries: KnowledgeToolEntry[] = [];
  const entryRegex = /\*\*\[([a-f0-9-]+)\]\*\*\s*\[(\w+)\]\s*\(confidence:\s*([\d.]+)[^)]*\)/g;
  let match;
  while ((match = entryRegex.exec(inner)) !== null) {
    const id = match[1];
    const category = match[2];
    const confidence = parseFloat(match[3]);
    const afterClose = inner.slice(match.index + match[0].length);
    const endMarker = afterClose.search(/\n\s*Tags:|(?=\*\*\[)/);
    const contentBlock =
      endMarker > 0 ? afterClose.slice(0, endMarker) : (afterClose.split('\n')[1] ?? '');
    const entryContent = contentBlock.replace(/\n/g, ' ').trim();
    entries.push({ id, title: '', content: entryContent, category, confidence });
  }
  return entries;
}

/**
 * Parse a single knowledge entry from save_knowledge result.
 * Result is now {"id": "..."} (minimal). Display info comes from toolInput.
 */
function parseSaveKnowledgeResult(
  toolResult: unknown,
  toolInput: unknown // parsed tool call input params
): KnowledgeToolEntry[] {
  // Extract id from result
  let id = '';
  let resultStr = '';
  if (typeof toolResult === 'string') {
    resultStr = toolResult;
  } else if (isRecord(toolResult)) {
    const r = toolResult as Record<string, unknown>;
    resultStr =
      typeof r.content === 'string' ? r.content : typeof r.result === 'string' ? r.result : '';
  }
  // Handle JSON wrapper
  if (resultStr.startsWith('{')) {
    try {
      const parsed = JSON.parse(resultStr) as Record<string, unknown>;
      if (typeof parsed.result === 'string') resultStr = parsed.result;
    } catch {
      /* not JSON wrapper */
    }
  }
  resultStr = resultStr.replace(/\\n/g, '\n');
  // Try to extract id from JSON (new format: {"id": "..."})
  if (resultStr.startsWith('{')) {
    try {
      const parsed = JSON.parse(resultStr) as Record<string, unknown>;
      if (typeof parsed.id === 'string') id = parsed.id;
    } catch {
      /* old text format */
    }
  }
  // Fallback: old text format had "ID: <uuid>"
  if (!id) {
    const idMatch = resultStr.match(/ID:\s*([a-f0-9-]+)/);
    if (idMatch) id = idMatch[1];
  }
  if (!id) return [];

  // Extract display fields from toolInput (the call parameters)
  const inp = isRecord(toolInput) ? (toolInput as Record<string, unknown>) : {};
  const title = typeof inp.title === 'string' ? inp.title : '';
  const content = typeof inp.content === 'string' ? inp.content : '';
  const category = typeof inp.category === 'string' ? inp.category : 'fact';
  const confidence = typeof inp.confidence === 'number' ? inp.confidence : 0.7;

  return [{ id, title, content, category, confidence }];
}

/** Convert a KnowledgeToolEntry to a full KnowledgeEntry shape for KnowledgeInjectionCard. */
function toKnowledgeEntry(e: KnowledgeToolEntry): KnowledgeEntry {
  return {
    id: e.id,
    title: e.title,
    content: e.content,
    category: e.category as KnowledgeEntry['category'],
    confidence: e.confidence,
    status: (e.status ?? 'active') as KnowledgeEntry['status'],
    scope: '',
    projectId: null,
    branch: null,
    tags: [],
    sourceType: '',
    sourceId: null,
    useCount: 0,
    evidence: [],
    createdAt: '',
    updatedAt: '',
    lastUsedAt: null,
    injectionCount: 0,
    dropCount: 0,
    lastInjectedAt: null,
    feedbackPositive: 0,
    feedbackNegative: 0,
  };
}

/**
 * Extract the effective action name and params from a tool call.
 * Supports both legacy individual tools (mcp__claude-code-ui__<action>)
 * and the new facade tool (mcp__claude-code-ui__ccui_action with input.action).
 */
function extractCcuiAction(
  toolName: unknown,
  toolInput: unknown
): { action: string; params: Record<string, unknown> } | null {
  if (typeof toolName !== 'string') return null;

  // Facade pattern: single tool with action in input
  if (toolName === 'mcp__claude-code-ui__ccui_action') {
    let parsed: Record<string, unknown> | null = null;
    if (typeof toolInput === 'string') {
      try {
        parsed = JSON.parse(toolInput) as Record<string, unknown>;
      } catch {
        return null;
      }
    } else if (toolInput && typeof toolInput === 'object') {
      parsed = toolInput as Record<string, unknown>;
    }
    if (!parsed || typeof parsed.action !== 'string') return null;
    const params = (parsed.params as Record<string, unknown>) ?? parsed;
    return { action: parsed.action, params };
  }

  // Legacy individual tools: mcp__claude-code-ui__<action_name>
  if (toolName.startsWith('mcp__claude-code-ui__')) {
    const action = toolName.slice('mcp__claude-code-ui__'.length);
    let params: Record<string, unknown> = {};
    if (typeof toolInput === 'string') {
      try {
        params = JSON.parse(toolInput) as Record<string, unknown>;
      } catch {
        /* empty */
      }
    } else if (toolInput && typeof toolInput === 'object') {
      params = toolInput as Record<string, unknown>;
    }
    return { action, params };
  }

  return null;
}

/** Actions that create a new session (facade short names + legacy long names) */
const SESSION_CREATE_ACTIONS = new Set([
  'new_session',
  'new_generator',
  'new_evaluator',
  'create_session',
  'create_generator',
  'create_evaluator',
]);

/** Actions that send a message to another session */
const SEND_MSG_ACTIONS = new Set(['send_msg', 'send_message']);

function extractJumpSessionId(
  toolName: unknown,
  toolResult: unknown,
  toolInput: unknown
): string | null {
  const ccui = extractCcuiAction(toolName, toolInput);

  // Handle create_session / create_generator / create_evaluator
  if (ccui && SESSION_CREATE_ACTIONS.has(ccui.action)) {
    const result = toolResult as { isError?: boolean; content?: string } | undefined;
    if (!result || result.isError === true || !result.content) return null;

    const content = result.content;

    // Try JSON with direct sessionId/appSessionId fields
    try {
      const parsed = JSON.parse(content) as Record<string, unknown>;
      const directId = parsed.appSessionId ?? parsed.sessionId;
      if (typeof directId === 'string') return directId;

      // Handle {"result": "Session created successfully!\n\nSession ID: app-xxx\n..."}
      if (typeof parsed.result === 'string') {
        const match = parsed.result.match(/Session ID:\s*(app-[a-f0-9-]+)/);
        if (match) return match[1];
      }
    } catch {
      // Not JSON — fall through to text extraction
    }

    // Extract from plain text: "Session ID: app-xxx"
    const match = content.match(/Session ID:\s*(app-[a-f0-9-]+)/);
    return match ? match[1] : null;
  }

  // Handle send_message: extract target session ID from input
  if (ccui && SEND_MSG_ACTIONS.has(ccui.action)) {
    const result = toolResult as { isError?: boolean } | undefined;
    if (!result || result.isError === true) return null;

    const sessionId = ccui.params.app_session_id ?? ccui.params.session_id;
    return typeof sessionId === 'string' ? sessionId : null;
  }

  return null;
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
const MessageComponent: React.FC<MessageComponentProps> = memo(
  ({
    message,
    index: _index,
    prevMessage,
    createDiff,
    onFileOpen,
    onShowSettings,
    onGrantToolPermission,
    onPermissionDecision,
    autoExpandTools,
    showRawParameters,
    showBashOutput,
    showThinking,
    selectedProject,
    provider,
    model,
    onRegisterImage,
    onRegisterUnifiedImage,
    onPreviewImage,
    pendingPermissionRequests,
    onKnowledgeFeedback,
    sessionId: _sessionId,
    turnIndex,
    turnReview,
    turnReviewSubmitting,
    onTurnReviewSubmit,
    onTurnReviewDelete,
  }) => {
    const { t } = useTranslation('chat');

    // Hooks must be called unconditionally - before any early returns
    const messageForPermissions: UseMessagePermissionsArgs[0] = isRecord(message) ? message : {};
    const { permissionSuggestion, permissionGrantState, handlePermissionGrant } =
      useMessagePermissions(messageForPermissions, provider ?? '');
    const { messageRef } = useToolAutoExpansion(
      autoExpandTools ?? false,
      Boolean(message?.isToolUse)
    );
    const { openReader } = useMarkdownReader();

    const messageTypeForRenderer =
      typeof message?.type === 'string'
        ? message.type
        : typeof message?.role === 'string'
          ? message.role
          : 'assistant';
    const messageContentForRenderer = String(message?.content ?? '');
    const messageReasoningForRenderer =
      typeof message?.reasoning === 'string' ? message.reasoning : undefined;
    const renderMessageContent = useMessageContentRenderer(
      {
        type: messageTypeForRenderer,
        content: messageContentForRenderer,
        ...(messageReasoningForRenderer ? { reasoning: messageReasoningForRenderer } : {}),
      },
      showThinking ?? false
    );

    // Return null early if no message
    if (!message) {
      return null;
    }

    const normalizeGroupingMessage = (
      msg: MessageType | null | undefined
    ): Parameters<typeof shouldGroupMessages>[0] => {
      if (!msg) return msg ?? null;
      const type =
        typeof msg.type === 'string'
          ? msg.type
          : typeof msg.role === 'string'
            ? msg.role
            : 'assistant';
      return { ...msg, type };
    };

    const isGrouped = shouldGroupMessages(
      normalizeGroupingMessage(prevMessage),
      normalizeGroupingMessage(message) ?? { type: 'assistant' }
    );

    // Render the inner tool content (Bash command, tool input, etc.)
    // Last updated: trigger HMR
    const renderToolContent = (
      toolName: string,
      input: unknown,
      toolResult: unknown,
      toolId: string,
      toolInputRaw?: string
    ): JSX.Element | null => {
      const bashInput = toolName === 'Bash' ? getBashToolInput(input) : null;

      // Handle Bash tool rendering
      if (bashInput) {
        return (
          <div className="my-2">
            <div className="group/bash relative bg-gray-900 dark:bg-gray-950 rounded-md px-3 py-2 font-mono text-sm overflow-hidden">
              <span className="text-green-400">$</span>
              <span className="text-gray-100 ml-2 whitespace-pre-wrap [overflow-wrap:anywhere]">
                {bashInput.command}
              </span>
              <button
                onClick={() => navigator.clipboard.writeText(bashInput.command)}
                className="absolute right-2 top-2 opacity-0 group-hover/bash:opacity-100 transition-opacity"
                title="Copy command"
              >
                <svg
                  className="w-4 h-4 text-gray-400 hover:text-gray-200"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                  />
                </svg>
              </button>
            </div>
            {bashInput.description && (
              <div className="mt-1 text-xs text-gray-500 dark:text-gray-400 italic ml-1">
                {bashInput.description}
              </div>
            )}
          </div>
        );
      }

      // Handle Edit tool - always show diff if input is available (regardless of toolResult)
      if (
        (toolName === 'str_replace_based_edit_tool' ||
          toolName === 'str_replace_editor' ||
          toolName === 'Edit') &&
        input
      ) {
        const toolMessage = { toolInput: toolInputRaw ?? '' };
        if (onFileOpen && selectedProject && createDiff) {
          return renderEditToolInput(
            toolMessage,
            autoExpandTools ?? false,
            onFileOpen,
            selectedProject,
            createDiff,
            showRawParameters ?? false,
            undefined
          ) as JSX.Element | null;
        }
        return renderGenericToolInput(toolMessage, autoExpandTools ?? false) as JSX.Element | null;
      }

      // Handle Write tool - always show diff if input is available
      if (
        (toolName === 'write_file' || toolName === 'Write' || toolName === 'create_file') &&
        input
      ) {
        const toolMessage = { toolInput: toolInputRaw ?? '' };
        if (onFileOpen && selectedProject && createDiff) {
          return renderWriteToolInput(
            toolMessage,
            autoExpandTools ?? false,
            onFileOpen,
            selectedProject,
            createDiff,
            showRawParameters ?? false,
            undefined
          ) as JSX.Element | null;
        }
        return renderGenericToolInput(toolMessage, autoExpandTools ?? false) as JSX.Element | null;
      }

      // Handle TodoWrite - always show if input is available
      if (toolName === 'TodoWrite' && input) {
        return renderTodoWriteInput(
          { toolInput: toolInputRaw ?? '' },
          autoExpandTools ?? false,
          showRawParameters ?? false,
          undefined // renderRawParameters not used
        ) as JSX.Element | null;
      }

      // Handle knowledge MCP tools — entries with feedback buttons rendered OUTSIDE the tool card
      const KNOWLEDGE_TOOLS = [
        'mcp__claude-code-ui__query_knowledge',
        'mcp__claude-code-ui__get_knowledge',
        'mcp__claude-code-ui__reinforce_knowledge',
        'mcp__claude-code-ui__list_knowledge',
        'mcp__claude-code-ui__save_knowledge',
        'mcp__claude-code-ui__update_knowledge',
      ];
      if (KNOWLEDGE_TOOLS.includes(toolName) && input) {
        return renderGenericToolInput(
          { toolInput: toolInputRaw ?? '' } as RenderGenericToolInputArgs[0],
          autoExpandTools ?? false
        ) as JSX.Element | null;
      }

      // Handle other tool inputs for display
      // For generic tools, always show "View input parameters" if input exists
      if (input) {
        if (toolName === 'read_file' || toolName === 'Read' || toolName === 'view_file') {
          // Only show Read tool input when no result or raw params requested
          if (showRawParameters || !toolResult) {
            return renderReadToolInput(
              { toolInput: toolInputRaw ?? '' },
              onFileOpen ? (filePath) => onFileOpen(filePath) : undefined
            ) as JSX.Element | null;
          }
          return null;
        }
        if (toolName === 'ExitPlanMode') {
          return renderExitPlanModeInput(
            { toolInput: toolInputRaw ?? '' } as RenderExitPlanModeInputArgs[0],
            autoExpandTools ?? false
          ) as JSX.Element | null;
        }
        // Generic tool input display - always show for other tools
        return renderGenericToolInput(
          { toolInput: toolInputRaw ?? '' } as RenderGenericToolInputArgs[0],
          autoExpandTools ?? false
        ) as JSX.Element | null;
      }

      return null;
    };

    // Render tool result card (error or success) with optional permission suggestion
    const renderToolResultCard = (
      toolResult: unknown,
      toolId: string,
      permSuggestion?: unknown
    ): JSX.Element | null => {
      if (!toolResult) return null;

      const toolResultRecord = isRecord(toolResult) ? toolResult : null;
      const isError = toolResultRecord?.isError === true;
      const rawContent =
        toolResultRecord && typeof toolResultRecord.content === 'string'
          ? toolResultRecord.content
          : String(toolResultRecord?.content ?? '');
      const content = stripAnsi(rawContent);
      const permSuggestionRecord = isRecord(permSuggestion) ? permSuggestion : null;

      return (
        <div
          id={`tool-result-${toolId}`}
          className={`relative mt-4 p-4 rounded-lg border backdrop-blur-sm scroll-mt-4 ${
            isError
              ? 'bg-gradient-to-br from-red-50 to-rose-50 dark:from-red-950/20 dark:to-rose-950/20 border-red-200/60 dark:border-red-800/60'
              : 'bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-950/20 dark:to-emerald-950/20 border-green-200/60 dark:border-green-800/60'
          }`}
        >
          {/* Decorative gradient overlay */}
          <div
            className={`absolute inset-0 rounded-lg opacity-50 ${
              isError
                ? 'bg-gradient-to-br from-red-500/5 to-rose-500/5 dark:from-red-400/5 dark:to-rose-400/5'
                : 'bg-gradient-to-br from-green-500/5 to-emerald-500/5 dark:from-green-400/5 dark:to-emerald-400/5'
            }`}
          ></div>

          <div className="relative flex items-center gap-2.5 mb-3">
            <div
              className={`w-6 h-6 rounded-lg flex items-center justify-center shadow-md ${
                isError
                  ? 'bg-gradient-to-br from-red-500 to-rose-600 dark:from-red-400 dark:to-rose-500 shadow-red-500/20'
                  : 'bg-gradient-to-br from-green-500 to-emerald-600 dark:from-green-400 dark:to-emerald-500 shadow-green-500/20'
              }`}
            >
              <svg
                className="w-3.5 h-3.5 text-white"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                {isError ? (
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2.5}
                    d="M6 18L18 6M6 6l12 12"
                  />
                ) : (
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2.5}
                    d="M5 13l4 4L19 7"
                  />
                )}
              </svg>
            </div>
            <span
              className={`text-sm font-semibold ${
                isError ? 'text-red-800 dark:text-red-200' : 'text-green-800 dark:text-green-200'
              }`}
            >
              {isError ? 'Tool Error' : 'Tool Result'}
            </span>
          </div>

          <div
            className={`relative text-sm ${
              isError ? 'text-red-900 dark:text-red-100' : 'text-green-900 dark:text-green-100'
            }`}
          >
            {(() => {
              if (!content) return null;
              // Always wrap tool result content in a collapsible details element
              // for consistent display regardless of content length
              return (
                <details open={autoExpandTools}>
                  <summary
                    className={`cursor-pointer hover:opacity-80 mb-2 flex items-center gap-2 ${
                      isError
                        ? 'text-red-700 dark:text-red-300'
                        : 'text-green-700 dark:text-green-300'
                    }`}
                  >
                    <svg
                      className="w-4 h-4 transition-transform details-chevron"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M19 9l-7 7-7-7"
                      />
                    </svg>
                    View full output ({content.length} chars)
                  </summary>
                  <div className="relative group/toolresult">
                    <CopyButton
                      text={content}
                      variant="ghost"
                      className="absolute top-1 right-1 z-10 opacity-0 group-hover/toolresult:opacity-100 transition-opacity"
                    />
                    <pre className="whitespace-pre-wrap break-words font-mono">{content}</pre>
                  </div>
                </details>
              );
            })()}

            {/* Permission suggestion - inside the error card */}
            {permSuggestionRecord && (
              <div className="mt-4 border-t border-red-200/60 dark:border-red-800/60 pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!onGrantToolPermission) return;
                      // Use the handlePermissionGrant from hook to properly update state
                      const grantPermission = handlePermissionGrant(onGrantToolPermission);
                      grantPermission(permSuggestionRecord as PermissionGrantCallbackArgs[0]);
                    }}
                    disabled={
                      permSuggestionRecord.isAllowed === true || permissionGrantState === 'granted'
                    }
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                      permSuggestionRecord.isAllowed === true || permissionGrantState === 'granted'
                        ? 'bg-green-100 dark:bg-green-900/30 border-green-300/70 dark:border-green-800/60 text-green-800 dark:text-green-200 cursor-default'
                        : 'bg-white/80 dark:bg-gray-900/40 border-red-300/70 dark:border-red-800/60 text-red-700 dark:text-red-200 hover:bg-white dark:hover:bg-gray-900/70'
                    }`}
                  >
                    {permSuggestionRecord.isAllowed === true || permissionGrantState === 'granted'
                      ? 'Permission added'
                      : `Grant permission for ${String(permSuggestionRecord.toolName ?? '')}`}
                  </button>
                  {onShowSettings && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onShowSettings();
                      }}
                      className="text-xs text-red-700 dark:text-red-200 underline hover:text-red-800 dark:hover:text-red-100"
                    >
                      Open settings
                    </button>
                  )}
                </div>
                {typeof permSuggestionRecord.entry === 'string' && permSuggestionRecord.entry && (
                  <div className="mt-2 text-xs text-red-700/90 dark:text-red-200/80">
                    Adds <span className="font-mono">{permSuggestionRecord.entry}</span> to Allowed
                    Tools.
                  </div>
                )}
                {permissionGrantState === 'error' && (
                  <div className="mt-2 text-xs text-red-700 dark:text-red-200">
                    Unable to update permissions. Please try again.
                  </div>
                )}
                {(permSuggestionRecord.isAllowed === true ||
                  permissionGrantState === 'granted') && (
                  <div className="mt-2 text-xs text-green-700 dark:text-green-200">
                    Permission saved. Retry the request to use the tool.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      );
    };

    const renderToolOutput = (message: MessageType): JSX.Element | null => {
      const { toolName, toolInput, toolResult, toolId } = message;

      // Ensure toolName is a string for further processing
      const toolNameStr = typeof toolName === 'string' ? toolName : '';
      const toolInputStr = typeof toolInput === 'string' ? toolInput : '';
      const toolResultObj = toolResult as
        | { isError?: boolean; content?: string; rawContent?: string }
        | undefined;
      const hiddenToolNames = [
        'Edit',
        'ApplyPatch',
        'str_replace_based_edit_tool',
        'str_replace_editor',
        'Write',
        'write_file',
        'create_file',
        ...(showBashOutput ? [] : ['Bash']),
      ];
      const shouldHideSuccessResult =
        Boolean(toolResultObj) &&
        toolResultObj?.isError !== true &&
        hiddenToolNames.includes(toolNameStr);

      // Parse tool input if it's a JSON string
      let input;
      if (toolInputStr) {
        try {
          input = JSON.parse(toolInputStr);
        } catch (_e) {
          input = toolInputStr;
        }
      }

      // Readable display name: show action for ccui_action facade
      const displayToolName =
        toolNameStr === 'mcp__claude-code-ui__ccui_action' &&
        input &&
        typeof input === 'object' &&
        typeof (input as Record<string, unknown>).action === 'string'
          ? `mcp__claude-code-ui__ccui_action(action: ${(input as Record<string, unknown>).action})`
          : toolNameStr;

      // Handle simple tool renderers that don't need the card wrapper
      if (toolNameStr === 'Read' || toolNameStr === 'read_file') {
        // Register image paths for navigation (mirrors v1-baseline behavior)
        const filePath = input?.file_path || input?.filePath;
        if (typeof filePath === 'string' && onRegisterImage) {
          onRegisterImage(filePath);
        }
        const onFileOpenForReadTool: RenderReadToolArgs[2] = onFileOpen
          ? (fp) => onFileOpen(fp)
          : undefined;
        return renderReadTool(
          { name: toolNameStr, input, output: toolResultObj },
          createDiff,
          onFileOpenForReadTool,
          undefined,
          undefined,
          autoExpandTools
        );
      }
      if (toolNameStr === 'TodoWrite') {
        return renderTodoWriteTool({ name: toolNameStr, input, output: toolResultObj }, t);
      }
      if (toolNameStr === 'TodoRead') {
        return renderTodoReadTool({ name: toolNameStr, input, output: toolResultObj }, t);
      }

      // Handle AskUserQuestion - interactive question component
      if (toolNameStr === 'AskUserQuestion') {
        // Find matching pending permission request for this tool call
        const matchingRequest = (pendingPermissionRequests || []).find(
          (req) => req.toolName === 'AskUserQuestion'
        );

        return (
          <AskUserQuestionTool
            toolInput={toolInputStr}
            toolResult={toolResultObj}
            pendingRequest={matchingRequest}
            onAnswer={onPermissionDecision}
          />
        );
      }

      // Minimize Grep and Glob tools since they happen frequently
      const isSearchTool = ['Grep', 'Glob'].includes(toolNameStr);

      if (isSearchTool) {
        return (
          <details className="group my-2">
            <summary className="list-none cursor-pointer bg-gray-50/50 dark:bg-gray-800/30 border-l-2 border-blue-400 dark:border-blue-500 pl-3 py-2 hover:bg-gray-100/50 dark:hover:bg-gray-700/30 transition-colors">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400 flex-1 min-w-0">
                  <svg
                    className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400 flex-shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                    />
                  </svg>
                  <span className="font-medium flex-shrink-0">{displayToolName}</span>
                  <span className="text-gray-400 dark:text-gray-500 flex-shrink-0">•</span>
                  {toolInputStr &&
                    (() => {
                      try {
                        const parsedInput = JSON.parse(toolInputStr);
                        return (
                          <span className="font-mono truncate flex-1 min-w-0">
                            {parsedInput.pattern && (
                              <span>
                                模式:{' '}
                                <span className="text-blue-600 dark:text-blue-400">
                                  {parsedInput.pattern}
                                </span>
                              </span>
                            )}
                            {parsedInput.path && (
                              <span className="ml-2">在: {parsedInput.path}</span>
                            )}
                          </span>
                        );
                      } catch (_e) {
                        return null;
                      }
                    })()}
                </div>
                {toolResultObj && (
                  <span className="flex-shrink-0 text-xs text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-medium transition-colors flex items-center gap-1">
                    <span>结果</span>
                    <svg
                      className="w-3 h-3 transition-transform group-open:rotate-180"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M19 9l-7 7-7-7"
                      />
                    </svg>
                  </span>
                )}
              </div>
            </summary>
            {toolResultObj && (
              <div
                className={`mt-2 ml-3 p-3 rounded-lg border text-xs ${
                  toolResultObj.isError
                    ? 'bg-red-50/50 dark:bg-red-950/20 border-red-200/60 dark:border-red-800/60'
                    : 'bg-green-50/50 dark:bg-green-950/20 border-green-200/60 dark:border-green-800/60'
                }`}
              >
                <pre className="whitespace-pre-wrap break-words font-mono text-gray-700 dark:text-gray-300 max-h-64 overflow-auto">
                  {stripAnsi(toolResultObj.content ?? '')}
                </pre>
              </div>
            )}
            {/* Media rendering — placed outside the result card */}
            {toolResultObj &&
              !toolResultObj.isError &&
              typeof toolResultObj.content === 'string' &&
              (() => {
                const baseName = toolNameStr.includes('__')
                  ? (toolNameStr.split('__').pop() ?? toolNameStr)
                  : toolNameStr;
                return (
                  <MediaRenderer
                    toolName={baseName}
                    content={toolResultObj.content}
                    onPreviewImage={onPreviewImage}
                  />
                );
              })()}
          </details>
        );
      }

      // Special case: Task/Agent tool — render with nested subagent messages
      if (toolNameStr === 'Task' || toolNameStr === 'Agent') {
        const isTaskRunning = !toolResultObj; // No result yet = still running

        // Extract fields from input for the card header and prompt display
        let taskDescription = '';
        let taskSubagentType = '';
        let taskModel = '';
        let taskPrompt = '';
        try {
          if (isRecord(input)) {
            if (typeof input.description === 'string') taskDescription = input.description;
            if (typeof input.subagent_type === 'string') taskSubagentType = input.subagent_type;
            if (typeof input.model === 'string') taskModel = input.model;
            if (typeof input.prompt === 'string') taskPrompt = input.prompt;
          }
        } catch {
          // ignore
        }

        // Build subtitle: "description - subagent_type:model"
        const subtitleParts: string[] = [];
        if (taskDescription) subtitleParts.push(taskDescription);
        if (taskSubagentType || taskModel) {
          subtitleParts.push([taskSubagentType, taskModel].filter(Boolean).join(':'));
        }
        const subtitle = subtitleParts.join(' - ');

        return (
          <div className="relative bg-gradient-to-br from-purple-50/50 to-indigo-50/50 dark:from-purple-950/20 dark:to-indigo-950/20 border border-purple-100/30 dark:border-purple-800/30 rounded-lg p-3 mb-2">
            {/* Task header */}
            <div className="relative flex items-center justify-between mb-2">
              <div className="flex items-center gap-3">
                <div className="relative w-8 h-8 bg-gradient-to-br from-purple-500 to-indigo-600 dark:from-purple-400 dark:to-indigo-500 rounded-lg flex items-center justify-center shadow-lg shadow-purple-500/20 dark:shadow-purple-400/20">
                  <svg
                    className="w-4 h-4 text-white"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
                    />
                  </svg>
                  {isTaskRunning && (
                    <div className="absolute inset-0 rounded-lg bg-purple-500 dark:bg-purple-400 animate-pulse opacity-20"></div>
                  )}
                </div>
                <div className="flex flex-col">
                  <span className="font-semibold text-gray-900 dark:text-white text-sm">
                    {displayToolName}
                  </span>
                  {subtitle && (
                    <span className="text-xs text-gray-500 dark:text-gray-400 truncate max-w-[400px]">
                      {subtitle}
                    </span>
                  )}
                </div>
              </div>
              {isTaskRunning && (
                <span className="text-xs text-purple-500 dark:text-purple-400 animate-pulse">
                  Running...
                </span>
              )}
            </div>

            {/* Prompt (collapsible) — shows only the prompt text, not the full JSON */}
            {taskPrompt && (
              <div className="relative">
                <details>
                  <summary className="cursor-pointer text-sm text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 py-1 select-none flex items-center gap-1.5">
                    <svg
                      className="w-4 h-4 transition-transform details-chevron flex-shrink-0"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M19 9l-7 7-7-7"
                      />
                    </svg>
                    Prompt ({taskPrompt.length} chars)
                  </summary>
                  <div className="mt-1 text-xs bg-gray-50 dark:bg-gray-800/50 border border-gray-200/60 dark:border-gray-700/60 p-3 rounded-lg overflow-hidden text-gray-700 dark:text-gray-300 max-h-[300px] overflow-y-auto prose prose-xs dark:prose-invert prose-pre:text-xs prose-pre:p-2 prose-code:text-xs">
                    <Markdown>{taskPrompt}</Markdown>
                  </div>
                </details>
              </div>
            )}

            {/* Fallback: show generic input if no prompt could be extracted */}
            {!taskPrompt && (
              <div className="relative">
                {renderToolContent(toolNameStr, input, toolResultObj, toolId ?? '', toolInputStr)}
              </div>
            )}

            {/* Subagent messages area */}
            {message.childMessages && message.childMessages.length > 0 && (
              <TaskSubagentMessages
                childMessages={message.childMessages}
                isRunning={isTaskRunning}
                autoExpandTools={autoExpandTools ?? false}
              />
            )}

            {/* Tool result — same style as Prompt */}
            {toolResultObj &&
              (() => {
                const resultRecord = isRecord(toolResultObj) ? toolResultObj : null;
                const resultContent = stripAnsi(
                  resultRecord && typeof resultRecord.content === 'string'
                    ? resultRecord.content
                    : String(resultRecord?.content ?? '')
                );
                if (!resultContent) return null;
                // rawContent: content block JSON if available, otherwise full result object JSON
                const rawJson =
                  resultRecord &&
                  typeof (resultRecord as Record<string, unknown>).rawContent === 'string'
                    ? ((resultRecord as Record<string, unknown>).rawContent as string)
                    : (() => {
                        try {
                          return JSON.stringify(toolResultObj, null, 2);
                        } catch {
                          return resultContent;
                        }
                      })();
                return (
                  <details>
                    <summary className="cursor-pointer text-sm text-green-700 dark:text-green-400 py-1 select-none flex items-center gap-1.5">
                      <svg
                        className="w-4 h-4 transition-transform details-chevron flex-shrink-0"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M19 9l-7 7-7-7"
                        />
                      </svg>
                      <span className="flex-1">Tool Result ({resultContent.length} chars)</span>
                      {/* Fullscreen reader button */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          openReader(resultContent, 'Tool Result');
                        }}
                        className="ml-auto p-1 rounded hover:bg-gray-200/60 dark:hover:bg-gray-700/60 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
                        title="Open in reader"
                      >
                        <svg
                          className="w-3 h-3"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                          strokeWidth={2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="15 3 21 3 21 9" />
                          <polyline points="9 21 3 21 3 15" />
                          <line x1="21" y1="3" x2="14" y2="10" />
                          <line x1="3" y1="21" x2="10" y2="14" />
                        </svg>
                      </button>
                    </summary>
                    <div className="group/result relative mt-1 text-xs bg-gray-50 dark:bg-gray-800/50 border border-gray-200/60 dark:border-gray-700/60 p-3 rounded-lg overflow-hidden text-gray-700 dark:text-gray-300 max-h-[300px] overflow-y-auto prose prose-xs dark:prose-invert prose-pre:text-xs prose-pre:p-2 prose-code:text-xs">
                      <Markdown>{resultContent}</Markdown>
                      {/* Hover copy buttons */}
                      <div className="sticky bottom-0 flex justify-end gap-1 pt-1 opacity-0 group-hover/result:opacity-100 transition-opacity">
                        <CopyButton
                          text={rawJson}
                          variant="ghost"
                          className="!p-1 text-[10px] flex items-center gap-0.5 bg-white/80 dark:bg-gray-900/80 backdrop-blur-sm rounded shadow-sm border border-gray-200/60 dark:border-gray-700/60"
                          label="JSON"
                        />
                        <CopyButton
                          text={resultContent}
                          variant="ghost"
                          className="!p-1 text-[10px] flex items-center gap-0.5 bg-white/80 dark:bg-gray-900/80 backdrop-blur-sm rounded shadow-sm border border-gray-200/60 dark:border-gray-700/60"
                          label="Markdown"
                        />
                      </div>
                    </div>
                  </details>
                );
              })()}
          </div>
        );
      }

      // Full display for other tools - keep the gradient card style
      return (
        <>
          <div className="group relative bg-gradient-to-br from-blue-50/50 to-indigo-50/50 dark:from-blue-950/20 dark:to-indigo-950/20 border border-blue-100/30 dark:border-blue-800/30 rounded-lg p-3 mb-2">
            {/* Decorative gradient overlay */}
            <div className="absolute inset-0 bg-gradient-to-br from-blue-500/3 to-indigo-500/3 dark:from-blue-400/3 dark:to-indigo-400/3 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>

            {/* Tool header with icon, name, and settings button */}
            <div className="relative flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                <div className="relative w-8 h-8 bg-gradient-to-br from-blue-500 to-indigo-600 dark:from-blue-400 dark:to-indigo-500 rounded-lg flex items-center justify-center shadow-lg shadow-blue-500/20 dark:shadow-blue-400/20">
                  <svg
                    className="w-4 h-4 text-white"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                    />
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                    />
                  </svg>
                  {/* Subtle pulse animation */}
                  <div className="absolute inset-0 rounded-lg bg-blue-500 dark:bg-blue-400 animate-pulse opacity-20"></div>
                </div>
                <div className="flex flex-col">
                  <span className="font-semibold text-gray-900 dark:text-white text-sm flex items-center">
                    {displayToolName}
                    {toolNameStr === 'Bash' && message.cwd && <BashInfoPopover cwd={message.cwd} />}
                  </span>
                </div>
              </div>
              {onShowSettings && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onShowSettings();
                  }}
                  className="p-2 rounded-lg hover:bg-white/60 dark:hover:bg-gray-800/60 transition-all duration-200 group/btn backdrop-blur-sm"
                  title={t('tools.settings')}
                >
                  <svg
                    className="w-4 h-4 text-gray-600 dark:text-gray-400 group-hover/btn:text-blue-600 dark:group-hover/btn:text-blue-400 transition-colors"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                    />
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                    />
                  </svg>
                </button>
              )}
            </div>

            {/* Tool content (Bash command, inputs, etc.) */}
            {renderToolContent(toolNameStr, input, toolResultObj, toolId ?? '', toolInputStr)}

            {/* Tool result/error card with permission suggestion */}
            {toolResultObj &&
              !shouldHideSuccessResult &&
              renderToolResultCard(toolResultObj, toolId ?? '', permissionSuggestion)}
          </div>

          {/* Knowledge ref badges — placed OUTSIDE the tool card to avoid hover overlay */}
          {(() => {
            const CATALOG_ACTIONS = new Set([
              'mem_query',
              'mem_list',
              'query_knowledge',
              'list_knowledge',
            ]);
            const REF_ACTIONS = new Set([
              'mem_get',
              'mem_reinforce',
              'get_knowledge',
              'reinforce_knowledge',
            ]);
            const SAVE_ACTIONS = new Set(['mem_save', 'save_knowledge', 'update_knowledge']);

            if (toolResultObj && onKnowledgeFeedback) {
              const ccui = extractCcuiAction(toolNameStr, toolInputStr);
              const actionName = ccui?.action ?? '';

              if (CATALOG_ACTIONS.has(actionName)) {
                const toolEntries = parseKnowledgeToolResult(toolResultObj);
                if (toolEntries.length > 0) {
                  const catalogEntries = toolEntries.map(toKnowledgeEntry);
                  return (
                    <div className="mt-2">
                      <KnowledgeInjectionCard
                        entries={catalogEntries}
                        feedbackLoading={{}}
                        onFeedback={(entryId, rating) => {
                          void onKnowledgeFeedback(entryId, rating);
                        }}
                        i18nPrefix="memory.queryCatalog"
                        forQueryKnowledge={true}
                      />
                    </div>
                  );
                }
              }

              let entries: KnowledgeToolEntry[] = [];
              let variant: 'query' | 'save' = 'query';
              if (REF_ACTIONS.has(actionName)) {
                entries = parseKnowledgeToolResult(toolResultObj);
              } else if (SAVE_ACTIONS.has(actionName)) {
                entries = parseSaveKnowledgeResult(toolResultObj, input);
                variant = 'save';
              }
              if (entries.length > 0) {
                return (
                  <KnowledgeRefBadge
                    entries={entries}
                    onFeedback={onKnowledgeFeedback}
                    variant={variant}
                  />
                );
              }
            }
            return null;
          })()}

          {/* Media rendering — placed OUTSIDE the tool card to avoid hover overlay */}
          {toolResultObj &&
            !toolResultObj.isError &&
            typeof toolResultObj.content === 'string' &&
            (() => {
              const baseName = toolNameStr.includes('__')
                ? (toolNameStr.split('__').pop() ?? toolNameStr)
                : toolNameStr;
              return (
                <MediaRenderer
                  toolName={baseName}
                  content={toolResultObj.content}
                  onPreviewImage={onPreviewImage}
                />
              );
            })()}
        </>
      );
    };

    // Handle different message types
    if (message?.type === 'user' || message?.role === 'user') {
      // User messages need flex justify-end to align to the right
      // Skip for skill content which should be full width
      const isSkillContent = message?.isSkillContent;
      const userMessage = message as React.ComponentProps<typeof UserMessage>['message'];

      // Register user images into the unified image tracking sequence
      if (onRegisterUnifiedImage && userMessage) {
        if (userMessage.images) {
          for (const img of userMessage.images) {
            onRegisterUnifiedImage({
              type: 'data-url',
              src: img.data,
              alt: img.name,
            });
          }
        }
        if (userMessage.base64Images) {
          for (let idx = 0; idx < userMessage.base64Images.length; idx++) {
            const img = userMessage.base64Images[idx];
            onRegisterUnifiedImage({
              type: 'data-url',
              src: `data:${img.mediaType};base64,${img.data}`,
              alt: `Image ${idx + 1}`,
            });
          }
        }
        // Register video frames so they appear in the unified image list for navigation
        if (userMessage.video?.frames) {
          for (const frame of userMessage.video.frames) {
            onRegisterUnifiedImage({
              type: 'data-url',
              src: frame.data.startsWith('data:')
                ? frame.data
                : `data:image/jpeg;base64,${frame.data}`,
              alt: frame.name,
            });
          }
        }
      }
      return (
        <div
          ref={messageRef}
          id={message.id ? `msg-${message.id}` : undefined}
          data-role={message.type}
          className={`chat-message ${message.type} ${isGrouped ? 'grouped' : ''} ${isSkillContent ? 'px-3 sm:px-0' : 'flex justify-end px-3 sm:px-0'}`}
        >
          <UserMessage
            message={userMessage}
            onPreviewImage={onPreviewImage}
            isGrouped={isGrouped}
            selectedProject={selectedProject}
          />
        </div>
      );
    }

    if (message?.isInteractivePrompt) {
      const interactivePromptMessage: React.ComponentProps<typeof InteractivePrompt>['message'] =
        typeof message.content === 'string'
          ? { ...message, content: message.content }
          : { ...message, content: String(message.content ?? '') };
      return <InteractivePrompt message={interactivePromptMessage} />;
    }

    if (message?.isThinking && !showThinking) {
      return null;
    }

    if (message?.isSearch) {
      const searchToolMessage: React.ComponentProps<typeof SearchTool>['message'] = {
        toolName: typeof message.toolName === 'string' ? message.toolName : undefined,
        toolInput: typeof message.toolInput === 'string' ? message.toolInput : undefined,
        toolResult: isRecord(message.toolResult)
          ? {
              isError: message.toolResult.isError === true,
              content:
                typeof message.toolResult.content === 'string'
                  ? message.toolResult.content
                  : undefined,
            }
          : undefined,
      };
      return <SearchTool message={searchToolMessage} />;
    }

    const isAssistant = message?.type === 'assistant' || message?.role === 'assistant';
    const isError = message?.isError === true;
    const isToolUse = message?.isToolUse === true;
    const isThinking = message?.isThinking === true;
    const isConsecutiveThinking = Boolean(prevMessage?.isThinking && isThinking);
    // Use message.type for CSS class to match baseline - tool results should still use 'assistant' class
    const messageType = isError ? 'error' : message?.type;

    return (
      <div
        ref={messageRef}
        id={message.id ? `msg-${message.id}` : undefined}
        data-role={message?.type}
        className={`chat-message ${messageType} ${isGrouped ? 'grouped' : ''} px-3 sm:px-0 ${isConsecutiveThinking ? '-mt-2 sm:-mt-3' : ''}`}
      >
        <div className="w-full group">
          {!isGrouped && (
            <div className="flex items-center space-x-3 mb-2">
              <div className="w-10 h-10 rounded-full flex items-center justify-center text-white text-sm flex-shrink-0 p-1">
                {isAssistant && provider === 'cursor' && <CursorLogo className="w-full h-full" />}
                {isAssistant && provider === 'codex' && <CodexLogo className="w-full h-full" />}
                {isAssistant && provider === 'opencode' && (
                  <OpencodeLogo className="w-full h-full" />
                )}
                {isAssistant &&
                  provider !== 'cursor' &&
                  provider !== 'codex' &&
                  provider !== 'opencode' && <ClaudeLogo className="w-full h-full" />}
              </div>
              <div className="flex flex-col">
                <span className="text-sm font-medium text-gray-900 dark:text-white">
                  {provider === 'cursor'
                    ? 'Cursor'
                    : provider === 'codex'
                      ? 'Codex'
                      : provider === 'opencode'
                        ? 'OpenCode'
                        : 'Claude'}
                </span>
                {model && (
                  <span className="text-xs font-normal text-gray-400 dark:text-gray-500 -mt-0.5">
                    {model}
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="w-full">
            {isError && (
              <div className="rounded-lg p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800">
                <div className="flex items-start gap-2">
                  <svg
                    className="w-5 h-5 text-red-600 dark:text-red-400 mt-0.5 flex-shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                  <div className="text-sm text-red-800 dark:text-red-200">
                    {renderMessageContent() as React.ReactNode}
                  </div>
                </div>
              </div>
            )}

            {isToolUse && message?.toolName && renderToolOutput(message)}

            {!isError &&
              !isToolUse &&
              Boolean(message?.content) &&
              (message?.isThinking ? (
                <ThinkingMessage
                  message={{ role: 'assistant', content: String(message.content ?? '') }}
                  provider={provider}
                />
              ) : (
                (renderMessageContent() as React.ReactNode)
              ))}

            {/* Timestamp and copy button - aligned right, copy button shows on hover */}
            {!isThinking && (
              <MessageTimestamp
                message={message as React.ComponentProps<typeof MessageTimestamp>['message']}
                isGrouped={isGrouped}
                CopyButton={CopyButton}
                jumpLink={extractJumpSessionId(
                  message.toolName,
                  message.toolResult,
                  message.toolInput
                )}
                turnIndex={turnIndex}
                turnReview={turnReview}
                turnReviewSubmitting={turnReviewSubmitting}
                onTurnReviewSubmit={onTurnReviewSubmit}
                onTurnReviewDelete={onTurnReviewDelete}
              />
            )}
          </div>
        </div>
      </div>
    );
  }
);

MessageComponent.displayName = 'MessageComponent';

export default MessageComponent;
