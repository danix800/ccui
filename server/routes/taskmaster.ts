/**
 * TASKMASTER API ROUTES
 * ====================
 *
 * This module provides API endpoints for TaskMaster integration including:
 * - .taskmaster folder detection in project directories
 * - MCP server configuration detection
 * - TaskMaster state and metadata management
 */

import express, { Request, Response, NextFunction } from 'express';
import { extractProjectDirectory, getProjects } from '../projects.js';
import { detectTaskMasterMCPServer } from '../utils/mcp-detector.js';
import { checkTaskMasterInstallation, detectTaskMasterFolder } from './taskmaster/detection.js';

// Import sub-routers
import prdRoutes from './taskmaster/prd-routes.js';
import taskRoutes from './taskmaster/index.js';
import templateRoutes from './taskmaster/template-routes.js';

const router = express.Router();

interface InitializeRequestBody {
  rules?: string[];
}

interface Project {
  name: string;
  displayName?: string;
  fullPath?: string;
}

interface DetectionResult {
  projectName: string;
  displayName?: string;
  projectPath: string;
  status: string;
  taskmaster?: any;
  mcp?: any;
  error?: string;
}

// API Routes

/**
 * GET /api/taskmaster/installation-status
 * Check if TaskMaster CLI is installed on the system
 */
router.get('/installation-status', async (req: Request, res: Response): Promise<void> => {
    try {
        const installationStatus = await checkTaskMasterInstallation();

        // Also check for MCP server configuration
        const mcpStatus = await detectTaskMasterMCPServer();

        res.json({
            success: true,
            installation: installationStatus,
            mcpServer: mcpStatus,
            isReady: installationStatus.isInstalled && mcpStatus.hasMCPServer
        });
    } catch (error: any) {
        console.error('Error checking TaskMaster installation:', error);
        res.status(500).json({
            success: false,
            error: 'Failed to check TaskMaster installation status',
            installation: {
                isInstalled: false,
                reason: `Server error: ${error.message}`
            },
            mcpServer: {
                hasMCPServer: false,
                reason: `Server error: ${error.message}`
            },
            isReady: false
        });
    }
});

/**
 * GET /api/taskmaster/detect/:projectName
 * Detect TaskMaster configuration for a specific project
 */
router.get('/detect/:projectName', async (req: Request<{ projectName: string }>, res: Response): Promise<void> => {
    try {
        const { projectName } = req.params;

        // Use the existing extractProjectDirectory function to get actual project path
        let projectPath: string;
        try {
            projectPath = await extractProjectDirectory(projectName);
        } catch (error: any) {
            console.error('Error extracting project directory:', error);
            res.status(404).json({
                error: 'Project path not found',
                projectName,
                message: error.message
            });
            return;
        }

        // Verify the project path exists
        try {
            const fs = await import('fs');
            await fs.promises.access(projectPath, fs.constants.R_OK);
        } catch (error: any) {
            res.status(404).json({
                error: 'Project path not accessible',
                projectPath,
                projectName,
                message: error.message
            });
            return;
        }

        // Run detection in parallel
        const [taskMasterResult, mcpResult] = await Promise.all([
            detectTaskMasterFolder(projectPath),
            detectTaskMasterMCPServer()
        ]);

        // Determine overall status
        let status = 'not-configured';
        if (taskMasterResult.hasTaskmaster && taskMasterResult.hasEssentialFiles) {
            if (mcpResult.hasMCPServer && mcpResult.isConfigured) {
                status = 'fully-configured';
            } else {
                status = 'taskmaster-only';
            }
        } else if (mcpResult.hasMCPServer && mcpResult.isConfigured) {
            status = 'mcp-only';
        }

        const responseData = {
            projectName,
            projectPath,
            status,
            taskmaster: taskMasterResult,
            mcp: mcpResult,
            timestamp: new Date().toISOString()
        };

        res.json(responseData);

    } catch (error: any) {
        console.error('TaskMaster detection error:', error);
        res.status(500).json({
            error: 'Failed to detect TaskMaster configuration',
            message: error.message
        });
    }
});

/**
 * GET /api/taskmaster/detect-all
 * Detect TaskMaster configuration for all known projects
 * This endpoint works with the existing projects system
 */
