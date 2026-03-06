import * as express from 'express';

import cloneRouter from '@server/routes/projects/clone';
import workspaceRouter from '@server/routes/projects/workspace';

// Re-export utilities for backward compatibility
export { WORKSPACES_ROOT, validateWorkspacePath } from '@server/routes/projects/utils';

const router: express.Router = express.Router();

// Mount sub-routers
router.use('/', workspaceRouter);
router.use('/', cloneRouter);

export default router;
