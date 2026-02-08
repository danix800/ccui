/**
 * TASKMASTER CLI UTILITIES
 * ========================
 *
 * Utilities for executing TaskMaster CLI commands
 */

import { spawn } from 'child_process';

export interface TaskMasterResult {
    stdout: string;
    stderr: string;
    code: number | null;
}

/**
 * Execute a TaskMaster CLI command
 * @param args - Command arguments
 * @param cwd - Working directory
 * @param sendInput - Whether to send input to stdin
 * @returns Promise that resolves to command result
 */
export function executeTaskMasterCommand(
    args: string[],
    cwd: string,
    sendInput: boolean = false
): Promise<TaskMasterResult> {
    return new Promise((resolve, reject) => {
        const taskMasterProcess = spawn('npx', args, {
            cwd,
            stdio: ['pipe', 'pipe', 'pipe']
        });

        let stdout = '';
        let stderr = '';

        taskMasterProcess.stdout.on('data', (data: Buffer) => {
            stdout += data.toString();
        });

        taskMasterProcess.stderr.on('data', (data: Buffer) => {
            stderr += data.toString();
        });

        taskMasterProcess.on('close', (code: number | null) => {
            resolve({ stdout, stderr, code });
        });

        taskMasterProcess.on('error', (error: Error) => {
            reject(error);
        });

        // Send input if needed (for automated prompts)
        if (sendInput) {
            taskMasterProcess.stdin?.write('yes\n');
        }

        taskMasterProcess.stdin?.end();
    });
}

/**
 * Execute task-master CLI command directly (not via npx)
 * @param args - Command arguments
 * @param cwd - Working directory
 * @returns Promise that resolves to command result
 */
export function executeTaskMasterDirect(
    args: string[],
    cwd: string
): Promise<TaskMasterResult> {
    return new Promise((resolve, reject) => {
        const taskMasterProcess = spawn('task-master', args, {
            cwd,
            stdio: ['pipe', 'pipe', 'pipe']
        });

        let stdout = '';
        let stderr = '';

        taskMasterProcess.stdout.on('data', (data: Buffer) => {
            stdout += data.toString();
        });

        taskMasterProcess.stderr.on('data', (data: Buffer) => {
            stderr += data.toString();
        });

        taskMasterProcess.on('close', (code: number | null) => {
            resolve({ stdout, stderr, code });
        });

        taskMasterProcess.on('error', (error: Error) => {
            reject(error);
        });
    });
}