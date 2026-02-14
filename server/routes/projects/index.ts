import * as express from 'express';

import cloneRouter from './clone.js';
import workspaceRouter from './workspace.js';

// Re-export utilities for backward compatibility
export { WORKSPACES_ROOT, validateWorkspacePath } from './utils.js';

const router: express.Router = express.Router();

// Mount sub-routers
router.use('/', workspaceRouter);
router.use('/', cloneRouter);

export default router;
