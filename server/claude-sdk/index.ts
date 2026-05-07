/**
 * Re-export hub for all Claude SDK modules
 * This file maintains the original interface of claude-sdk.js while providing modular organization
 */

// Core functionality
export {
  mapCliOptionsToSDK,
  queryClaudeSDK,
  abortClaudeSDKSession,
  type ClaudeOptions,
  type SDKOptions,
  type ToolSettings,
  type PermissionPolicy,
  type MessageWriter,
} from '@server/claude-sdk/core';

// Tool execution and permission handling
export {
  isAIMasterSession,
  getAIMasterOrchestrationTools,
  getHarnessTools,
  createCanUseToolCallback,
  type CanUseToolCallbackParams,
  type CanUseToolResult,
  type PermissionDecision,
} from '@server/claude-sdk/tool-executor';

// Message processing loops
export {
  runPersistentMessageLoop,
  handleQueryCompletion,
  handleQueryError,
  cleanupSessionTokens,
  type MessageLoopParams,
  type PersistentMessageLoopParams,
  type MessageLoopResult,
  type QueryCompletionParams,
  type QueryErrorParams,
} from '@server/claude-sdk/message-loop';

// Stream handling and query creation
export {
  createPersistentQuerySession,
  sendCompletionEvent,
  sendErrorEvent,
  type ImageContentBlock,
  type CreatePersistentQuerySessionParams,
  type PersistentQueryResult,
  type CompletionEventParams,
  type ErrorEventParams,
} from '@server/claude-sdk/stream-handler';

// Session management
export {
  addSession,
  updateSessionStatus,
  removeSession,
  scheduleSessionRemoval,
  acknowledgeSessionCompletion,
  getSession,
  setSessionSummary,
  getSessionPermissionPolicy,
  getSessionInput,
  getAllSessions,
  isClaudeSDKSessionActive,
  getActiveClaudeSDKSessions,
  type SessionData,
  type ActiveSessionInfo,
} from '@server/claude-sdk/session-management';

// Persistent queries for persistent sessions
export {
  getPersistentQuery,
  createPersistentQuery,
  resetQueryTimeout,
  closePersistentQuery,
  closeAllPersistentQueries,
  getPersistentQueryStats,
  type PersistentQueryWrapper,
  type PersistentQueryStats,
} from '@server/claude-sdk/persistent-queries';

// Permission approval system
export {
  waitForToolApproval,
  resolveToolApproval,
  registerPendingRequest,
  getPendingPermissionRequests,
  generateFileRequestId,
  writePendingPermission,
  waitForFileDecision,
  waitForFileBasedApproval,
  matchesToolPermission,
  type WaitForApprovalOptions,
  type ApprovalDecision,
  type FileDecision,
  type FilePermissionRequest,
  type PendingRequestMeta,
} from '@server/claude-sdk/permission-approval';

// Message handling and transformation
export {
  textToSDKUserMessage,
  transformMessage,
  extractTokenBudget,
  type SDKUserMessage,
  type TokenBudget,
  type TokenBudgetDetail,
  type ModelUsageData,
  type ResultMessage,
} from '@server/claude-sdk/message-handling';

// MCP configuration
export {
  hasBrowserMCP,
  getClaudeCodeUIMcpConfig,
  loadMcpConfig,
  type MCPServerConfig,
  type MCPServers,
  type ClaudeConfig,
  type ProjectMCPConfig,
} from '@server/claude-sdk/mcp-config';

// Image handling
export {
  handleImages,
  cleanupTempFiles,
  type ImageData,
  type ImageResult,
} from '@server/claude-sdk/image-handling';

// Utilities
export {
  Pushable,
  getProjectHash,
  getProjectStoragePath,
  createRequestId,
} from '@server/claude-sdk/utilities';
