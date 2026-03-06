/**
 * Shared State Module
 *
 * Centralized state management for server components.
 * This module holds shared state that needs to be accessed across multiple modules.
 */

import { WebSocket } from 'ws';

import { safeParseWsEvent } from '@shared/models/ws/validators.js';
import { isPlainRecord } from '@shared/utils/record.js';

import {
  toWsEventFromClaude,
  toWsEventFromCodex,
  toWsEventFromCursor,
} from '../ws/adapters/index.js';

import type { WsEvent } from '@shared/models/ws/events.js';
import type { FSWatcher } from 'chokidar';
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

// File system watcher for projects folder
let projectsWatcher: FSWatcher | null = null;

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

// Getters and setters for mutable state

export function getProjectsWatcher(): FSWatcher | null {
  return projectsWatcher;
}

export function setProjectsWatcher(watcher: FSWatcher | null): void {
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

// Helper to generate unique load ID
export function generateLoadId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substr(2);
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
  let contractEvents: WsEvent[] = [];
  const maybeContract = safeParseWsEvent(data);
  if (maybeContract.success) {
    contractEvents = [maybeContract.data];
  } else if (isPlainRecord(data) && typeof data.type === 'string') {
    const type = data.type;
    if (type.startsWith('claude-')) {
      contractEvents = toWsEventFromClaude(data);
    } else if (type.startsWith('cursor-')) {
      contractEvents = toWsEventFromCursor(data);
    } else if (type.startsWith('codex-')) {
      contractEvents = toWsEventFromCodex(data);
    }
  }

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
