import express from 'express';

import branchesRouter from '@server/routes/git/branches';
import commitsRouter from '@server/routes/git/commits';
import fileOpsRouter from '@server/routes/git/file-ops';
import remotesRouter from '@server/routes/git/remotes';
import repoInfoRouter from '@server/routes/git/repo-info';

const router = express.Router();

// Mount all the module routers
router.use('/', repoInfoRouter);
router.use('/', commitsRouter);
router.use('/', branchesRouter);
router.use('/', remotesRouter);
router.use('/', fileOpsRouter);

export default router;
