// Re-export from modular components for backward compatibility
import router, { WORKSPACES_ROOT, validateWorkspacePath } from './projects-routes/index.js';

// Re-export utilities
export { WORKSPACES_ROOT, validateWorkspacePath };

export default router;
