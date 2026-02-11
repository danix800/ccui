import * as express from 'express';
import workspaceRouter from './workspace.js';
import cloneRouter from './clone.js';

// Re-export utilities for backward compatibility
export { WORKSPACES_ROOT, validateWorkspacePath } from './utils.js';

const router: express.Router = express.Router();

// Mount sub-routers
router.use('/', workspaceRouter);
router.use('/', cloneRouter);

export default router;
