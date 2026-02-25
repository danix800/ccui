import { spawn } from 'child_process';

import type { ChildProcess } from 'child_process';

// Type definitions for Codex CLI operations
interface CodexResponse {
  status: number;
  payload: CodexSuccessResponse | CodexErrorResponse;
}

interface CodexSuccessResponse {
  success: boolean;
  output: string;
  servers?: string | unknown[];
  message?: string;
  server?: string | unknown;
}

interface CodexErrorResponse {
  error: string;
  details: string;
  code?: string;
}

interface CodexExecuteOptions {
  onSuccess?: (code: number, stdout: string) => CodexResponse;
  onFailure?: (code: number, stderr: string) => CodexResponse;
}

type RespondFunction = (status: number, payload: CodexSuccessResponse | CodexErrorResponse) => void;

/**
 * Wrapper for executing Codex CLI commands with consistent error handling and response patterns.
 */
export class CodexCLIWrapper {
  /**
   * Execute a Codex CLI command
   * @param args - Command arguments (excluding 'codex')
   * @param respondFn - Function to call with response (status, payload)
   * @param options - Additional options
   */
  static execute(
    args: string[],
    respondFn: RespondFunction,
    options: CodexExecuteOptions = {}
  ): ChildProcess {
    const proc = spawn('codex', args, { stdio: ['pipe', 'pipe', 'pipe'] });

    let stdout = '';
    let stderr = '';

    proc.stdout?.on('data', (data: Buffer) => {
      stdout += data.toString();
    });

    proc.stderr?.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    proc.on('close', (code: number | null) => {
      if (code === 0) {
        if (options.onSuccess) {
          const response = options.onSuccess(code, stdout);
          respondFn(response.status, response.payload);
        } else {
          respondFn(200, { success: true, output: stdout });
        }
      } else {
        if (options.onFailure) {
          const response = options.onFailure(code || -1, stderr);
          respondFn(response.status, response.payload);
        } else {
          respondFn(500, {
            error: 'Codex CLI command failed',
            details: stderr || `Exited with code ${code}`,
          });
        }
      }
    });

    proc.on('error', (error: NodeJS.ErrnoException) => {
      const isMissing = error?.code === 'ENOENT';
      respondFn(isMissing ? 503 : 500, {
        error: isMissing ? 'Codex CLI not installed' : 'Failed to run Codex CLI',
        details: error.message,
        code: error.code,
      });
    });

    return proc;
  }

  /**
   * Execute a MCP list command
   * @param respondFn - Function to call with response
   * @param outputParser - Function to parse the output
   */
  static listMcpServers(
    respondFn: RespondFunction,
    outputParser?: (output: string) => string | unknown[]
  ): ChildProcess {
    return this.execute(['mcp', 'list'], respondFn, {
      onSuccess: (code: number, stdout: string): CodexResponse => ({
        status: 200,
        payload: {
          success: true,
          output: stdout,
          servers: outputParser ? outputParser(stdout) : stdout,
        },
      }),
      onFailure: (code: number, stderr: string): CodexResponse => ({
        status: 500,
        payload: {
          error: 'Codex CLI command failed',
          details: stderr || `Exited with code ${code}`,
        },
      }),
    });
  }

  /**
   * Execute a MCP add command
   * @param name - Server name
   * @param command - Server command
   * @param args - Server arguments
   * @param env - Environment variables
   * @param respondFn - Function to call with response
   */
  static addMcpServer(
    name: string,
    command: string,
    args: string[] = [],
    env: Record<string, string> = {},
    respondFn: RespondFunction
  ): ChildProcess {
    // Build: codex mcp add <name> [-e KEY=VAL]... -- <command> [args...]
    const cliArgs: string[] = ['mcp', 'add', name];

    Object.entries(env).forEach(([key, value]) => {
      cliArgs.push('-e', `${key}=${value}`);
    });

    cliArgs.push('--', command);

    if (args && args.length > 0) {
      cliArgs.push(...args);
    }

    return this.execute(cliArgs, respondFn, {
      onSuccess: (code: number, stdout: string): CodexResponse => ({
        status: 200,
        payload: {
          success: true,
          output: stdout,
          message: `MCP server "${name}" added successfully`,
        },
      }),
      onFailure: (code: number, stderr: string): CodexResponse => ({
        status: 400,
        payload: {
          error: 'Codex CLI command failed',
          details: stderr || `Exited with code ${code}`,
        },
      }),
    });
  }

  /**
   * Execute a MCP remove command
   * @param name - Server name
   * @param respondFn - Function to call with response
   */
  static removeMcpServer(name: string, respondFn: RespondFunction): ChildProcess {
    return this.execute(['mcp', 'remove', name], respondFn, {
      onSuccess: (code: number, stdout: string): CodexResponse => ({
        status: 200,
        payload: {
          success: true,
          output: stdout,
          message: `MCP server "${name}" removed successfully`,
        },
      }),
      onFailure: (code: number, stderr: string): CodexResponse => ({
        status: 400,
        payload: {
          error: 'Codex CLI command failed',
          details: stderr || `Exited with code ${code}`,
        },
      }),
    });
  }

  /**
   * Execute a MCP get command
   * @param name - Server name
   * @param respondFn - Function to call with response
   * @param outputParser - Function to parse the output
   */
  static getMcpServer(
    name: string,
    respondFn: RespondFunction,
    outputParser?: (output: string) => string | unknown
  ): ChildProcess {
    return this.execute(['mcp', 'get', name], respondFn, {
      onSuccess: (code: number, stdout: string): CodexResponse => ({
        status: 200,
        payload: {
          success: true,
          output: stdout,
          server: outputParser ? outputParser(stdout) : stdout,
        },
      }),
      onFailure: (code: number, stderr: string): CodexResponse => ({
        status: 404,
        payload: {
          error: 'Codex CLI command failed',
          details: stderr || `Exited with code ${code}`,
        },
      }),
    });
  }
}
