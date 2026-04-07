/**
 * WebSocket Shell Utilities
 *
 * Helper functions for shell command preparation and process management.
 */

import os from 'os';

import { WebSocket } from 'ws';

import { SESSION_STATUS } from '@server/index/config';
import { detectSessionStatus, broadcastSessionStatus } from '@server/index/ws-connection-manager';
import { notifySessionCompleted, notifySessionError } from '@server/notifications/events';
import { createLogger } from '@server/utils/logger';

const log = createLogger(import.meta.url);

import type { IPty } from 'node-pty';

export interface ShellSession {
  pty?: IPty;
  status: string;
  lastActivity: number;
  buffer: string[];
  ws?: WebSocket | null;
  exitCode?: number;
  timeoutId?: NodeJS.Timeout | null;
  projectPath?: string;
  sessionId?: string;
}

interface ShellCommandConfig {
  shell: string;
  shellArgs: string[];
  shellCwd: string;
}

// interface ExitCode {
//   exitCode: number;
//   signal?: string;
// }

interface ShellInputData {
  data: string;
}

interface ShellResizeData {
  cols: number;
  rows: number;
}

/**
 * Prepare shell command based on provider and mode
 * @param projectPath - The project path
 * @param sessionId - The session ID
 * @param hasSession - Whether resuming a session
 * @param provider - The CLI provider
 * @param initialCommand - Optional initial command
 * @param isPlainShell - Whether this is plain shell mode
 * @returns Shell configuration with shell, shellArgs, shellCwd
 */
export function prepareShellCommand(
  projectPath: string,
  sessionId: string | null,
  hasSession: boolean,
  provider: string,
  initialCommand?: string,
  isPlainShell?: boolean
): ShellCommandConfig {
  let shellCommand: string | undefined;
  let useInteractiveShell = false;

  if (isPlainShell) {
    if (initialCommand) {
      // Plain shell mode with a specific command to run
      if (os.platform() === 'win32') {
        shellCommand = `Set-Location -Path "${projectPath}"; ${initialCommand}`;
      } else {
        shellCommand = `cd "${projectPath}" && ${initialCommand}`;
      }
    } else {
      // Interactive shell mode - spawn shell directly in project directory
      useInteractiveShell = true;
    }
  } else if (provider === 'cursor') {
    // Use cursor-agent command
    if (os.platform() === 'win32') {
      if (hasSession && sessionId) {
        shellCommand = `Set-Location -Path "${projectPath}"; cursor-agent --resume="${sessionId}"`;
      } else {
        shellCommand = `Set-Location -Path "${projectPath}"; cursor-agent`;
      }
    } else {
      if (hasSession && sessionId) {
        shellCommand = `cd "${projectPath}" && cursor-agent --resume="${sessionId}"`;
      } else {
        shellCommand = `cd "${projectPath}" && cursor-agent`;
      }
    }
  } else {
    // Use claude command (default) or initialCommand if provided
    const command = initialCommand || 'claude';
    if (os.platform() === 'win32') {
      if (hasSession && sessionId) {
        // Try to resume session, but with fallback to new session if it fails
        shellCommand = `Set-Location -Path "${projectPath}"; claude --resume ${sessionId}; if ($LASTEXITCODE -ne 0) { claude }`;
      } else {
        shellCommand = `Set-Location -Path "${projectPath}"; ${command}`;
      }
    } else {
      if (hasSession && sessionId) {
        shellCommand = `cd "${projectPath}" && claude --resume ${sessionId} || claude`;
      } else {
        shellCommand = `cd "${projectPath}" && ${command}`;
      }
    }
  }

  log.debug(
    `Executing shell command: ${useInteractiveShell ? '(interactive shell)' : shellCommand}`
  );

  let shell: string;
  let shellArgs: string[];
  let shellCwd: string;

  if (useInteractiveShell) {
    // Interactive shell mode - spawn user's default shell directly
    if (os.platform() === 'win32') {
      shell = 'powershell.exe';
      shellArgs = [];
    } else {
      // Use user's default shell from SHELL env var, fallback to bash
      shell = process.env.SHELL || '/bin/bash';
      shellArgs = ['-l']; // Login shell for proper env setup
    }
    shellCwd = projectPath;
  } else {
    // Command mode - execute a specific command
    shell = os.platform() === 'win32' ? 'powershell.exe' : 'bash';
    shellArgs = os.platform() === 'win32' ? ['-Command', shellCommand!] : ['-c', shellCommand!];
    shellCwd = os.homedir();
  }

  return { shell, shellArgs, shellCwd };
}

/**
 * Setup handlers for shell process events
 * @param shellProcess - The PTY process
 * @param ptySessionKey - The session key
 * @param ptySessionsMap - The PTY sessions map
 */
