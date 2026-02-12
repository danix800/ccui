import * as express from 'express';

import configRouter from './config.js';
import serversRouter from './servers.js';

const router = express.Router();

// Mount all sub-routers
router.use('/', serversRouter);
router.use('/', configRouter);

export default router;
