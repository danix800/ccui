import express, { Response } from 'express';
import serversRouter from './servers.js';
import configRouter from './config.js';

const router = express.Router();

// Mount all sub-routers
router.use('/', serversRouter);
router.use('/', configRouter);

export default router;