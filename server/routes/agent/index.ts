import express from 'express';

import { handleAgentRequest } from './agent-endpoint.js';
import { validateExternalApiKey } from './shared.js';

import type { RequestHandler } from 'express';

const router = express.Router();

/**
 * POST /api/agent
 *
 * Trigger an AI agent (Claude or Cursor) to work on a project.
 * Supports automatic GitHub branch and pull request creation after successful completion.
 *
 * See agent-endpoint.js for detailed documentation of parameters and behavior.
 */
router.post('/', validateExternalApiKey as RequestHandler, handleAgentRequest as RequestHandler);

export default router;
