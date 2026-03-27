/**
 * Editor API Routes
 *
 * Handles the single code-server instance and proxies HTTP/WebSocket traffic.
 * Workspace switching is done via ?folder= query parameter on the frontend.
 */

import express from 'express';
import httpProxy from 'http-proxy';

import {
  ensureEditor,
  getEditorPort,
  openFileInEditor,
  setEditorTheme,
} from '@server/editor/manager';
import { getServer } from '@server/index/shared-state';
import { authenticateToken } from '@server/middleware/auth';
import { c } from '@server/utils/logger';

import type { Request, Response } from 'express';
import type { IncomingMessage } from 'http';
import type { Socket } from 'net';

const router = express.Router();

// Create a reusable proxy instance
const proxy = httpProxy.createProxyServer({
  ws: true,
  changeOrigin: true,
  // Don't add x-forwarded headers - code-server doesn't need them
  xfwd: false,
});

// Handle proxy errors gracefully
proxy.on('error', (err: Error, _req: IncomingMessage, res: unknown) => {
  console.error(`${c.error('[ERROR]')} Editor proxy error:`, err.message);
  // res could be a Socket (for WS upgrade) or a ServerResponse
  if (res && typeof res === 'object' && 'writeHead' in res) {
    const httpRes = res as Response;
    if (!httpRes.headersSent) {
      httpRes.writeHead(502, { 'Content-Type': 'text/plain' });
      httpRes.end('Editor proxy error');
    }
  }
});

/**
 * POST /api/editor/ensure
 * Ensure the single code-server instance is running.
 * Returns: { port: number }
 */
router.post('/ensure', authenticateToken, async (_req: Request, res: Response): Promise<void> => {
  try {
    const instance = await ensureEditor();
    res.json({ port: instance.port });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`${c.error('[ERROR]')} Failed to start code-server:`, message);
    res.status(500).json({ error: message });
  }
});

/**
 * GET /api/editor/status
 * Check if code-server is running.
 * Returns: { running: boolean, port?: number }
 */
router.get('/status', authenticateToken, (_req: Request, res: Response): void => {
  const port = getEditorPort();
  if (port !== null) {
    res.json({ running: true, port });
  } else {
    res.json({ running: false });
  }
});

/**
 * POST /api/editor/theme
 * Sync the code-server theme with CCUI's dark/light mode.
 * Body: { isDark: boolean }
 */
router.post('/theme', authenticateToken, async (req: Request, res: Response): Promise<void> => {
  try {
    const { isDark } = req.body as { isDark: boolean };
    await setEditorTheme(isDark);
    res.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`${c.error('[ERROR]')} Failed to set editor theme:`, message);
    res.status(500).json({ error: message });
  }
});

/**
 * POST /api/editor/open-file
 * Open a specific file in the running code-server instance.
 * Body: { filePath: string }
 */
router.post('/open-file', authenticateToken, async (req: Request, res: Response): Promise<void> => {
  const { filePath } = req.body as { filePath: string };
  if (!filePath || typeof filePath !== 'string') {
    res.status(400).json({ error: 'filePath is required' });
    return;
  }
  try {
    await openFileInEditor(filePath);
    res.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`${c.error('[ERROR]')} Failed to open file in editor:`, message);
    res.status(500).json({ error: message });
  }
});

/**
 * Proxy handler for all HTTP requests to /api/editor/proxy/*
 * Forwards to the single code-server instance.
 */
// No auth middleware — the iframe cannot send Authorization headers.
router.use('/proxy', (req: Request, res: Response): void => {
  const port = getEditorPort();
  if (port === null) {
    res.status(503).json({ error: 'Editor not running' });
    return;
  }

  const target = `http://127.0.0.1:${port}`;
  proxy.web(req, res, { target });
});

/**
 * Setup WebSocket upgrade handling for editor proxy.
 * Must be called after the HTTP server is created.
 */
export function setupEditorWebSocketProxy(): void {
  const server = getServer();
  if (!server) {
    console.error(`${c.error('[ERROR]')} Cannot setup editor WS proxy: HTTP server not available`);
    return;
  }

  server.on('upgrade', (req: IncomingMessage, socket: Socket, head: Buffer) => {
    const url = req.url || '';

    // Only handle editor proxy WebSocket upgrades
    if (!url.startsWith('/api/editor/proxy')) return;

    const port = getEditorPort();
    if (port === null) {
      socket.destroy();
      return;
    }

    const target = `http://127.0.0.1:${port}`;

    // Strip the proxy prefix from the URL
    const pathAfterPrefix = url.replace('/api/editor/proxy', '') || '/';
    req.url = pathAfterPrefix;

    // Rewrite Origin header so code-server accepts the WebSocket handshake.
    // code-server validates Origin against its own address and rejects mismatches with 403.
    req.headers.origin = target;

    proxy.ws(req, socket, head, { target }, (err) => {
      console.error(`${c.error('[ERROR]')} Editor WS proxy error:`, err.message);
      socket.destroy();
    });
  });
}

export default router;
