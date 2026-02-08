/**
 * TASKMASTER TEMPLATE ROUTES
 * ==========================
 *
 * Routes for managing PRD templates
 */

import express, { Request, Response } from 'express';
import path from 'path';
import { promises as fsPromises } from 'fs';
import { extractProjectDirectory } from '../../projects.js';
import { getAvailableTemplates, PrdTemplate } from './templates.js';

const router = express.Router();

interface ApplyTemplateRequest {
    templateId: string;
    fileName?: string;
    customizations?: Record<string, string>;
}

/**
 * GET /api/taskmaster/prd-templates
 * Get available PRD templates
 */
router.get('/', async (req: Request, res: Response): Promise<void> => {
    try {
        const templates = await getAvailableTemplates();

        res.json({
            templates,
            timestamp: new Date().toISOString()
        });

    } catch (error) {
        console.error('PRD templates error:', error);
        res.status(500).json({
            error: 'Failed to get PRD templates',
            message: (error as Error).message
        });
    }
});

/**
 * POST /api/taskmaster/apply-template/:projectName
 * Apply a PRD template to create a new PRD file
 */
router.post('/:projectName', async (req: Request, res: Response): Promise<void> => {
    try {
        const { projectName } = req.params;
        const { templateId, fileName = 'prd.txt', customizations = {} }: ApplyTemplateRequest = req.body;

        if (!templateId) {
            res.status(400).json({
                error: 'Missing required parameter',
                message: 'templateId is required'
            });
            return;
        }

        // Get project path
        let projectPath: string;
        try {
            projectPath = await extractProjectDirectory(projectName);
        } catch (error) {
            res.status(404).json({
                error: 'Project not found',
                message: `Project "${projectName}" does not exist`
            });
            return;
        }

        // Get the template content
        const templates = await getAvailableTemplates();
        const template = templates.find((t: PrdTemplate) => t.id === templateId);

        if (!template) {
            res.status(404).json({
                error: 'Template not found',
                message: `Template "${templateId}" does not exist`
            });
            return;
        }

        // Apply customizations to template content
        let content = template.content;

        // Replace placeholders with customizations
        for (const [key, value] of Object.entries(customizations)) {
            const placeholder = `[${key}]`;
            content = content.replace(new RegExp(placeholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), value);
        }

        // Ensure .taskmaster/docs directory exists
        const docsDir = path.join(projectPath, '.taskmaster', 'docs');
        try {
            await fsPromises.mkdir(docsDir, { recursive: true });
        } catch (error) {
            console.error('Failed to create docs directory:', error);
        }

        const filePath = path.join(docsDir, fileName);

        // Write the template content to the file
        try {
            await fsPromises.writeFile(filePath, content, 'utf8');

            res.json({
                projectName,
                projectPath,
                templateId,
                templateName: template.name,
                fileName,
                filePath: filePath,
                message: 'PRD template applied successfully',
                timestamp: new Date().toISOString()
            });

        } catch (writeError) {
            console.error('Failed to write PRD template:', writeError);
            res.status(500).json({
                error: 'Failed to write PRD template',
                message: (writeError as Error).message
            });
        }

    } catch (error) {
        console.error('Apply template error:', error);
        res.status(500).json({
            error: 'Failed to apply PRD template',
            message: (error as Error).message
        });
    }
});

export default router;