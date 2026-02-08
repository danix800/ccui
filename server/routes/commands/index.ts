import express, { Response } from 'express';
import fileCommands from './file-commands.js';
import claudeCommands from './claude-commands.js';
import systemCommands from './system-commands.js';

// Re-export utilities and constants for backward compatibility
export { scanCommandsDirectory } from './file-commands.js';
export { builtInCommands, builtInHandlers } from './claude-commands.js';

const router = express.Router();

// Mount all command route modules
router.use(fileCommands);
router.use(claudeCommands);
router.use(systemCommands);

export default router;