/**
 * Shared State Module
 *
 * Centralized state management for server components.
 * This module holds shared state that needs to be accessed across multiple modules.
 */

import { WebSocket } from 'ws';

import { transformToContractEvents } from '@server/ws/adapters/index';

import type { HarnessWatchdog } from '@server/harness/watchdog';
import type { Express } from 'express';
import type { Server as HttpServer } from 'http';
import type { IPty } from 'node-pty';
import type { WebSocketServer } from 'ws';

// Types for PTY session management
export interface PtySessionInfo {
  pty: IPty;
  lastActivity: number;
  status?: string;
  buffer?: string[];
  ws?: WebSocket | null;
  exitCode?: number;
  timeoutId?: NodeJS.Timeout | null;
  projectPath?: string;
  sessionId?: string;
}

// File system watcher for projects folder (fs.FSWatcher or chokidar FSWatcher)
let projectsWatcher: { close(): unknown } | null = null;

// Connected WebSocket clients for broadcasting
const connectedClients = new Set<WebSocket>();

// Flag to prevent reentrant calls during project loading
let isGetProjectsRunning = false;

// Shared in-flight promise to coalesce concurrent project loads
let pendingGetProjectsPromise: Promise<unknown> | null = null;

// Unique ID for current loading operation
let currentLoadId: string | null = null;

// PTY sessions map for shell connections
const ptySessionsMap = new Map<string, PtySessionInfo>();

// PTY session timeout (30 minutes)
const PTY_SESSION_TIMEOUT = 30 * 60 * 1000;

// WebSocket server reference (set after creation)
let wss: WebSocketServer | null = null;

// Express app reference (set after creation)
let app: Express | null = null;

// HTTP server reference (set after creation)
let server: HttpServer | null = null;

// Harness watchdog reference (set after creation)
let harnessWatchdog: HarnessWatchdog | null = null;

// Getters and setters for mutable state

export function getProjectsWatcher(): { close(): unknown } | null {
  return projectsWatcher;
}

export function setProjectsWatcher(watcher: { close(): unknown } | null): void {
  projectsWatcher = watcher;
}

export function getConnectedClients(): Set<WebSocket> {
  return connectedClients;
}

export function getIsGetProjectsRunning(): boolean {
  return isGetProjectsRunning;
}

export function setIsGetProjectsRunning(value: boolean): void {
  isGetProjectsRunning = value;
}

export function getPendingGetProjectsPromise<T = unknown>(): Promise<T> | null {
  return pendingGetProjectsPromise as Promise<T> | null;
}

export function setPendingGetProjectsPromise<T = unknown>(promise: Promise<T> | null): void {
  pendingGetProjectsPromise = promise;
}

export function getCurrentLoadId(): string | null {
  return currentLoadId;
}

export function setCurrentLoadId(id: string | null): void {
  currentLoadId = id;
}

export function getPtySessionsMap(): Map<string, PtySessionInfo> {
  return ptySessionsMap;
}

export function getPtySessionTimeout(): number {
  return PTY_SESSION_TIMEOUT;
}

export function getWss(): WebSocketServer | null {
  return wss;
}

export function setWss(websocketServer: WebSocketServer): void {
  wss = websocketServer;
}

export function getApp(): Express | null {
  return app;
}

export function setApp(expressApp: Express): void {
  app = expressApp;
}

export function getServer(): HttpServer | null {
  return server;
}

export function setServer(httpServer: HttpServer): void {
  server = httpServer;
}

export function getHarnessWatchdog(): HarnessWatchdog | null {
  return harnessWatchdog;
}

export function setHarnessWatchdog(watchdog: HarnessWatchdog | null): void {
  harnessWatchdog = watchdog;
}

// Flag: the in-memory projects cache in projects-watcher is stale
// (e.g. after a DB-only mutation like session title update).
// The lightweight broadcast path checks this and does a full refresh when set.
let projectsCacheDirty = false;

// Helper to generate unique load ID
export function generateLoadId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substr(2);
}

export function isProjectsCacheDirty(): boolean {
  return projectsCacheDirty;
}

export function markProjectsCacheDirty(): void {
  projectsCacheDirty = true;
}

export function clearProjectsCacheDirty(): void {
  projectsCacheDirty = false;
}

// Broadcast message to all connected clients
export function broadcastToClients(message: unknown): void {
  // Handle both string and object messages
  let data: unknown = message;
  if (typeof message === 'string') {
    try {
      const parsed: unknown = JSON.parse(message);
      data = parsed;
    } catch {
      return;
    }
  }

  // Emit contract events only (drop anything that isn't provider/raw or already-contract).
  const contractEvents = transformToContractEvents(data);

  connectedClients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      // Send contract events with marker
      contractEvents.forEach((contractEvent) => {
        const contractMessage = JSON.stringify({
          ...contractEvent,
          _contract: true,
        });
        client.send(contractMessage);
      });
    }
  });
}
