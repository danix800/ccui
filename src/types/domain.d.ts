/**
 * Domain Type Definitions
 *
 * Core business entity types used throughout the application.
 */

/**
 * User entity
 */
export interface User {
  id: string | number;
  username?: string;
  email?: string;
  displayName?: string;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * Project entity
 */
export interface Project {
  id?: string | number;
  name: string;
  path: string;
  displayName?: string;
  description?: string;
  createdAt?: string;
  updatedAt?: string;
  sessionCount?: number;
  [key: string]: unknown;
}

/**
 * Message entity
 */
export interface Message {
  id?: string | number;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp?: string;
  type?: string;
  [key: string]: unknown;
}

/**
 * API Key entity
 */
export interface ApiKey {
  id: string | number;
  name?: string;
  key?: string;
  maskedKey?: string;
  provider?: string;
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
  lastUsed?: string;
  [key: string]: unknown;
}

/**
 * Credential entity
 */
export interface Credential {
  id: string | number;
  name?: string;
  type?: string;
  provider?: string;
  value?: string;
  maskedValue?: string;
  isActive?: boolean;
  scope?: string;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

/**
 * MCP Server entity
 */
export interface McpServer {
  id?: string | number;
  name: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  transport?: string;
  url?: string;
  enabled?: boolean;
  scope?: string;
  type?: string;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

/**
 * Permission entity
 */
export interface Permission {
  id?: string | number;
  name?: string;
  type?: string;
  resource?: string;
  action?: string;
  granted?: boolean;
  scope?: string;
  [key: string]: unknown;
}

/**
 * Provider entity (AI providers like Claude, Cursor, etc.)
 */
export interface Provider {
  id?: string;
  name: string;
  type?: string;
  enabled?: boolean;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  [key: string]: unknown;
}

/**
 * Task entity
 */
export interface Task {
  id: string | number;
  title?: string;
  description?: string;
  status?: 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled';
  priority?: 'low' | 'normal' | 'high' | 'urgent';
  assignee?: string;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

/**
 * Session entity
 */
export interface Session {
  id: string | number;
  projectId?: string | number;
  name?: string;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
  messages?: Message[];
  [key: string]: unknown;
}

/**
 * Git status
 */
export interface GitStatus {
  branch?: string;
  modified?: string[];
  added?: string[];
  deleted?: string[];
  untracked?: string[];
  staged?: string[];
  ahead?: number;
  behind?: number;
  error?: string;
  details?: string;
}

/**
 * Git commit
 */
export interface GitCommit {
  hash: string;
  message: string;
  author: string;
  date: string;
  files?: string[];
}
