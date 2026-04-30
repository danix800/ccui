#!/usr/bin/env node

/**
 * Worktree Manager
 *
 * Simplifies worktree creation and management for parallel development.
 *
 * Usage:
 *   node scripts/worktree-manager.js create <name> [--branch <branch>]
 *   node scripts/worktree-manager.js list
 *   node scripts/worktree-manager.js remove <name>
 *   node scripts/worktree-manager.js purge <name>
 */

import { spawn, execSync } from 'child_process';
import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const WORKTREES_DIR = path.join(PROJECT_ROOT, '.worktrees');

/**
 * Run a command and return output
 */
function run(cmd, options = {}) {
  try {
    return execSync(cmd, {
      cwd: PROJECT_ROOT,
      encoding: 'utf8',
      stdio: options.silent ? 'pipe' : 'inherit',
      ...options
    });
  } catch (error) {
    if (options.ignoreError) return '';
    throw error;
  }
}

/**
 * Run a command with live output
 */
function runLive(cmd, args, cwd, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: 'inherit',
      shell: true,
      env: env ? { ...process.env, ...env } : undefined
    });
    child.on('close', code => {
      if (code === 0) resolve();
      else reject(new Error(`Command failed with code ${code}`));
    });
  });
}

/**
 * Ensure .worktrees directory exists
 */
async function ensureWorktreesDir() {
  try {
    await fs.mkdir(WORKTREES_DIR, { recursive: true });
  } catch {
    // Already exists
  }
}

/**
 * Create a new worktree
 */
async function create(name, branchName) {
  if (!name) {
    console.error('Error: Worktree name is required');
    console.error('Usage: npm run worktree:create <name> [-- --branch <branch>]');
    process.exit(1);
  }

  const worktreePath = path.join(WORKTREES_DIR, name);
  const branch = branchName || `feature/${name}`;

  console.log(`Creating worktree: ${name}`);
  console.log(`  Path: ${worktreePath}`);
  console.log(`  Branch: ${branch}`);
  console.log('');

  // Check if worktree already exists
  try {
    await fs.access(worktreePath);
    console.error(`Error: Worktree already exists at ${worktreePath}`);
    process.exit(1);
  } catch {
    // Good, doesn't exist
  }

  // Ensure .worktrees directory exists
  await ensureWorktreesDir();

  // Create worktree
  console.log('Step 1/3: Creating git worktree...');
  try {
    run(`git worktree add "${worktreePath}" -b "${branch}"`, { silent: false });
  } catch (error) {
    // Branch might already exist, try without -b
    console.log('Branch exists, checking out...');
    run(`git worktree add "${worktreePath}" "${branch}"`, { silent: false });
  }

  // Install dependencies
  console.log('\nStep 2/3: Installing dependencies...');
  await runLive('npm', ['install'], worktreePath, { NODE_ENV: 'development' });
  await runLive('uv', ['--directory', 'mcp-server', 'sync'], worktreePath);

  // Show status
  console.log('\nStep 3/3: Verifying setup...');

  console.log('\n' + '='.repeat(60));
  console.log('Worktree created successfully!');
  console.log('='.repeat(60));
  console.log('');
  console.log('To start working:');
  console.log(`  cd ${worktreePath}`);
  console.log('  npm run dev');
  console.log('');
  console.log('To remove this worktree later:');
  console.log(`  npm run worktree:remove ${name}`);
  console.log('');
}

/**
 * List all worktrees
 */
async function list() {
  console.log('Git worktrees:\n');
  run('git worktree list', { silent: false });

  console.log('\n.worktrees/ directory:');
  try {
    const entries = await fs.readdir(WORKTREES_DIR);
    if (entries.length === 0) {
      console.log('  (empty)');
    } else {
      for (const entry of entries) {
        const worktreePath = path.join(WORKTREES_DIR, entry);
        const devServerPath = path.join(worktreePath, '.claude-code-ui', 'dev-server.json');
        let status = '';

        try {
          const state = JSON.parse(await fs.readFile(devServerPath, 'utf8'));
          status = ` [running on port ${state.server?.port}]`;
        } catch {
          status = '';
        }

        console.log(`  ${entry}${status}`);
      }
    }
  } catch {
    console.log('  (directory not found)');
  }
}

