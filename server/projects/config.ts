/**
 * PROJECT CONFIGURATION MODULE
 * ============================
 *
 * Handles loading, saving, and caching of project configurations.
 *
 * Storage location (in priority order):
 *   1. PROJECT_CONFIG_PATH environment variable (used by tests for isolation)
 *   2. {cwd}/.claude-code-ui/project-config.json (default, per-instance)
 *
 * Migration: on first load, if the old ~/.claude/project-config.json exists
 * and the new location does not, data is migrated automatically.
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync, promises as fsPromises } from 'fs';
import os from 'os';
import path from 'path';

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

// ======================= Interfaces ========================

interface ProjectConfig {
  [projectName: string]: {
    displayName?: string;
    manuallyAdded?: boolean;
    originalPath?: string;
    path?: string;
    isAIMaster?: boolean;
  };
}

// ======================= Paths ========================

const LEGACY_CONFIG_PATH = path.join(os.homedir(), '.claude', 'project-config.json');

function getConfigPath(): string {
  if (process.env.PROJECT_CONFIG_PATH) {
    return process.env.PROJECT_CONFIG_PATH;
  }
  return path.join(process.cwd(), '.claude-code-ui', 'project-config.json');
}

// ======================= Migration ========================

let migrationDone = false;

/**
 * One-time migration from ~/.claude/project-config.json to .claude-code-ui/.
 * Only runs when:
 *   - No env override is set (PROJECT_CONFIG_PATH)
 *   - Legacy file exists and has non-empty content
 *   - New file does NOT yet exist
 */
function migrateIfNeeded(): void {
  if (migrationDone || process.env.PROJECT_CONFIG_PATH) return;
  migrationDone = true;

  const newPath = getConfigPath();
  if (existsSync(newPath)) return;
  if (!existsSync(LEGACY_CONFIG_PATH)) return;

  try {
    const raw = readFileSync(LEGACY_CONFIG_PATH, 'utf8');
    const data = JSON.parse(raw) as ProjectConfig;
    if (Object.keys(data).length === 0) return; // nothing to migrate

    const dir = path.dirname(newPath);
    mkdirSync(dir, { recursive: true });
    writeFileSync(newPath, JSON.stringify(data, null, 2), 'utf8');
    log.info(
      `Migrated project config from ${LEGACY_CONFIG_PATH} → ${newPath} (${Object.keys(data).length} entries)`
    );
  } catch (error) {
    log.warn('Failed to migrate legacy project-config.json:', { err: (error as Error).message });
  }
}

// ======================= Cache ========================

// Cache for extracted project directories
const projectDirectoryCache = new Map<string, string>();

// ======================= Config Mutex ========================

// In-process mutex to serialize config read-modify-write operations,
// preventing concurrent writes from losing entries.
let configLock: Promise<void> = Promise.resolve();

function acquireConfigLock(): { promise: Promise<void>; release: () => void } {
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const promise = configLock;
  configLock = configLock.then(() => next);
  return { promise, release };
}

/**
 * Atomically read-modify-write the project config under a mutex.
 * Prevents concurrent operations from overwriting each other's changes.
 */
async function updateProjectConfig(
  mutator: (config: ProjectConfig) => ProjectConfig
): Promise<void> {
  const { promise, release } = acquireConfigLock();
  await promise;
  try {
    const config = await loadProjectConfig();
    const updated = mutator(config);
    await saveProjectConfig(updated);
  } finally {
    release();
  }
}

// ======================= Functions ========================

// Clear cache when needed (called when project files change)
function clearProjectDirectoryCache(): void {
  projectDirectoryCache.clear();
}

// Load project configuration file
async function loadProjectConfig(): Promise<ProjectConfig> {
  migrateIfNeeded();
  const configPath = getConfigPath();
  try {
    const configData = await fsPromises.readFile(configPath, 'utf8');
    return JSON.parse(configData);
  } catch (_error) {
    // Return empty config if file doesn't exist
    return {};
  }
}

// Save project configuration file
async function saveProjectConfig(config: ProjectConfig): Promise<void> {
  migrateIfNeeded();
  const configPath = getConfigPath();
  const dir = path.dirname(configPath);

  // Ensure the directory exists
  try {
    await fsPromises.mkdir(dir, { recursive: true });
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code !== 'EEXIST') {
      throw error;
    }
  }

  await fsPromises.writeFile(configPath, JSON.stringify(config, null, 2), 'utf8');
}

export {
  clearProjectDirectoryCache,
  loadProjectConfig,
  saveProjectConfig,
  updateProjectConfig,
  projectDirectoryCache,
};

export type { ProjectConfig };
