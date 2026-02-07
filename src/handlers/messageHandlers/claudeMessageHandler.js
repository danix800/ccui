/**
 * Claude message handlers dispatcher
 * Routes claude-* message types to their respective handlers
 */

// Import individual handlers
import { handleClaudeResponse } from './claude/responseHandler';
import { handleClaudeOutput } from './claude/outputHandler';
import { handleClaudeInteractivePrompt } from './claude/interactivePromptHandler';
import { handleClaudePermissionRequest } from './claude/permissionRequestHandler';
import {
  handleClaudePermissionApproved,
  handleClaudePermissionDenied,
  handleClaudePermissionTimeoutFallback,
  handleClaudePermissionCancelled
} from './claude/permissionResponseHandlers';
import { handleClaudeError } from './claude/errorHandler';
import { handleClaudeComplete } from './claude/completeHandler';
import { handleClaudeStatus } from './claude/statusHandler';

/**
 * Main dispatcher for all claude message types
 * @param {Object} latestMessage - The WebSocket message
 * @param {Object} deps - Dependencies object containing all required handlers and state
 */
export function handleClaudeMessages(latestMessage, deps) {
  const messageData = latestMessage.data;
  const isSystemInitForView = latestMessage.isSystemInit && latestMessage.viewSessionId === deps.activeViewSessionId;

  // Dispatch to appropriate handler based on message type
  switch (latestMessage.type) {
    case 'claude-response':
      handleClaudeResponse(latestMessage, messageData, isSystemInitForView, deps);
      break;

    case 'claude-output':
      handleClaudeOutput(latestMessage, deps);
      break;

    case 'claude-interactive-prompt':
      handleClaudeInteractivePrompt(latestMessage, deps);
      break;

    case 'claude-permission-request':
      handleClaudePermissionRequest(latestMessage, deps);
      break;

    case 'claude-permission-approved':
      handleClaudePermissionApproved(latestMessage, deps);
      break;

    case 'claude-permission-denied':
      handleClaudePermissionDenied(latestMessage, deps);
      break;

    case 'claude-permission-timeout-fallback':
      handleClaudePermissionTimeoutFallback(latestMessage, deps);
      break;

    case 'claude-permission-cancelled':
      handleClaudePermissionCancelled(latestMessage, deps);
      break;

    case 'claude-error':
      handleClaudeError(latestMessage, deps);
      break;

    case 'claude-complete':
      handleClaudeComplete(latestMessage, deps);
      break;

    case 'claude-status':
      handleClaudeStatus(latestMessage, deps);
      break;

    default:
      console.warn('Unknown claude message type:', latestMessage.type);
  }
}

