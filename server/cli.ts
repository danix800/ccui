#!/usr/bin/env node
/**
 * Claude Code UI CLI
 *
 * Provides command-line utilities for managing Claude Code UI
 *
 * Commands:
 *   (no args)     - Start the server (default)
 *   start         - Start the server
 *   status        - Show configuration and data locations
 *   help          - Show help information
 *   version       - Show version information
 */

import fs from 'fs';
import os from 'os';
import path, { dirname } from 'path';
import { fileURLToPath } from 'url';

import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

interface PackageJson {
  version: string;
  homepage?: string;
  bugs?: {
    url: string;
  };
}

interface UpdateInfo {
  hasUpdate: boolean;
  latestVersion?: string;
  currentVersion?: string;
  error?: string;
}

interface ParsedArgs {
  command: string;
  options: {
    port?: string;
    databasePath?: string;
  };
}

function hasMessage(error: unknown): error is { message: string } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof (error as { message?: unknown }).message === 'string'
  );
}

function getErrorMessage(error: unknown): string {
  if (hasMessage(error)) return error.message;
  return String(error);
}

// Load package.json for version info
const packageJsonPath = path.join(__dirname, '../package.json');
const packageJson: PackageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));

// Load environment variables from .env file if it exists
function loadEnvFile(): void {
  try {
    const envPath = path.join(__dirname, '../.env');
    const envFile = fs.readFileSync(envPath, 'utf8');
    envFile.split('\n').forEach((line) => {
      const trimmedLine = line.trim();
      if (trimmedLine && !trimmedLine.startsWith('#')) {
        const [key, ...valueParts] = trimmedLine.split('=');
        if (key && valueParts.length > 0 && !process.env[key]) {
          process.env[key] = valueParts.join('=').trim();
        }
      }
    });
  } catch (_e) {
    // .env file is optional
  }
}

// Get the database path (same logic as db.js)
function getDatabasePath(): string {
  loadEnvFile();
  return process.env.DATABASE_PATH || path.join(__dirname, 'database', 'auth.db');
}

// Get the installation directory
function getInstallDir(): string {
  return path.join(__dirname, '..');
}

// Show status command
function showStatus(): void {
  log.info('Claude Code UI - Status');
  log.info('═'.repeat(60));

  // Version info
  log.info(`Version: ${packageJson.version}`);

  // Installation location
  const installDir = getInstallDir();
  log.info(`Installation Directory: ${installDir}`);

  // Database location
  const dbPath = getDatabasePath();
  const dbExists = fs.existsSync(dbPath);
  log.info(`Database Location: ${dbPath}`);
  log.info(
    `Database Status: ${dbExists ? 'Exists' : 'Not created yet (will be created on first run)'}`
  );

  if (dbExists) {
    const stats = fs.statSync(dbPath);
    log.info(`Database Size: ${(stats.size / 1024).toFixed(2)} KB`);
    log.info(`Database Modified: ${stats.mtime.toLocaleString()}`);
  }

  // Environment variables
  log.info(`PORT: ${process.env.PORT || '3001'}${process.env.PORT ? '' : ' (default)'}`);
  log.info(`DATABASE_PATH: ${process.env.DATABASE_PATH || '(using default location)'}`);
  log.info(`CLAUDE_CLI_PATH: ${process.env.CLAUDE_CLI_PATH || 'claude (default)'}`);
  log.info(`CONTEXT_WINDOW: ${process.env.CONTEXT_WINDOW || '160000 (default)'}`);

  // Claude projects folder
  const claudeProjectsPath = path.join(os.homedir(), '.claude', 'projects');
  const projectsExists = fs.existsSync(claudeProjectsPath);
  log.info(`Claude Projects Folder: ${claudeProjectsPath}`);
  log.info(`Claude Projects Status: ${projectsExists ? 'Exists' : 'Not found'}`);

  // Config file location
  const envFilePath = path.join(__dirname, '../.env');
  const envExists = fs.existsSync(envFilePath);
  log.info(`Configuration File: ${envFilePath}`);
  log.info(`Configuration File Status: ${envExists ? 'Exists' : 'Not found (using defaults)'}`);

  log.info('═'.repeat(60));
  log.info('Hints:');
  log.info(`  Use cloudcli --port 8080 to run on a custom port`);
  log.info(`  Use cloudcli --database-path /path/to/db for custom database`);
  log.info(`  Run cloudcli help for all options`);
  log.info(`  Access the UI at http://localhost:${process.env.PORT || '3001'}`);
}

