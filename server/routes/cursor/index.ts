import express from 'express';

import {
  getConfig,
  updateConfig,
  getMcpConfig,
  addMcpServer,
  removeMcpServer,
  addMcpServerJson,
} from './config.js';
import { getSessions, getSession } from './sessions.js';

const router = express.Router();

// Configuration routes
router.get('/config', getConfig);
router.post('/config', updateConfig);

// MCP configuration routes
router.get('/mcp', getMcpConfig);
router.post('/mcp/add', addMcpServer);
router.delete('/mcp/:name', removeMcpServer);
router.post('/mcp/add-json', addMcpServerJson);

// Session routes
router.get('/sessions', getSessions);
router.get('/sessions/:sessionId', getSession);

export default router;
