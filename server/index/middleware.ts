/**
 * Middleware Module
 *
 * Express app setup, CORS, body parsers, and middleware configuration.
 */

import express, { Express, Request, Response } from 'express';
import http, { Server as HttpServer } from 'http';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { setApp, setServer, getApp, getServer } from './shared-state.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

interface ExpressAppResult {
    app: Express;
    server: HttpServer;
}

/**
 * Create and configure the Express app
 */
export function createExpressApp(): ExpressAppResult {
    const app = express();
    const server = http.createServer(app);

    // Store in shared state
    setApp(app);
    setServer(server);

    // Configure CORS
    app.use(cors());

    // Configure JSON body parser with 50mb limit
    app.use(express.json({
        limit: '50mb',
        type: (req: Request) => {
            // Skip multipart/form-data requests (for file uploads like images)
            const contentType = req.headers['content-type'] || '';
            if (contentType.includes('multipart/form-data')) {
                return false;
            }
            return contentType.includes('json');
        }
    }));

    // Configure URL-encoded body parser
    app.use(express.urlencoded({ limit: '50mb', extended: true }));

    return { app, server };
}

/**
 * Setup static file serving
 */
export function setupStaticFiles(app: Express): void {
    const serverDir = path.join(__dirname, '..');

    // Serve public files (like api-docs.html)
    app.use(express.static(path.join(serverDir, '../public')));

    // Static files served after API routes
    // Add cache control: HTML files should not be cached, but assets can be cached
    app.use(express.static(path.join(serverDir, '../dist'), {
        setHeaders: (res: Response, filePath: string) => {
            if (filePath.endsWith('.html')) {
                // Prevent HTML caching to avoid service worker issues after builds
                res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
                res.setHeader('Pragma', 'no-cache');
                res.setHeader('Expires', '0');
            } else if (filePath.match(/\.(js|css|woff2?|ttf|eot|svg|png|jpg|jpeg|gif|ico)$/)) {
                // Cache static assets for 1 year (they have hashed names)
                res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            }
        }
    }));
}

// Re-export getters for convenience
export { getApp, getServer };