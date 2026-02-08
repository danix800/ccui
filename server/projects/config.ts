/**
 * PROJECT CONFIGURATION MODULE
 * ============================
 *
 * Handles loading, saving, and caching of project configurations
 */

import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';

// ======================= Interfaces ========================

interface ProjectConfig {
  [projectName: string]: {
    displayName?: string;
    manuallyAdded?: boolean;
    originalPath?: string;
    path?: string;
  };
}

// ======================= Cache ========================

// Cache for extracted project directories
const projectDirectoryCache = new Map<string, string>();

// ======================= Functions ========================

// Clear cache when needed (called when project files change)
function clearProjectDirectoryCache(): void {
  projectDirectoryCache.clear();
}

// Load project configuration file
async function loadProjectConfig(): Promise<ProjectConfig> {
  const configPath = path.join(os.homedir(), '.claude', 'project-config.json');
  try {
    const configData = await fs.readFile(configPath, 'utf8');
    return JSON.parse(configData);
  } catch (error) {
    // Return empty config if file doesn't exist
    return {};
  }
}

// Save project configuration file
async function saveProjectConfig(config: ProjectConfig): Promise<void> {
  const claudeDir = path.join(os.homedir(), '.claude');
  const configPath = path.join(claudeDir, 'project-config.json');

  // Ensure the .claude directory exists
  try {
    await fs.mkdir(claudeDir, { recursive: true });
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code !== 'EEXIST') {
      throw error;
    }
  }

  await fs.writeFile(configPath, JSON.stringify(config, null, 2), 'utf8');
}

export {
  clearProjectDirectoryCache,
  loadProjectConfig,
  saveProjectConfig,
  projectDirectoryCache
};

export type {
  ProjectConfig
};