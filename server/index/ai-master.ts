/**
 * AI Master Module
 *
 * AI Master workspace setup, permission hooks, and configuration.
 */

import path from 'path';
import { promises as fsPromises } from 'fs';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { AI_MASTER_WORKSPACE } from './config.js';
import { c } from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// AI Master CLAUDE.md path
const AI_MASTER_CLAUDE_MD_PATH = path.join(__dirname, '..', 'templates', 'ai-master-claude.md');

// Load AI Master CLAUDE.md content
let AI_MASTER_CLAUDE_MD = '';

interface MCPConfig {
    mcpServers: {
        [key: string]: {
            command: string;
            args: string[];
            env: {
                [key: string]: string;
            };
        };
    };
}

interface HookSettings {
    hooks?: {
        PermissionRequest?: Array<{
            matcher: string;
            hooks: Array<{
                type: string;
                command: string;
                timeout: number;
            }>;
        }>;
    };
    [key: string]: any;
}

/**
 * Load the AI Master CLAUDE.md template
 */
export async function loadAIMasterTemplate(): Promise<string> {
    try {
        AI_MASTER_CLAUDE_MD = await fsPromises.readFile(AI_MASTER_CLAUDE_MD_PATH, 'utf8');
    } catch (error) {
        console.error('[ERROR] Failed to read AI Master CLAUDE.md template:', error);
        // Fallback to a minimal version if template file is missing
        AI_MASTER_CLAUDE_MD = `# AI Master

You are **AI Master**, the orchestration layer for Claude Code UI.
Please check the template file at: ${AI_MASTER_CLAUDE_MD_PATH}
`;
    }
    return AI_MASTER_CLAUDE_MD;
}

/**
 * Ensure AI Master workspace directory exists and initialize config
 */
export async function ensureAIMasterWorkspace(PORT: number): Promise<string | null> {
    try {
        await fsPromises.mkdir(AI_MASTER_WORKSPACE, { recursive: true });

        // Create test-sessions directory for testing purposes
        const testSessionsDir = path.join(path.dirname(AI_MASTER_WORKSPACE), 'test-sessions');
        await fsPromises.mkdir(testSessionsDir, { recursive: true });

        // Create CLAUDE.md in test-sessions to explain its purpose
        const testSessionsClaudeMd = path.join(testSessionsDir, 'CLAUDE.md');
        const testSessionsClaudeMdContent = `# Test Sessions Directory

This directory is dedicated for test sessions created by AI Master.

## Purpose

- All test sessions for Claude Code UI should be created here
- Keeps test sessions separate from the main project
- This directory is gitignored

## Usage

When AI Master creates test sessions, it should use this directory as the project path.
`;
        await fsPromises.writeFile(testSessionsClaudeMd, testSessionsClaudeMdContent, 'utf8');

        // Load the template if not already loaded
        if (!AI_MASTER_CLAUDE_MD) {
            await loadAIMasterTemplate();
        }

        // Always overwrite CLAUDE.md to ensure latest configuration
        const claudeMdPath = path.join(AI_MASTER_WORKSPACE, 'CLAUDE.md');
        await fsPromises.writeFile(claudeMdPath, AI_MASTER_CLAUDE_MD, 'utf8');
        console.log(`${c.ok('[OK]')} AI Master CLAUDE.md updated`);

        // Always overwrite .mcp.json to ensure correct paths and ports
        const mcpJsonPath = path.join(AI_MASTER_WORKSPACE, '.mcp.json');
        // Get the installation directory (where server/index.js is located)
        const installDir = path.resolve(__dirname, '../..');
        const mcpServerPath = path.join(installDir, 'mcp-server', 'server.py');
        const venvPython = path.join(installDir, 'mcp-server', '.venv', 'bin', 'python');

        // Determine which Python to use
        let pythonPath = venvPython;
        try {
            await fsPromises.access(venvPython);
        } catch {
            // Fallback to system python3
            pythonPath = 'python3';
        }

        const mcpConfig: MCPConfig = {
            mcpServers: {
                "claude-code-ui": {
                    command: pythonPath,
                    args: [mcpServerPath],
                    env: {
                        CLAUDE_CODE_UI_URL: `http://localhost:${PORT}`,
                        AI_MASTER_WORKSPACE: AI_MASTER_WORKSPACE
                    }
                }
            }
        };
        await fsPromises.writeFile(mcpJsonPath, JSON.stringify(mcpConfig, null, 2), 'utf8');
        console.log(`${c.ok('[OK]')} AI Master .mcp.json updated`);

        console.log(`${c.ok('[OK]')} AI Master workspace ready: ${c.dim(AI_MASTER_WORKSPACE)}`);
        return AI_MASTER_WORKSPACE;
    } catch (error: any) {
        console.error(`${c.warn('[WARN]')} Failed to create AI Master workspace:`, error.message);
        return null;
    }
}

