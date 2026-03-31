/**
 * Editor Manager
 *
 * Manages a single code-server instance shared across all workspaces.
 * Users switch between workspaces via the ?folder= URL parameter.
 *
 * Binary resolution order:
 *   1. CCUI_CODE_SERVER env var (explicit override)
 *   2. Local binary at `.claude-code-ui/code-server/bin/code-server`
 *   3. Auto-download from GitHub releases to the local path
 */

import { execSync, spawn } from 'child_process';
import { createHash } from 'crypto';
import { createWriteStream } from 'fs';
import { mkdir, access, chmod, unlink, readFile, writeFile, rename } from 'fs/promises';
import http from 'http';
import { get as httpsGet } from 'https';
import { createServer } from 'net';
import { arch, platform, tmpdir } from 'os';
import { join } from 'path';
import { pipeline } from 'stream/promises';

import { c } from '@server/utils/logger';

import type { ChildProcess } from 'child_process';
import type { IncomingMessage } from 'http';

// code-server version to auto-download
const CODE_SERVER_VERSION = '4.112.0';

// Port scanning range for code-server
const PORT_SCAN_START = 31000;
const PORT_SCAN_END = 31100;

export interface EditorInstance {
  pid: number;
  port: number;
  process: ChildProcess;
}

// The single global code-server instance
let editorInstance: EditorInstance | null = null;
let startingPromise: Promise<EditorInstance> | null = null;

// Cached binary path after first resolution
let resolvedBinary: string | null = null;

/**
 * Find an available port by attempting to bind a temporary server.
 */
async function findAvailablePort(start: number, end: number): Promise<number> {
  for (let port = start; port <= end; port++) {
    const available = await new Promise<boolean>((resolve) => {
      const server = createServer();
      server.once('error', () => resolve(false));
      server.once('listening', () => {
        server.close(() => resolve(true));
      });
      server.listen(port, '127.0.0.1');
    });
    if (available) return port;
  }
  throw new Error(`No available port found in range ${start}-${end}`);
}

/**
 * Get the platform-specific download URL for code-server.
 */
function getDownloadUrl(): string {
  const p = platform();
  const a = arch();
  let osPart: string;
  let archPart: string;

  if (p === 'darwin') {
    osPart = 'macos';
  } else if (p === 'linux') {
    osPart = 'linux';
  } else {
    throw new Error(`Unsupported platform: ${p}`);
  }

  if (a === 'arm64' || a === 'aarch64') {
    archPart = 'arm64';
  } else if (a === 'x64') {
    archPart = 'amd64';
  } else {
    throw new Error(`Unsupported architecture: ${a}`);
  }

  return `https://github.com/coder/code-server/releases/download/v${CODE_SERVER_VERSION}/code-server-${CODE_SERVER_VERSION}-${osPart}-${archPart}.tar.gz`;
}

/**
 * Get the local code-server installation directory (program binaries).
 */
function getInstallDir(): string {
  return join(process.cwd(), '.claude-code-ui', 'code-server', 'program');
}

/**
 * Get the user-data-dir for code-server (managed by CCUI).
 */
function getUserDataDir(): string {
  return join(process.cwd(), '.claude-code-ui', 'code-server', 'user-data');
}

/**
 * Get the session socket path for code-server IPC.
 * Uses os.tmpdir() to keep the path short — macOS has a 104-byte limit
 * on Unix socket paths, and user-data-dir paths easily exceed that.
 */
function getSessionSocketPath(): string {
  const hash = createHash('md5').update(process.cwd()).digest('hex').slice(0, 8);
  return join(tmpdir(), `ccui-cs-${hash}.sock`);
}

/**
 * Write VS Code theme to code-server's user settings.
 * code-server watches settings.json and applies changes live.
 */