export function setupShellProcessHandlers(
  shellProcess: IPty,
  ptySessionKey: string,
  ptySessionsMap: Map<string, ShellSession>
): void {
  // Handle data output
  shellProcess.onData((outputData: string) => {
    const session = ptySessionsMap.get(ptySessionKey);
    if (!session) return;

    // Update session status based on output
    const newStatus = detectSessionStatus(outputData, session.status);
    if (newStatus !== session.status) {
      session.status = newStatus;
      // Broadcast status change to all connected clients (fire-and-forget)
      broadcastSessionStatus().catch((err) =>
        log.error('[WS] Error broadcasting session status:', { err })
      );
    }
    session.lastActivity = Date.now();

    if (session.buffer.length < 5000) {
      session.buffer.push(outputData);
    } else {
      session.buffer.shift();
      session.buffer.push(outputData);
    }

    if (session.ws && session.ws.readyState === WebSocket.OPEN) {
      let processedOutput = outputData;

      // Check for various URL opening patterns
      // Note: Patterns exclude ESC (escape) and BEL (bell) chars which may appear in terminal output
      // Using character ranges to avoid direct control character literals
      const ESC = String.fromCharCode(0x1b);
      const BEL = String.fromCharCode(0x07);
      const patterns = [
        // Direct browser opening commands
        new RegExp(`(?:xdg-open|open|start)\\s+(https?:\\/\\/[^\\s${ESC}${BEL}]+)`, 'g'),
        // BROWSER environment variable override
        new RegExp(`OPEN_URL:\\s*(https?:\\/\\/[^\\s${ESC}${BEL}]+)`, 'g'),
        // Git and other tools opening URLs
        new RegExp(`Opening\\s+(https?:\\/\\/[^\\s${ESC}${BEL}]+)`, 'gi'),
        // General URL patterns that might be opened
        new RegExp(`Visit:\\s*(https?:\\/\\/[^\\s${ESC}${BEL}]+)`, 'gi'),
        new RegExp(`View at:\\s*(https?:\\/\\/[^\\s${ESC}${BEL}]+)`, 'gi'),
        new RegExp(`Browse to:\\s*(https?:\\/\\/[^\\s${ESC}${BEL}]+)`, 'gi'),
      ];

      patterns.forEach((pattern) => {
        let match: RegExpExecArray | null;
        while ((match = pattern.exec(outputData)) !== null) {
          const url = match[1];
          log.debug(`Detected URL for opening: ${url}`);

          // Send URL opening message to client
          session.ws!.send(
            JSON.stringify({
              type: 'url_open',
              url: url,
            })
          );

          // Replace the OPEN_URL pattern with a user-friendly message
          if (pattern.source.includes('OPEN_URL')) {
            processedOutput = processedOutput.replace(
              match[0],
              `[INFO] Opening in browser: ${url}`
            );
          }
        }
      });

      // Send regular output
      session.ws.send(
        JSON.stringify({
          type: 'output',
          data: processedOutput,
        })
      );
    }
  });

  interface PtyExitEvent {
    exitCode: number;
    signal?: number;
  }

  // Handle process exit
  shellProcess.onExit((exitCode: PtyExitEvent) => {
    log.debug(`Shell process exited with code: ${exitCode.exitCode} signal: ${exitCode.signal}`);
    const session = ptySessionsMap.get(ptySessionKey);
    if (session) {
      // Set final status based on exit code
      session.status = exitCode.exitCode === 0 ? SESSION_STATUS.COMPLETED : SESSION_STATUS.FAILED;
      session.exitCode = exitCode.exitCode;

      if (session.ws && session.ws.readyState === WebSocket.OPEN) {
        const signalText = exitCode.signal ? ` (${String(exitCode.signal)})` : '';
        session.ws.send(
          JSON.stringify({
            type: 'output',
            data: `\r\n\x1b[33mProcess exited with code ${exitCode.exitCode}${signalText}\x1b[0m\r\n`,
          })
        );
      }
      if (session.timeoutId) {
        clearTimeout(session.timeoutId);
      }

      // Fire ntfy push notification for session completion/error (non-blocking)
      if (session.sessionId && session.projectPath) {
        if (session.status === SESSION_STATUS.COMPLETED) {
          notifySessionCompleted(session.sessionId, session.projectPath);
        } else if (session.status === SESSION_STATUS.FAILED) {
          notifySessionError(
            session.sessionId,
            session.projectPath,
            `Exit code ${exitCode.exitCode}`
          );
        }
      }
    }
    // Broadcast before deleting (fire-and-forget)
    broadcastSessionStatus().catch((err) =>
      log.error('[WS] Error broadcasting session status:', { err })
    );
    ptySessionsMap.delete(ptySessionKey);
  });
}

/**
 * Handle input to shell process
 * @param data - The input data
 * @param shellProcess - The PTY process
 */
export function handleShellInput(data: ShellInputData, shellProcess: IPty | undefined): void {
  if (shellProcess && shellProcess.write) {
    try {
      shellProcess.write(data.data);
    } catch (error) {
      log.error('Error writing to shell:', { err: error });
    }
  } else {
    log.warn('No active shell process to send input to');
  }
}

/**
 * Handle terminal resize
 * @param data - The resize data
 * @param shellProcess - The PTY process
 */
export function handleShellResize(data: ShellResizeData, shellProcess: IPty | undefined): void {
  if (shellProcess && shellProcess.resize) {
    log.debug(`Terminal resize requested: ${data.cols} x ${data.rows}`);
    shellProcess.resize(data.cols, data.rows);
  }
}
