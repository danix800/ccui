import express from 'express';

import branchesRouter from './branches.js';
import commitsRouter from './commits.js';
import fileOpsRouter from './file-ops.js';
import remotesRouter from './remotes.js';
import repoInfoRouter from './repo-info.js';

const router = express.Router();

// Mount all the module routers
router.use('/', repoInfoRouter);
router.use('/', commitsRouter);
router.use('/', branchesRouter);
router.use('/', remotesRouter);
router.use('/', fileOpsRouter);

export default router;
