/**
 * Git Routes - Main Entry Point
 *
 * This file serves as a thin re-export hub for all git-related routes.
 * The actual route implementations have been split into focused modules:
 *
 * - repo-info.js: Repository status, diff, and file information endpoints
 * - commits.js: Commit operations and history endpoints
 * - branches.js: Branch management endpoints
 * - remotes.js: Remote repository operations (fetch, pull, push, publish)
 * - file-ops.js: File operations (discard, delete untracked)
 * - shared.js: Common utilities and helper functions
 *
 * All endpoints maintain backward compatibility via re-exports.
 */
import gitRouter from '@server/routes/git/index';

export default gitRouter;
