/**
 * Utility functions and classes
 */

import * as crypto from 'crypto';
import * as path from 'path';

/**
 * Pushable async iterable: allows you to push items and consume them with for-await.
 * Based on claude-code-acp-local-repo implementation.
 * Useful for bridging push-based and async-iterator-based code.
 */
export class Pushable<T = unknown> implements AsyncIterable<T> {
  private queue: T[] = [];
  private resolvers: ((value: IteratorResult<T>) => void)[] = [];
  private done = false;

  /**
   * Returns true once end() has been called. Callers holding a long-lived
   * Pushable reference should check this before push()-ing — pushing to a
   * done Pushable throws (see PGE notify-deadlock regression, 2026-06-04).
   */
  isDone(): boolean {
    return this.done;
  }

  push(item: T): void {
    if (this.done) {
      throw new Error('Pushable: push() called after end() — input stream is closed');
    }
    if (this.resolvers.length > 0) {
      const resolve = this.resolvers.shift()!;
      resolve({ value: item, done: false });
    } else {
      this.queue.push(item);
    }
  }

  end(): void {
    if (this.done) return;
    this.done = true;
    while (this.resolvers.length > 0) {
      const resolve = this.resolvers.shift()!;
      resolve({ value: undefined as T, done: true });
    }
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: (): Promise<IteratorResult<T>> => {
        if (this.queue.length > 0) {
          const value = this.queue.shift()!;
          return Promise.resolve({ value, done: false });
        }
        if (this.done) {
          return Promise.resolve({ value: undefined as T, done: true });
        }
        return new Promise((resolve) => {
          this.resolvers.push(resolve);
        });
      },
    };
  }
}

/**
 * Generate a hash from project path for directory naming.
 * Used to create project-specific storage directories without polluting user projects.
 */
function getProjectHash(projectPath: string): string {
  return crypto.createHash('sha256').update(projectPath).digest('hex').substring(0, 12);
}

/**
 * Get the centralized storage path for a project.
 * All UI-related data is stored under {serverCwd}/.claude-code-ui/projects/{hash}/
 */
function getProjectStoragePath(projectPath: string, subPath: string = ''): string {
  const hash = getProjectHash(projectPath);
  const basePath = path.join(process.cwd(), '.claude-code-ui', 'projects', hash);
  return subPath ? path.join(basePath, subPath) : basePath;
}

/**
 * Generate a stable request ID for UI approval flows.
 * This does not encode tool details or get shown to users; it exists so the UI
 * can respond to the correct pending request without collisions.
 */
function createRequestId(): string {
  // if clause is used because randomUUID is not available in older Node.js versions
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return crypto.randomBytes(16).toString('hex');
}

export { getProjectHash, getProjectStoragePath, createRequestId };