/**
 * Setup permission hook for a project to enable AI Master permission management
 */
export async function setupPermissionHook(projectPath: string): Promise<boolean> {
    try {
        const claudeDir = path.join(projectPath, '.claude');
        await fsPromises.mkdir(claudeDir, { recursive: true });

        // Path to the hook script
        const hookScriptPath = path.join(__dirname, '..', 'hooks', 'ai-master-permission.py');

        // Create or update settings.local.json (not committed to git)
        const settingsFile = path.join(claudeDir, 'settings.local.json');

        let settings: HookSettings = {};
        try {
            const content = await fsPromises.readFile(settingsFile, 'utf8');
            settings = JSON.parse(content);
        } catch {
            // File doesn't exist or invalid JSON, start fresh
        }

        // Configure hooks
        settings.hooks = {
            PermissionRequest: [
                {
                    matcher: "*",
                    hooks: [
                        {
                            type: "command",
                            command: `AI_MASTER_WORKSPACE="${AI_MASTER_WORKSPACE}" python3 "${hookScriptPath}"`,
                            timeout: 60
                        }
                    ]
                }
            ]
        };

        await fsPromises.writeFile(settingsFile, JSON.stringify(settings, null, 2), 'utf8');

        // Create marker file for hook script to find workspace
        const markerFile = path.join(claudeDir, '.ai-master-workspace');
        await fsPromises.writeFile(markerFile, AI_MASTER_WORKSPACE, 'utf8');

        console.log(`${c.ok('[OK]')} Permission hook configured for: ${c.dim(projectPath)}`);
        return true;
    } catch (error: any) {
        console.error(`${c.warn('[WARN]')} Failed to setup permission hook:`, error.message);
        return false;
    }
}

/**
 * Remove permission hook from a project
 */
export async function removePermissionHook(projectPath: string): Promise<boolean> {
    try {
        const claudeDir = path.join(projectPath, '.claude');

        // Remove marker file
        const markerFile = path.join(claudeDir, '.ai-master-workspace');
        try {
            await fsPromises.unlink(markerFile);
        } catch {
            // File might not exist
        }

        // Remove hooks from settings
        const settingsFile = path.join(claudeDir, 'settings.local.json');
        try {
            const content = await fsPromises.readFile(settingsFile, 'utf8');
            const settings: HookSettings = JSON.parse(content);

            if (settings.hooks) {
                delete settings.hooks;
            }

            if (Object.keys(settings).length > 0) {
                await fsPromises.writeFile(settingsFile, JSON.stringify(settings, null, 2), 'utf8');
            } else {
                await fsPromises.unlink(settingsFile);
            }
        } catch {
            // File doesn't exist or invalid JSON
        }

        console.log(`${c.ok('[OK]')} Permission hook removed from: ${c.dim(projectPath)}`);
        return true;
    } catch (error: any) {
        console.error(`${c.warn('[WARN]')} Failed to remove permission hook:`, error.message);
        return false;
    }
}

// Export the AI Master workspace constant
export { AI_MASTER_WORKSPACE };