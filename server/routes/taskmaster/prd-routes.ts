/**
 * TASKMASTER PRD ROUTES
 * =====================
 *
 * Routes for managing Product Requirements Documents (PRDs)
 */

import fs, { promises as fsPromises } from 'fs';
import path from 'path';

import express from 'express';

import { extractProjectDirectory } from '@server/projects';
import { executeTaskMasterCommand } from '@server/routes/taskmaster/cli-utils';
import { createLogger } from '@server/utils/logger';
import { broadcastTaskMasterTasksUpdate } from '@server/utils/taskmaster-websocket';

import type { Request, Response } from 'express';

const log = createLogger(import.meta.url);
const router = express.Router();

// interface PrdFile {
//   name: string;
//   path: string;
//   size: number;
//   modified: string;
//   created: string;
// }

// interface PrdRequest {
//   fileName: string;
//   content: string;
// }

// interface ParsePrdRequest {
//   fileName?: string;
//   numTasks?: number;
//   append?: boolean;
// }

/**
 * GET /api/taskmaster/prd/:projectName
 * List all PRD files in the project's .taskmaster/docs directory
 */
router.get('/:projectName', async (req: Request, res: Response): Promise<void> => {
  try {
    const { projectName } = req.params;

    // Get project path
    let projectPath;
    try {
      projectPath = await extractProjectDirectory(projectName);
    } catch (_error) {
      res.status(404).json({
        error: 'Project not found',
        message: `Project "${projectName}" does not exist`,
      });
      return;
    }

    const docsPath = path.join(projectPath, '.taskmaster', 'docs');

    // Check if docs directory exists
    try {
      await fsPromises.access(docsPath, fs.constants.R_OK);
    } catch (_error) {
      res.json({
        projectName,
        prdFiles: [],
        message: 'No .taskmaster/docs directory found',
      });
      return;
    }

    // Read directory and filter for PRD files
    try {
      const files = await fsPromises.readdir(docsPath);
      const prdFiles = [];

      for (const file of files) {
        const filePath = path.join(docsPath, file);
        const stats = await fsPromises.stat(filePath);

        if (stats.isFile() && (file.endsWith('.txt') || file.endsWith('.md'))) {
          prdFiles.push({
            name: file,
            path: path.relative(projectPath, filePath),
            size: stats.size,
            modified: stats.mtime.toISOString(),
            created: stats.birthtime.toISOString(),
          });
        }
      }

      res.json({
        projectName,
        projectPath,
        prdFiles: prdFiles.sort(
          (a, b) => new Date(b.modified).getTime() - new Date(a.modified).getTime()
        ),
        timestamp: new Date().toISOString(),
      });
    } catch (readError) {
      log.error('failed to read docs directory', { err: readError });
      res.status(500).json({
        error: 'Failed to read PRD files',
        message: readError instanceof Error ? readError.message : 'Unknown error',
      });
      return;
    }
  } catch (error) {
    log.error('PRD list error', { err: error });
    res.status(500).json({
      error: 'Failed to list PRD files',
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * POST /api/taskmaster/prd/:projectName
 * Create or update a PRD file in the project's .taskmaster/docs directory
 */
router.post('/:projectName', async (req: Request, res: Response): Promise<void> => {
  try {
    const { projectName } = req.params;
    const { fileName, content } = req.body;

    if (!fileName || !content) {
      res.status(400).json({
        error: 'Missing required fields',
        message: 'fileName and content are required',
      });
      return;
    }

    // Validate filename
    if (!fileName.match(/^[\w\-. ]+\.(txt|md)$/)) {
      res.status(400).json({
        error: 'Invalid filename',
        message:
          'Filename must end with .txt or .md and contain only alphanumeric characters, spaces, dots, and dashes',
      });
      return;
    }

    // Get project path
    let projectPath;
    try {
      projectPath = await extractProjectDirectory(projectName);
    } catch (_error) {
      res.status(404).json({
        error: 'Project not found',
        message: `Project "${projectName}" does not exist`,
      });
      return;
    }

    const docsPath = path.join(projectPath, '.taskmaster', 'docs');
    const filePath = path.join(docsPath, fileName);

    // Ensure docs directory exists
    try {
      await fsPromises.mkdir(docsPath, { recursive: true });
    } catch (_error) {
      log.error('failed to create docs directory', { err: _error });
      res.status(500).json({
        error: 'Failed to create directory',
        message: _error instanceof Error ? _error.message : 'Unknown error',
      });
      return;
    }

    // Write the PRD file
    try {
      await fsPromises.writeFile(filePath, content, 'utf8');

      // Get file stats
      const stats = await fsPromises.stat(filePath);

      res.json({
        projectName,
        projectPath,
        fileName,
        filePath: path.relative(projectPath, filePath),
        size: stats.size,
        created: stats.birthtime.toISOString(),
        modified: stats.mtime.toISOString(),
        message: 'PRD file saved successfully',
        timestamp: new Date().toISOString(),
      });
    } catch (writeError) {
      log.error('failed to write PRD file', { err: writeError });
      res.status(500).json({
        error: 'Failed to write PRD file',
        message: writeError instanceof Error ? writeError.message : 'Unknown error',
      });
      return;
    }
  } catch (error) {
    log.error('PRD create/update error', { err: error });
    res.status(500).json({
      error: 'Failed to create/update PRD file',
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * GET /api/taskmaster/prd/:projectName/:fileName
 * Get content of a specific PRD file
 */
router.get('/:projectName/:fileName', async (req: Request, res: Response): Promise<void> => {
  try {
    const { projectName, fileName } = req.params;

    // Get project path
    let projectPath;
    try {
      projectPath = await extractProjectDirectory(projectName);
    } catch (_error) {
      res.status(404).json({
        error: 'Project not found',
        message: `Project "${projectName}" does not exist`,
      });
      return;
    }

    const filePath = path.join(projectPath, '.taskmaster', 'docs', fileName);

    // Check if file exists
    try {
      await fsPromises.access(filePath, fs.constants.R_OK);
    } catch (_error) {
      res.status(404).json({
        error: 'PRD file not found',
        message: `File "${fileName}" does not exist`,
      });
      return;
    }

    // Read file content
    try {
      const content = await fsPromises.readFile(filePath, 'utf8');
      const stats = await fsPromises.stat(filePath);

      res.json({
        projectName,
        projectPath,
        fileName,
        filePath: path.relative(projectPath, filePath),
        content,
        size: stats.size,
        created: stats.birthtime.toISOString(),
        modified: stats.mtime.toISOString(),
        timestamp: new Date().toISOString(),
      });
    } catch (readError) {
      log.error('failed to read PRD file', { err: readError });
      res.status(500).json({
        error: 'Failed to read PRD file',
        message: readError instanceof Error ? readError.message : 'Unknown error',
      });
      return;
    }
  } catch (error) {
    log.error('PRD read error', { err: error });
    res.status(500).json({
      error: 'Failed to read PRD file',
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * DELETE /api/taskmaster/prd/:projectName/:fileName
 * Delete a specific PRD file
 */
router.delete('/:projectName/:fileName', async (req: Request, res: Response): Promise<void> => {
  try {
    const { projectName, fileName } = req.params;

    // Get project path
    let projectPath;
    try {
      projectPath = await extractProjectDirectory(projectName);
    } catch (_error) {
      res.status(404).json({
        error: 'Project not found',
        message: `Project "${projectName}" does not exist`,
      });
      return;
    }

    const filePath = path.join(projectPath, '.taskmaster', 'docs', fileName);

    // Check if file exists
    try {
      await fsPromises.access(filePath, fs.constants.F_OK);
    } catch (_error) {
      res.status(404).json({
        error: 'PRD file not found',
        message: `File "${fileName}" does not exist`,
      });
      return;
    }

    // Delete the file
    try {
      await fsPromises.unlink(filePath);

      res.json({
        projectName,
        projectPath,
        fileName,
        message: 'PRD file deleted successfully',
        timestamp: new Date().toISOString(),
      });
    } catch (deleteError) {
      log.error('failed to delete PRD file', { err: deleteError });
      res.status(500).json({
        error: 'Failed to delete PRD file',
        message: deleteError instanceof Error ? deleteError.message : 'Unknown error',
      });
      return;
    }
  } catch (error) {
    log.error('PRD delete error', { err: error });
    res.status(500).json({
      error: 'Failed to delete PRD file',
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * POST /api/taskmaster/parse-prd/:projectName
 * Parse a PRD file to generate tasks
 */
router.post('/parse-prd/:projectName', async (req: Request, res: Response): Promise<void> => {
  try {
    const { projectName } = req.params;
    const { fileName = 'prd.txt', numTasks, append = false } = req.body;

    // Get project path
    let projectPath;
    try {
      projectPath = await extractProjectDirectory(projectName);
    } catch (_error) {
      res.status(404).json({
        error: 'Project not found',
        message: `Project "${projectName}" does not exist`,
      });
      return;
    }

    const prdPath = path.join(projectPath, '.taskmaster', 'docs', fileName);

    // Check if PRD file exists
    try {
      await fsPromises.access(prdPath, fs.constants.F_OK);
    } catch (_error) {
      res.status(404).json({
        error: 'PRD file not found',
        message: `File "${fileName}" does not exist in .taskmaster/docs/`,
      });
      return;
    }

    // Build the command args
    const args = ['task-master-ai', 'parse-prd', prdPath];

    if (numTasks) {
      args.push('--num-tasks', numTasks.toString());
    }

    if (append) {
      args.push('--append');
    }

    args.push('--research'); // Use research for better PRD parsing

    // Run task-master parse-prd command
    try {
      const result = await executeTaskMasterCommand(args, projectPath);

      if (result.code === 0) {
        // Broadcast task update via WebSocket
        if (req.app.locals.wss) {
          broadcastTaskMasterTasksUpdate(
            req.app.locals.wss,
            projectName,
            null // No specific task data for PRD parse
          );
        }

        res.json({
          projectName,
          projectPath,
          prdFile: fileName,
          message: 'PRD parsed and tasks generated successfully',
          output: result.stdout,
          timestamp: new Date().toISOString(),
        });
      } else {
        log.error('parse PRD failed', { stderr: result.stderr });
        res.status(500).json({
          error: 'Failed to parse PRD',
          message: result.stderr || result.stdout,
          code: result.code,
        });
      }
    } catch (error) {
      log.error('parse PRD command error', { err: error });
      res.status(500).json({
        error: 'Failed to execute parse PRD command',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  } catch (error) {
    log.error('parse PRD error', { err: error });
    res.status(500).json({
      error: 'Failed to parse PRD',
      message: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

export default router;
