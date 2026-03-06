import express from 'express';

import claudeCommands from '@server/routes/commands/claude-commands';
import fileCommands from '@server/routes/commands/file-commands';
import systemCommands from '@server/routes/commands/system-commands';

// Re-export utilities and constants for backward compatibility
export { scanCommandsDirectory } from '@server/routes/commands/file-commands';
export { builtInCommands, builtInHandlers } from '@server/routes/commands/claude-commands';

const router = express.Router();

// Mount all command route modules
router.use(fileCommands);
router.use(claudeCommands);
router.use(systemCommands);

export default router;
