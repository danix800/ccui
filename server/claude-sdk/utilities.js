/**
 * Utility functions and classes
 */

import crypto from 'crypto';
import path from 'path';

/**
 * Pushable async iterable: allows you to push items and consume them with for-await.
 * Based on claude-code-acp-local-repo implementation.
 * Useful for bridging push-based and async-iterator-based code.
 */
class Pushable {
  constructor() {
    this.queue = [];
    this.resolvers = [];
    this.done = false;
  }

  push(item) {
    if (this.resolvers.length > 0) {
      const resolve = this.resolvers.shift();
      resolve({ value: item, done: false });
    } else {
      this.queue.push(item);
    }
  }

  end() {
    this.done = true;
    while (this.resolvers.length > 0) {
      const resolve = this.resolvers.shift();
      resolve({ value: undefined, done: true });
    }
  }

  [Symbol.asyncIterator]() {
    return {
      next: () => {
        if (this.queue.length > 0) {
          const value = this.queue.shift();
          return Promise.resolve({ value, done: false });
        }
        if (this.done) {
          return Promise.resolve({ value: undefined, done: true });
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
 * @param {string} projectPath - The project path to hash
 * @returns {string} - A 12-character hash
 */
function getProjectHash(projectPath) {
  return crypto.createHash('sha256')
    .update(projectPath)
    .digest('hex')
    .substring(0, 12);
}

/**
 * Get the centralized storage path for a project.
 * All UI-related data is stored under {serverCwd}/.claude-code-ui/projects/{hash}/
 * @param {string} projectPath - The original project path
 * @param {string} subPath - Optional sub-path within the project storage
 * @returns {string} - The centralized storage path
 */
function getProjectStoragePath(projectPath, subPath = '') {
  const hash = getProjectHash(projectPath);
  const basePath = path.join(process.cwd(), '.claude-code-ui', 'projects', hash);
  return subPath ? path.join(basePath, subPath) : basePath;
}

// Generate a stable request ID for UI approval flows.
// This does not encode tool details or get shown to users; it exists so the UI
// can respond to the correct pending request without collisions.
function createRequestId() {
  // if clause is used because randomUUID is not available in older Node.js versions
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return crypto.randomBytes(16).toString('hex');
}

export {
  Pushable,
  getProjectHash,
  getProjectStoragePath,
  createRequestId
};