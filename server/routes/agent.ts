/**
 * Agent Routes - Re-export hub for modular agent functionality
 *
 * This file serves as a thin re-export layer that imports the modular
 * agent route implementation from the ./agent/ directory.
 *
 * The actual implementation has been split into focused modules:
 * - ./agent/index.js - Main Express router setup
 * - ./agent/agent-endpoint.js - Main POST /api/agent endpoint logic
 * - ./agent/github-ops.js - GitHub operations (clone, branch, PR creation)
 * - ./agent/shared.js - Authentication middleware and utilities
 * - ./agent/stream-handlers.js - SSE and response collection classes
 */

export { default } from '@server/routes/agent/index';
