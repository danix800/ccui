/**
 * Re-export hub for all Claude SDK modules
 * This file maintains the original interface of claude-sdk.js while providing modular organization
 */

// Core functionality
export {
  mapCliOptionsToSDK,
  queryClaudeSDK,
  abortClaudeSDKSession
} from './core.js';

// Tool execution and permission handling
export {
  isAIMasterSession,
  getAIMasterOrchestrationTools,
  createCanUseToolCallback
} from './tool-executor.js';

// Message processing loops
export {
  runPersistentMessageLoop,
  runRegularMessageLoop,
  handleQueryCompletion,
  handleQueryError
} from './message-loop.js';

// Stream handling and query creation
export {
  createRegularQuery,
  createPersistentQuerySession,
  sendCompletionEvent,
  sendErrorEvent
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
  getActiveClaudeSDKSessions
} from './session-management.js';

// Persistent queries for browser MCPs
export {
  getPersistentQuery,
  createPersistentQuery,
  resetQueryTimeout,
  closePersistentQuery,
  closeAllPersistentQueries,
  getPersistentQueryStats
} from './persistent-queries.js';

// Permission approval system
export {
  waitForToolApproval,
  resolveToolApproval,
  generateFileRequestId,
  writePendingPermission,
  waitForFileDecision,
  waitForFileBasedApproval,
  matchesToolPermission
} from './permission-approval.js';

// Message handling and transformation
export {
  textToSDKUserMessage,
  transformMessage,
  extractTokenBudget
} from './message-handling.js';

// MCP configuration
export {
  hasBrowserMCP,
  getClaudeCodeUIMcpConfig,
  loadMcpConfig
} from './mcp-config.js';

// Image handling
export {
  handleImages,
  cleanupTempFiles
} from './image-handling.js';

// Utilities
export {
  Pushable,
  getProjectHash,
  getProjectStoragePath,
  createRequestId
} from './utilities.js';