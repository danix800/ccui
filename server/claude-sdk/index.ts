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
} from './core.js';

// Tool execution and permission handling
export {
  isAIMasterSession,
  getAIMasterOrchestrationTools,
  createCanUseToolCallback,
  type CanUseToolCallbackParams,
  type CanUseToolResult,
  type PermissionDecision,
} from './tool-executor.js';

// Message processing loops
export {
  runPersistentMessageLoop,
  runRegularMessageLoop,
  handleQueryCompletion,
  handleQueryError,
  type MessageLoopParams,
  type PersistentMessageLoopParams,
  type MessageLoopResult,
  type QueryCompletionParams,
  type QueryErrorParams,
} from './message-loop.js';

// Stream handling and query creation
export {
  createRegularQuery,
  createPersistentQuerySession,
  sendCompletionEvent,
  sendErrorEvent,
  type ImageContentBlock,
  type CreateRegularQueryParams,
  type CreatePersistentQuerySessionParams,
  type PersistentQueryResult,
  type CompletionEventParams,
  type ErrorEventParams,
} from './stream-handler.js';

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
  getAllSessions,
  isClaudeSDKSessionActive,
  getActiveClaudeSDKSessions,
  type SessionData,
  type ActiveSessionInfo,
} from './session-management.js';

// Persistent queries for browser MCPs
export {
  getPersistentQuery,
  createPersistentQuery,
  resetQueryTimeout,
  closePersistentQuery,
  closeAllPersistentQueries,
  getPersistentQueryStats,
  type PersistentQueryWrapper,
  type PersistentQueryStats,
} from './persistent-queries.js';

// Permission approval system
export {
  waitForToolApproval,
  resolveToolApproval,
  generateFileRequestId,
  writePendingPermission,
  waitForFileDecision,
  waitForFileBasedApproval,
  matchesToolPermission,
  type WaitForApprovalOptions,
  type ApprovalDecision,
  type FileDecision,
  type FilePermissionRequest,
} from './permission-approval.js';

// Message handling and transformation
export {
  textToSDKUserMessage,
  transformMessage,
  extractTokenBudget,
  type SDKUserMessage,
  type TokenBudget,
  type ModelUsageData,
  type ResultMessage,
} from './message-handling.js';

// MCP configuration
export {
  hasBrowserMCP,
  getClaudeCodeUIMcpConfig,
  loadMcpConfig,
  type MCPServerConfig,
  type MCPServers,
  type ClaudeConfig,
  type ProjectMCPConfig,
} from './mcp-config.js';

// Image handling
export {
  handleImages,
  cleanupTempFiles,
  type ImageData,
  type ImageResult,
} from './image-handling.js';

// Utilities
export { Pushable, getProjectHash, getProjectStoragePath, createRequestId } from './utilities.js';