// Show help
function showHelp(): void {
  log.info(`
╔═══════════════════════════════════════════════════════════════╗
║              Claude Code UI - Command Line Tool               ║
╚═══════════════════════════════════════════════════════════════╝

Usage:
  claude-code-ui [command] [options]
  cloudcli [command] [options]

Commands:
  start          Start the Claude Code UI server (default)
  status         Show configuration and data locations
  update         Update to the latest version
  help           Show this help information
  version        Show version information

Options:
  -p, --port <port>           Set server port (default: 3001)
  --database-path <path>      Set custom database location
  -h, --help                  Show this help information
  -v, --version               Show version information

Examples:
  $ cloudcli                        # Start with defaults
  $ cloudcli --port 8080            # Start on port 8080
  $ cloudcli -p 3000                # Short form for port
  $ cloudcli start --port 4000      # Explicit start command
  $ cloudcli status                 # Show configuration

Environment Variables:
  PORT                Set server port (default: 3001)
  DATABASE_PATH       Set custom database location
  CLAUDE_CLI_PATH     Set custom Claude CLI path
  CONTEXT_WINDOW      Set context window size (default: 160000)

Documentation:
  ${packageJson.homepage || 'https://github.com/siteboon/claudecodeui'}

Report Issues:
  ${packageJson.bugs?.url || 'https://github.com/siteboon/claudecodeui/issues'}
`);
}

// Show version
function showVersion(): void {
  log.info(packageJson.version);
}

// Compare semver versions, returns true if v1 > v2
function isNewerVersion(v1: string, v2: string): boolean {
  const parts1 = v1.split('.').map(Number);
  const parts2 = v2.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (parts1[i] > parts2[i]) return true;
    if (parts1[i] < parts2[i]) return false;
  }
  return false;
}

// Check for updates
async function checkForUpdates(silent = false): Promise<UpdateInfo> {
  try {
    const { execSync } = await import('child_process');
    const latestVersion = execSync('npm show @siteboon/claude-code-ui version', {
      encoding: 'utf8',
    }).trim();
    const currentVersion = packageJson.version;

    if (isNewerVersion(latestVersion, currentVersion)) {
      log.info(`New version available: ${latestVersion} (current: ${currentVersion})`);
      log.info(`Run cloudcli update to update`);
      return { hasUpdate: true, latestVersion, currentVersion };
    } else if (!silent) {
      log.info(`You are on the latest version (${currentVersion})`);
    }
    return { hasUpdate: false, latestVersion, currentVersion };
  } catch (e: unknown) {
    if (!silent) {
      log.warn('Could not check for updates');
    }
    return { hasUpdate: false, error: getErrorMessage(e) };
  }
}

// Update the package
async function updatePackage(): Promise<void> {
  try {
    const { execSync } = await import('child_process');
    log.info('Checking for updates...');

    const { hasUpdate, latestVersion, currentVersion } = await checkForUpdates(true);

    if (!hasUpdate) {
      log.info(`Already on the latest version (${currentVersion})`);
      return;
    }

    log.info(`Updating from ${currentVersion} to ${latestVersion}...`);
    execSync('npm update -g @siteboon/claude-code-ui', { stdio: 'inherit' });
    log.info('Update complete! Restart cloudcli to use the new version.');
  } catch (e: unknown) {
    log.error(`Update failed: ${getErrorMessage(e)}`);
    log.info('Try running manually: npm update -g @siteboon/claude-code-ui');
  }
}

// Start the server
async function startServer(): Promise<void> {
  // Check for updates silently on startup
  checkForUpdates(true);

  // Import and run the server
  await import('@server/index');
}

// Parse CLI arguments
function parseArgs(args: string[]): ParsedArgs {
  const parsed: ParsedArgs = { command: 'start', options: {} };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--port' || arg === '-p') {
      parsed.options.port = args[++i];
    } else if (arg.startsWith('--port=')) {
      parsed.options.port = arg.split('=')[1];
    } else if (arg === '--database-path') {
      parsed.options.databasePath = args[++i];
    } else if (arg.startsWith('--database-path=')) {
      parsed.options.databasePath = arg.split('=')[1];
    } else if (arg === '--help' || arg === '-h') {
      parsed.command = 'help';
    } else if (arg === '--version' || arg === '-v') {
      parsed.command = 'version';
    } else if (!arg.startsWith('-')) {
      parsed.command = arg;
    }
  }

  return parsed;
}

// Main CLI handler
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const { command, options } = parseArgs(args);

  // Apply CLI options to environment variables
  if (options.port) {
    process.env.PORT = options.port;
  }
  if (options.databasePath) {
    process.env.DATABASE_PATH = options.databasePath;
  }

  switch (command) {
    case 'start':
      await startServer();
      break;
    case 'status':
    case 'info':
      showStatus();
      break;
    case 'help':
    case '-h':
    case '--help':
      showHelp();
      break;
    case 'version':
    case '-v':
    case '--version':
      showVersion();
      break;
    case 'update':
      await updatePackage();
      break;
    default:
      log.error(`Unknown command: ${command}`);
      log.info('Run "cloudcli help" for usage information.');
      process.exit(1);
  }
}

// Run the CLI
main().catch((error) => {
  log.error('Error', { err: error });
  process.exit(1);
});