router.get('/detect-all', async (req: Request, res: Response): Promise<void> => {
    try {
        const projects: Project[] = await getProjects();

        // Run detection for all projects in parallel
        const detectionPromises = projects.map(async (project): Promise<DetectionResult> => {
            try {
                // Use the project's fullPath if available, otherwise extract the directory
                let projectPath: string;
                if (project.fullPath) {
                    projectPath = project.fullPath;
                } else {
                    try {
                        projectPath = await extractProjectDirectory(project.name);
                    } catch (error: any) {
                        throw new Error(`Failed to extract project directory: ${error.message}`);
                    }
                }

                const [taskMasterResult, mcpResult] = await Promise.all([
                    detectTaskMasterFolder(projectPath),
                    detectTaskMasterMCPServer()
                ]);

                // Determine status
                let status = 'not-configured';
                if (taskMasterResult.hasTaskmaster && taskMasterResult.hasEssentialFiles) {
                    if (mcpResult.hasMCPServer && mcpResult.isConfigured) {
                        status = 'fully-configured';
                    } else {
                        status = 'taskmaster-only';
                    }
                } else if (mcpResult.hasMCPServer && mcpResult.isConfigured) {
                    status = 'mcp-only';
                }

                return {
                    projectName: project.name,
                    displayName: project.displayName,
                    projectPath,
                    status,
                    taskmaster: taskMasterResult,
                    mcp: mcpResult
                };
            } catch (error: any) {
                return {
                    projectName: project.name,
                    displayName: project.displayName,
                    projectPath: '',
                    status: 'error',
                    error: error.message
                };
            }
        });

        const results = await Promise.all(detectionPromises);

        res.json({
            projects: results,
            summary: {
                total: results.length,
                fullyConfigured: results.filter(p => p.status === 'fully-configured').length,
                taskmasterOnly: results.filter(p => p.status === 'taskmaster-only').length,
                mcpOnly: results.filter(p => p.status === 'mcp-only').length,
                notConfigured: results.filter(p => p.status === 'not-configured').length,
                errors: results.filter(p => p.status === 'error').length
            },
            timestamp: new Date().toISOString()
        });

    } catch (error: any) {
        console.error('Bulk TaskMaster detection error:', error);
        res.status(500).json({
            error: 'Failed to detect TaskMaster configuration for projects',
            message: error.message
        });
    }
});

/**
 * POST /api/taskmaster/initialize/:projectName
 * Initialize TaskMaster in a project (placeholder for future CLI integration)
 */
router.post('/initialize/:projectName', async (req: Request<{ projectName: string }, {}, InitializeRequestBody>, res: Response): Promise<void> => {
    try {
        const { projectName } = req.params;
        const { rules } = req.body; // Optional rule profiles

        // This will be implemented in a later subtask with CLI integration
        res.status(501).json({
            error: 'TaskMaster initialization not yet implemented',
            message: 'This endpoint will execute task-master init via CLI in a future update',
            projectName,
            rules
        });

    } catch (error: any) {
        console.error('TaskMaster initialization error:', error);
        res.status(500).json({
            error: 'Failed to initialize TaskMaster',
            message: error.message
        });
    }
});

// Mount sub-routers
router.use('/prd', prdRoutes);
router.use('/tasks', taskRoutes);
router.use('/prd-templates', templateRoutes);
router.use('/apply-template', templateRoutes);

// Re-map old routes to new structure for backward compatibility
router.get('/next/:projectName', (req: Request, res: Response, next: NextFunction) => {
    req.url = `/tasks/next/${req.params.projectName}`;
    taskRoutes(req, res, next);
});

router.post('/init/:projectName', (req: Request, res: Response, next: NextFunction) => {
    req.url = `/tasks/init/${req.params.projectName}`;
    taskRoutes(req, res, next);
});

router.post('/add-task/:projectName', (req: Request, res: Response, next: NextFunction) => {
    req.url = `/tasks/add/${req.params.projectName}`;
    taskRoutes(req, res, next);
});

router.put('/update-task/:projectName/:taskId', (req: Request, res: Response, next: NextFunction) => {
    req.url = `/tasks/update/${req.params.projectName}/${req.params.taskId}`;
    taskRoutes(req, res, next);
});

router.post('/parse-prd/:projectName', (req: Request, res: Response, next: NextFunction) => {
    req.url = `/prd/parse-prd/${req.params.projectName}`;
    prdRoutes(req, res, next);
});

export default router;