export async function setEditorTheme(isDark: boolean): Promise<void> {
  const theme = isDark ? 'Default Dark Modern' : 'Default Light Modern';
  const userDir = join(getUserDataDir(), 'User');
  await mkdir(userDir, { recursive: true });
  const settingsPath = join(userDir, 'settings.json');
  const tmpPath = settingsPath + '.tmp';
  let settings: Record<string, unknown> = {};
  try {
    const raw = await readFile(settingsPath, 'utf-8');
    settings = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    // File doesn't exist or invalid JSON — start fresh
  }
  settings['workbench.colorTheme'] = theme;
  // Atomic write: write to temp file then rename, so the file watcher
  // sees a rename event (same as how editors save files)
  await writeFile(tmpPath, JSON.stringify(settings, null, 2), 'utf-8');
  await rename(tmpPath, settingsPath);
  console.log(`${c.info('[INFO]')} Editor theme set to "${theme}" at ${settingsPath}`);
}

/**
 * Follow HTTP redirects (GitHub releases use them).
 */
function followRedirects(url: string, maxRedirects = 5): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    if (maxRedirects <= 0) {
      reject(new Error('Too many redirects'));
      return;
    }
    httpsGet(url, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        followRedirects(res.headers.location, maxRedirects - 1).then(resolve, reject);
      } else if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
        resolve(res);
      } else {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode} downloading code-server`));
      }
    }).on('error', reject);
  });
}

/**
 * Download and extract code-server to the local installation directory.
 */
async function downloadCodeServer(): Promise<string> {
  const installDir = getInstallDir();
  const tarballPath = join(installDir, 'code-server.tar.gz');

  await mkdir(installDir, { recursive: true });

  const url = getDownloadUrl();
  console.log(`${c.info('[INFO]')} Downloading code-server from ${url}...`);

  const response = await followRedirects(url);
  const fileStream = createWriteStream(tarballPath);
  await pipeline(response, fileStream);

  console.log(`${c.info('[INFO]')} Extracting code-server...`);

  execSync(`tar -xzf "${tarballPath}" -C "${installDir}" --strip-components=1`, {
    stdio: 'pipe',
  });

  await unlink(tarballPath).catch(() => {});

  const binaryPath = join(installDir, 'bin', 'code-server');

  await chmod(binaryPath, 0o755);

  console.log(`${c.ok('[OK]')} code-server installed to ${binaryPath}`);
  return binaryPath;
}

/**
 * Resolve the code-server binary path.
 * Resolution order:
 *   1. CCUI_CODE_SERVER env var (explicit override)
 *   2. Local binary at .claude-code-ui/code-server/bin/code-server
 *   3. Auto-download from GitHub releases
 */
async function resolveCodeServerBinary(): Promise<string> {
  if (resolvedBinary) return resolvedBinary;

  // 1. Check CCUI_CODE_SERVER env var
  const envBinary = process.env.CCUI_CODE_SERVER;
  if (envBinary) {
    try {
      await access(envBinary);
      console.log(`${c.info('[INFO]')} Using code-server from CCUI_CODE_SERVER: ${envBinary}`);
      resolvedBinary = envBinary;
      return envBinary;
    } catch {
      console.log(
        `${c.warn('[WARN]')} CCUI_CODE_SERVER set to "${envBinary}" but file not found, ignoring`
      );
    }
  }

  // 2. Check local installation
  const localBinary = join(getInstallDir(), 'bin', 'code-server');
  try {
    await access(localBinary);
    console.log(`${c.info('[INFO]')} Using local code-server: ${localBinary}`);
    resolvedBinary = localBinary;
    return localBinary;
  } catch {
    // Not installed locally
  }

  // 3. Auto-download
  console.log(`${c.info('[INFO]')} code-server not found, downloading automatically...`);
  const downloaded = await downloadCodeServer();
  resolvedBinary = downloaded;
  return downloaded;
}

/**
 * Build a clean environment for code-server.
 * Strips variables that would interfere with independent instance startup.
 */
function buildCodeServerEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  // Remove PORT — code-server's VS Code subprocess reads it and overrides --bind-addr
  delete env.PORT;
  // Remove VSCODE_IPC_HOOK_CLI — if set by a parent code-server instance,
  // a new code-server will delegate to that instance and exit immediately
  delete env.VSCODE_IPC_HOOK_CLI;
  env.BROWSER = 'none';
  return env;
}

/**
 * Ensure the single code-server instance is running.
 * If already running, returns the existing instance.
 * If currently starting, waits for the existing startup to complete.
 */
export async function ensureEditor(): Promise<EditorInstance> {
  // Check if already running and alive
  if (editorInstance) {
    try {
      process.kill(editorInstance.pid, 0);
      return editorInstance;
    } catch {
      console.log(`${c.warn('[WARN]')} code-server process died, restarting...`);
      editorInstance = null;
    }
  }

  // If another call is already starting, wait for it
  if (startingPromise) {
    return startingPromise;
  }

  startingPromise = doStart();
  try {
    const instance = await startingPromise;
    return instance;
  } finally {
    startingPromise = null;
  }
}

/**
 * Internal: spawn the single code-server process.
 */
async function doStart(): Promise<EditorInstance> {
  const binary = await resolveCodeServerBinary();
  const port = await findAvailablePort(PORT_SCAN_START, PORT_SCAN_END);

  console.log(`${c.info('[INFO]')} Starting code-server on port ${port}...`);

  return new Promise<EditorInstance>((resolve, reject) => {
    let resolved = false;

    const child = spawn(
      binary,
      [
        '--auth',
        'none',
        '--bind-addr',
        `127.0.0.1:${port}`,
        '--disable-telemetry',
        '--disable-update-check',
        '--disable-workspace-trust',
        '--trusted-origins',
        '*',
        '--user-data-dir',
        getUserDataDir(),
        '--extensions-dir',
        join(getUserDataDir(), 'extensions'),
        '--session-socket',
        getSessionSocketPath(),
        process.cwd(),
      ],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: false,
        env: buildCodeServerEnv(),
      }
    );

    const timeout = setTimeout(() => {
      if (!resolved && child.pid) {
        resolved = true;
        const instance: EditorInstance = {
          pid: child.pid,
          port,
          process: child,
        };
        console.log(`${c.info('[INFO]')} code-server assumed ready on port ${port} (timeout)`);
        editorInstance = instance;
        resolve(instance);
      }
    }, 10000);

    child.on('error', (err) => {
      clearTimeout(timeout);
      if (!resolved) {
        resolved = true;
        reject(new Error(`Failed to start code-server: ${err.message}`));
      }
    });

    child.on('exit', (code) => {
      clearTimeout(timeout);
      editorInstance = null;
      console.log(`${c.info('[INFO]')} code-server exited with code ${code}`);
      if (!resolved) {
        resolved = true;
        reject(new Error(`code-server exited with code ${code}`));
      }
    });

    if (!child.pid) {
      return;
    }

    const instance: EditorInstance = {
      pid: child.pid,
      port,
      process: child,
    };

    // code-server prints "HTTP server listening on http://127.0.0.1:<port>"
    const onOutput = (data: Buffer) => {
      const output = data.toString();
      if (!resolved && (output.includes('HTTP server listening') || output.includes('listening'))) {
        resolved = true;
        clearTimeout(timeout);
        console.log(`${c.ok('[OK]')} code-server started on port ${port} (pid: ${child.pid})`);
        editorInstance = instance;
        resolve(instance);
      }
    };

    child.stdout?.on('data', onOutput);
    child.stderr?.on('data', (data: Buffer) => {
      const output = data.toString();
      // Log stderr for debugging startup failures
      console.log(`${c.warn('[WARN]')} code-server stderr: ${output.trimEnd()}`);
      onOutput(data);
    });
  });
}

/**
 * Stop the single code-server instance. Called during server shutdown.
 */
export function stopAllEditors(): void {
  if (!editorInstance) return;

  console.log(`${c.info('[INFO]')} Stopping code-server (pid: ${editorInstance.pid})...`);
  try {
    editorInstance.process.kill('SIGTERM');
  } catch {
    // Process may already be dead
  }
  editorInstance = null;
}

/**
 * Open a file in the running code-server instance.
 *
 * Uses code-server's session manager protocol:
 * 1. Query the session socket (HTTP) at GET /session?filePath=<path>
 *    to discover the VS Code IPC socket registered by the extensionHost.
 * 2. POST an "open" command to the VS Code IPC socket, which tells
 *    the running VS Code web workbench to open the file.
 *
 * The extensionHost registers its IPC socket with the session manager
 * when a browser client connects and the workspace loads.
 */
export async function openFileInEditor(filePath: string): Promise<void> {
  await ensureEditor();

  const sessionSocket = getSessionSocketPath();

  // Retry a few times — the extensionHost may still be initializing
  // after the browser first loads the VS Code workbench in the iframe.
  const maxAttempts = 6;
  const delayMs = 2000;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const vscodeIpcSocket = await querySessionManager(sessionSocket, filePath);

    if (vscodeIpcSocket) {
      await sendOpenFileCommand(vscodeIpcSocket, filePath);
      console.log(`${c.ok('[OK]')} Sent open-file command for: ${filePath}`);
      return;
    }

    if (attempt < maxAttempts) {
      console.log(
        `${c.info('[INFO]')} No VS Code session yet (attempt ${attempt}/${maxAttempts}), retrying in ${delayMs}ms...`
      );
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  throw new Error(
    'No VS Code session registered after multiple attempts. ' +
      'The editor must be loaded in the browser before files can be opened programmatically.'
  );
}

/**
 * Query the code-server session manager to find the VS Code IPC socket
 * that can handle the given file path.
 *
 * The session manager listens on the --session-socket Unix socket
 * as an HTTP server. GET /session?filePath=<path> returns { socketPath }
 * pointing to the VS Code IPC socket for the matching workspace.
 */
async function querySessionManager(
  sessionSocket: string,
  filePath: string
): Promise<string | null> {
  return new Promise((resolve) => {
    const req = http.request(
      {
        socketPath: sessionSocket,
        path: `/session?filePath=${encodeURIComponent(filePath)}`,
        method: 'GET',
      },
      (res) => {
        let data = '';
        res.setEncoding('utf-8');
        res.on('data', (chunk: string) => {
          data += chunk;
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data) as { socketPath?: string };
            if (parsed.socketPath) {
              console.log(
                `${c.info('[INFO]')} Session manager returned VS Code IPC socket: ${parsed.socketPath}`
              );
              resolve(parsed.socketPath);
            } else {
              console.log(
                `${c.warn('[WARN]')} Session manager has no registered VS Code instances`
              );
              resolve(null);
            }
          } catch {
            console.log(`${c.warn('[WARN]')} Failed to parse session manager response`);
            resolve(null);
          }
        });
      }
    );
    req.on('error', (err) => {
      console.log(`${c.warn('[WARN]')} Session manager query failed: ${err.message}`);
      resolve(null);
    });
    req.end();
  });
}

/**
 * Send an "open file" command to the VS Code IPC socket.
 *
 * This is the same protocol used by code-server's `openInExistingInstance`:
 * POST / to the Unix socket with JSON body:
 *   { type: "open", fileURIs: [<path>], forceReuseWindow: true, gotoLineMode: true }
 */
async function sendOpenFileCommand(vscodeIpcSocket: string, filePath: string): Promise<void> {
  const pipeArgs = {
    type: 'open',
    folderURIs: [] as string[],
    fileURIs: [filePath],
    forceReuseWindow: true,
    gotoLineMode: true,
  };

  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath: vscodeIpcSocket,
        path: '/',
        method: 'POST',
      },
      (res) => {
        res.on('data', () => {
          // Drain response
        });
        res.on('end', () => resolve());
      }
    );
    req.on('error', (err) => {
      reject(new Error(`Failed to send open command to VS Code: ${err.message}`));
    });
    req.write(JSON.stringify(pipeArgs));
    req.end();
  });
}

/**
 * Get the port of the running code-server, or null if not running.
 */
export function getEditorPort(): number | null {
  return editorInstance ? editorInstance.port : null;
}