/**
 * Merge token_usage_daily from a worktree's auth.db into the main instance's auth.db.
 * Uses the sqlite3 CLI so this script has no Node module dependencies.
 */
function mergeWorktreeCosts(worktreePath) {
  const worktreeDbPath = path.join(worktreePath, 'server', 'database', 'auth.db');

  // Check if worktree db exists
  if (!fsSync.existsSync(worktreeDbPath)) {
    console.log('  No auth.db found in worktree (instance was never started). Skipping cost merge.');
    return;
  }

  // Resolve main instance db path (may be a symlink)
  const mainDbLink = path.join(PROJECT_ROOT, 'server', 'database', 'auth.db');
  let mainDbPath;
  try {
    mainDbPath = fsSync.readlinkSync(mainDbLink);
    // readlinkSync returns the raw link target; resolve relative to the symlink's directory
    if (!path.isAbsolute(mainDbPath)) {
      mainDbPath = path.resolve(path.dirname(mainDbLink), mainDbPath);
    }
  } catch {
    // Not a symlink — use the path directly
    mainDbPath = mainDbLink;
  }

  if (!fsSync.existsSync(mainDbPath)) {
    console.warn(`  Warning: Main auth.db not found at ${mainDbPath}. Skipping cost merge.`);
    return;
  }

  // Query worktree db stats before merging
  let rowCount = 0;
  let totalCost = 0;
  try {
    const statsJson = execSync(
      `sqlite3 "${worktreeDbPath}" "SELECT json_object('rows', COUNT(*), 'cost', COALESCE(SUM(cost_usd), 0)) FROM token_usage_daily;"`,
      { encoding: 'utf8', stdio: 'pipe' }
    ).trim();
    const stats = JSON.parse(statsJson);
    rowCount = stats.rows ?? 0;
    totalCost = stats.cost ?? 0;
  } catch (err) {
    console.warn(`  Warning: Could not query worktree db stats: ${err.message}. Skipping cost merge.`);
    return;
  }

  if (rowCount === 0) {
    console.log('  Worktree auth.db has no token usage data. Skipping cost merge.');
    return;
  }

  console.log(`  Merging ${rowCount} row(s) ($${totalCost.toFixed(6)} USD) into ${mainDbPath}...`);

  // Build the merge SQL using two-step approach compatible with all SQLite versions:
  // Step 1: accumulate into rows that already exist in main
  // Step 2: insert rows that don't exist yet in main (OR IGNORE skips duplicates)
  const wtDb = worktreeDbPath.replace(/'/g, "''");
  const matchCond =
    'w.date = token_usage_daily.date AND w.model = token_usage_daily.model AND w.project_path = token_usage_daily.project_path';
  const mergeSQL = [
    `ATTACH DATABASE '${wtDb}' AS wt;`,
    `UPDATE main.token_usage_daily SET`,
    `  input_tokens = input_tokens + (SELECT w.input_tokens FROM wt.token_usage_daily w WHERE ${matchCond}),`,
    `  output_tokens = output_tokens + (SELECT w.output_tokens FROM wt.token_usage_daily w WHERE ${matchCond}),`,
    `  cache_read_tokens = cache_read_tokens + (SELECT w.cache_read_tokens FROM wt.token_usage_daily w WHERE ${matchCond}),`,
    `  cache_creation_tokens = cache_creation_tokens + (SELECT w.cache_creation_tokens FROM wt.token_usage_daily w WHERE ${matchCond}),`,
    `  total_tokens = total_tokens + (SELECT w.total_tokens FROM wt.token_usage_daily w WHERE ${matchCond}),`,
    `  cost_usd = cost_usd + (SELECT w.cost_usd FROM wt.token_usage_daily w WHERE ${matchCond}),`,
    `  request_count = request_count + (SELECT w.request_count FROM wt.token_usage_daily w WHERE ${matchCond})`,
    `  WHERE EXISTS (SELECT 1 FROM wt.token_usage_daily w WHERE ${matchCond});`,
    `INSERT OR IGNORE INTO main.token_usage_daily`,
    `  (date, model, project_path, input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens, total_tokens, cost_usd, request_count)`,
    `  SELECT date, model, project_path, input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens, total_tokens, cost_usd, request_count`,
    `  FROM wt.token_usage_daily;`,
    `DETACH DATABASE wt;`
  ].join(' ');

  try {
    execSync(`sqlite3 "${mainDbPath}" "${mergeSQL}"`, { encoding: 'utf8', stdio: 'pipe' });
    console.log(`  Cost merge complete: ${rowCount} row(s) merged ($${totalCost.toFixed(6)} USD) → ${mainDbPath}.`);
  } catch (err) {
    console.warn(`  Warning: Cost merge failed: ${err.message}`);
    console.warn('  Worktree will still be removed. Cost data from this worktree may be lost.');
  }
}

/**
 * Remove a worktree
 */
async function remove(name) {
  if (!name) {
    console.error('Error: Worktree name is required');
    console.error('Usage: npm run worktree:remove <name>');
    process.exit(1);
  }

  const worktreePath = path.join(WORKTREES_DIR, name);

  // Check if dev server is running
  const devServerPath = path.join(worktreePath, '.claude-code-ui', 'dev-server.json');
  try {
    await fs.access(devServerPath);
    console.error(`Error: Dev server may be running in this worktree.`);
    console.error(`Please stop it first: cd ${worktreePath} && npm run dev:stop`);
    process.exit(1);
  } catch {
    // Good, no dev server running
  }

  console.log(`Removing worktree: ${name}`);

  // Merge token usage costs before deletion
  console.log('Merging token usage costs from worktree...');
  mergeWorktreeCosts(worktreePath);

  // Remove git worktree
  try {
    run(`git worktree remove "${worktreePath}" --force`, { silent: false });
    console.log('Worktree removed successfully.');
  } catch (error) {
    console.error('Failed to remove worktree:', error.message);
    console.log('\nTry manually:');
    console.log(`  rm -rf ${worktreePath}`);
    console.log(`  git worktree prune`);
    process.exit(1);
  }
}

/**
 * Remove a worktree and delete its feature branch
 */
async function purge(name) {
  if (!name) {
    console.error('Error: Worktree name is required');
    console.error('Usage: npm run worktree:purge <name>');
    process.exit(1);
  }

  // Step 1: Remove the worktree
  await remove(name);

  // Step 2: Delete the feature branch
  const branch = `feature/${name}`;
  console.log(`\nDeleting branch: ${branch}`);
  try {
    run(`git branch -d "${branch}"`, { silent: false });
    console.log('Branch deleted successfully.');
  } catch {
    // Branch might not exist or might not be fully merged
    console.warn(`Warning: Could not delete branch "${branch}".`);
    console.warn('It may not exist, or it has unmerged changes (use git branch -D to force).');
  }
}

/**
 * Show help
 */
function showHelp() {
  console.log(`
Worktree Manager - Manage git worktrees for parallel development

Usage:
  npm run worktree:create <name>              Create a new worktree
  npm run worktree:create <name> -- --branch <branch>  Create with specific branch
  npm run worktree:list                       List all worktrees
  npm run worktree:remove <name>              Remove a worktree
  npm run worktree:purge <name>               Remove worktree + delete feature branch

Examples:
  npm run worktree:create fix-login-bug
  npm run worktree:create feature-auth -- --branch feature/authentication
  npm run worktree:list
  npm run worktree:remove fix-login-bug
  npm run worktree:purge fix-login-bug
`);
}

// Main
const command = process.argv[2];
const name = process.argv[3];
const branchFlag = process.argv.indexOf('--branch');
const branchName = branchFlag !== -1 ? process.argv[branchFlag + 1] : null;

switch (command) {
  case 'create':
    create(name, branchName);
    break;
  case 'list':
    list();
    break;
  case 'remove':
    remove(name);
    break;
  case 'purge':
    purge(name);
    break;
  case 'help':
  case '--help':
  case '-h':
    showHelp();
    break;
  default:
    showHelp();
    process.exit(1);
}
