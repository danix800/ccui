/**
 * TASKMASTER CLI UTILITIES
 * ========================
 *
 * Utilities for executing TaskMaster CLI commands
 */

import { spawn } from 'child_process';

/**
 * Execute a TaskMaster CLI command
 * @param {string[]} args - Command arguments
 * @param {string} cwd - Working directory
 * @param {boolean} sendInput - Whether to send input to stdin
 * @returns {Promise<{stdout: string, stderr: string, code: number}>}
 */
export function executeTaskMasterCommand(args, cwd, sendInput = false) {
    return new Promise((resolve, reject) => {
        const taskMasterProcess = spawn('npx', args, {
            cwd,
            stdio: ['pipe', 'pipe', 'pipe']
        });

        let stdout = '';
        let stderr = '';

        taskMasterProcess.stdout.on('data', (data) => {
            stdout += data.toString();
        });

        taskMasterProcess.stderr.on('data', (data) => {
            stderr += data.toString();
        });

        taskMasterProcess.on('close', (code) => {
            resolve({ stdout, stderr, code });
        });

        taskMasterProcess.on('error', (error) => {
            reject(error);
        });

        // Send input if needed (for automated prompts)
        if (sendInput) {
            taskMasterProcess.stdin.write('yes\n');
        }

        taskMasterProcess.stdin.end();
    });
}

/**
 * Execute task-master CLI command directly (not via npx)
 * @param {string[]} args - Command arguments
 * @param {string} cwd - Working directory
 * @returns {Promise<{stdout: string, stderr: string, code: number}>}
 */
export function executeTaskMasterDirect(args, cwd) {
    return new Promise((resolve, reject) => {
        const taskMasterProcess = spawn('task-master', args, {
            cwd,
            stdio: ['pipe', 'pipe', 'pipe']
        });

        let stdout = '';
        let stderr = '';

        taskMasterProcess.stdout.on('data', (data) => {
            stdout += data.toString();
        });

        taskMasterProcess.stderr.on('data', (data) => {
            stderr += data.toString();
        });

        taskMasterProcess.on('close', (code) => {
            resolve({ stdout, stderr, code });
        });

        taskMasterProcess.on('error', (error) => {
            reject(error);
        });
    });
}