/**
 * Shared State Module
 *
 * Centralized state management for server components.
 * This module holds shared state that needs to be accessed across multiple modules.
 */

import { WebSocket } from 'ws';

// File system watcher for projects folder
let projectsWatcher = null;

// Connected WebSocket clients for broadcasting
const connectedClients = new Set();

// Flag to prevent reentrant calls during project loading
let isGetProjectsRunning = false;

// Unique ID for current loading operation
let currentLoadId = null;

// PTY sessions map for shell connections
const ptySessionsMap = new Map();

// PTY session timeout (30 minutes)
const PTY_SESSION_TIMEOUT = 30 * 60 * 1000;

// WebSocket server reference (set after creation)
let wss = null;

// Express app reference (set after creation)
let app = null;

// HTTP server reference (set after creation)
let server = null;

// Getters and setters for mutable state

export function getProjectsWatcher() {
    return projectsWatcher;
}

export function setProjectsWatcher(watcher) {
    projectsWatcher = watcher;
}

export function getConnectedClients() {
    return connectedClients;
}

export function getIsGetProjectsRunning() {
    return isGetProjectsRunning;
}

export function setIsGetProjectsRunning(value) {
    isGetProjectsRunning = value;
}

export function getCurrentLoadId() {
    return currentLoadId;
}

export function setCurrentLoadId(id) {
    currentLoadId = id;
}

export function getPtySessionsMap() {
    return ptySessionsMap;
}

export function getPtySessionTimeout() {
    return PTY_SESSION_TIMEOUT;
}

export function getWss() {
    return wss;
}

export function setWss(websocketServer) {
    wss = websocketServer;
}

export function getApp() {
    return app;
}

export function setApp(expressApp) {
    app = expressApp;
}

export function getServer() {
    return server;
}

export function setServer(httpServer) {
    server = httpServer;
}

// Helper to generate unique load ID
export function generateLoadId() {
    return Date.now().toString(36) + Math.random().toString(36).substr(2);
}

// Broadcast message to all connected clients
export function broadcastToClients(message) {
    const messageStr = typeof message === 'string' ? message : JSON.stringify(message);
    connectedClients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(messageStr);
        }
    });
}
