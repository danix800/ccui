/**
 * TASKMASTER API ROUTES
 * ====================
 *
 * This module provides API endpoints for TaskMaster integration including:
 * - .taskmaster folder detection in project directories
 * - MCP server configuration detection
 * - TaskMaster state and metadata management
 */

import express from 'express';
import { extractProjectDirectory, getProjects } from '../projects.js';
import { detectTaskMasterMCPServer } from '../utils/mcp-detector.js';
import { checkTaskMasterInstallation, detectTaskMasterFolder } from './taskmaster/detection.js';

// Import sub-routers
import prdRoutes from './taskmaster/prd-routes.js';
import taskRoutes from './taskmaster/task-routes.js';
import templateRoutes from './taskmaster/template-routes.js';

const router = express.Router();

// API Routes

/**
 * GET /api/taskmaster/installation-status
 * Check if TaskMaster CLI is installed on the system
 */
router.get('/installation-status', async (req, res) => {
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
    } catch (error) {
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
router.get('/detect/:projectName', async (req, res) => {
    try {
        const { projectName } = req.params;

        // Use the existing extractProjectDirectory function to get actual project path
        let projectPath;
        try {
            projectPath = await extractProjectDirectory(projectName);
        } catch (error) {
            console.error('Error extracting project directory:', error);
            return res.status(404).json({
                error: 'Project path not found',
                projectName,
                message: error.message
            });
        }

        // Verify the project path exists
        try {
            const fs = await import('fs');
            await fs.promises.access(projectPath, fs.constants.R_OK);
        } catch (error) {
            return res.status(404).json({
                error: 'Project path not accessible',
                projectPath,
                projectName,
                message: error.message
            });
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

    } catch (error) {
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
router.get('/detect-all', async (req, res) => {
    try {
        const projects = await getProjects();

        // Run detection for all projects in parallel
        const detectionPromises = projects.map(async (project) => {
            try {
                // Use the project's fullPath if available, otherwise extract the directory
                let projectPath;
                if (project.fullPath) {
                    projectPath = project.fullPath;
                } else {
                    try {
                        projectPath = await extractProjectDirectory(project.name);
                    } catch (error) {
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
            } catch (error) {
                return {
                    projectName: project.name,
                    displayName: project.displayName,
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

    } catch (error) {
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
router.post('/initialize/:projectName', async (req, res) => {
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

    } catch (error) {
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
router.get('/next/:projectName', (req, res, next) => {
    req.url = `/tasks/next/${req.params.projectName}`;
    taskRoutes(req, res, next);
});

router.post('/init/:projectName', (req, res, next) => {
    req.url = `/tasks/init/${req.params.projectName}`;
    taskRoutes(req, res, next);
});

router.post('/add-task/:projectName', (req, res, next) => {
    req.url = `/tasks/add/${req.params.projectName}`;
    taskRoutes(req, res, next);
});

router.put('/update-task/:projectName/:taskId', (req, res, next) => {
    req.url = `/tasks/update/${req.params.projectName}/${req.params.taskId}`;
    taskRoutes(req, res, next);
});

router.post('/parse-prd/:projectName', (req, res, next) => {
    req.url = `/prd/parse-prd/${req.params.projectName}`;
    prdRoutes(req, res, next);
});

export default router;