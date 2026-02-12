/**
 * TASKMASTER ROUTES INDEX
 * =======================
 *
 * Re-export hub for all TaskMaster route modules
 * Maintains backward compatibility with original task-routes.js
 */

import express from 'express';

import analysisRouter from './analysis.js';
import stepsRouter from './steps.js';
import tasksRouter from './tasks.js';

const router = express.Router();

// Mount task-related routes (main endpoints)
router.use('/', tasksRouter);

// Mount step management routes (future functionality)
router.use('/steps', stepsRouter);

// Mount analysis routes (future functionality)
router.use('/analysis', analysisRouter);

export default router;
