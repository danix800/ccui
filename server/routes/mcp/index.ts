import * as express from 'express';

import configRouter from '@server/routes/mcp/config';
import serversRouter from '@server/routes/mcp/servers';

const router = express.Router();

// Mount all sub-routers
router.use('/', serversRouter);
router.use('/', configRouter);

export default router;
