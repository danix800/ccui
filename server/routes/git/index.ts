import express, { Response } from 'express';
import repoInfoRouter from './repo-info.js';
import commitsRouter from './commits.js';
import branchesRouter from './branches.js';
import remotesRouter from './remotes.js';
import fileOpsRouter from './file-ops.js';

const router = express.Router();

// Mount all the module routers
router.use('/', repoInfoRouter);
router.use('/', commitsRouter);
router.use('/', branchesRouter);
router.use('/', remotesRouter);
router.use('/', fileOpsRouter);

export default router;