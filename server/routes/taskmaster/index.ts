/**
 * TASKMASTER ROUTES INDEX
 * =======================
 *
 * Re-export hub for all TaskMaster route modules
 * Maintains backward compatibility with original task-routes.js
 */

import express from 'express';

import analysisRouter from '@server/routes/taskmaster/analysis';
import stepsRouter from '@server/routes/taskmaster/steps';
import tasksRouter from '@server/routes/taskmaster/tasks';

const router = express.Router();

// Mount task-related routes (main endpoints)
router.use('/', tasksRouter);

// Mount step management routes (future functionality)
router.use('/steps', stepsRouter);

// Mount analysis routes (future functionality)
router.use('/analysis', analysisRouter);

export default router;
