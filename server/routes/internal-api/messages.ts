import express, { Request, Response, Router } from 'express';
import { masterMessagesDb } from '../../database/db.js';

interface MessageDependencies {
    localhostOnly: (req: Request, res: Response, next: express.NextFunction) => void;
}

// Export a factory function that creates the router with dependencies
export default function createMessagesRouter(dependencies: MessageDependencies): Router {
    const { localhostOnly } = dependencies;

    const router = express.Router();

    // ============================================================================
    // Master Messages API - Cross-session coordination
    // ============================================================================

    // Create a message to AI Master
    router.post('/master/messages', localhostOnly, express.json(), async (req: Request, res: Response) => {
        const { fromSessionId, fromProjectPath, type, summary, priority, details, suggestedTarget } = req.body;

        console.log('[Master Messages] Create message:', { fromSessionId, fromProjectPath, type, summary, priority });

        if (!fromSessionId || !fromProjectPath || !type || !summary) {
            return res.status(400).json({ error: 'fromSessionId, fromProjectPath, type, and summary are required' });
        }

        try {
            const result = masterMessagesDb.createMessage(fromSessionId, fromProjectPath, type, summary, {
                priority,
                details,
                suggestedTarget
            });

            res.json({
                success: true,
                messageId: result.id,
                message: 'Message sent to AI Master queue'
            });
        } catch (error) {
            console.error('[Master Messages] Create error:', error);
            res.status(500).json({ error: (error as Error).message });
        }
    });

    // Get pending messages
    router.get('/master/messages/pending', localhostOnly, (req: Request, res: Response) => {
        const { limit, priority, type } = req.query;

        try {
            const messages = masterMessagesDb.getPendingMessages({
                limit: limit ? parseInt(limit as string) : 50,
                priority: priority as string,
                type: type as string
            });

            res.json({
                success: true,
                count: messages.length,
                messages
            });
        } catch (error) {
            console.error('[Master Messages] Get pending error:', error);
            res.status(500).json({ error: (error as Error).message });
        }
    });

    // Get message statistics
    router.get('/master/messages/stats', localhostOnly, (req: Request, res: Response) => {
        try {
            const stats = masterMessagesDb.getStats();
            res.json({ success: true, stats });
        } catch (error) {
            console.error('[Master Messages] Stats error:', error);
            res.status(500).json({ error: (error as Error).message });
        }
    });

    // Get recent messages
    router.get('/master/messages/recent', localhostOnly, (req: Request, res: Response) => {
        const { limit } = req.query;

        try {
            const messages = masterMessagesDb.getRecentMessages(limit ? parseInt(limit as string) : 100);
            res.json({
                success: true,
                count: messages.length,
                messages
            });
        } catch (error) {
            console.error('[Master Messages] Recent error:', error);
            res.status(500).json({ error: (error as Error).message });
        }
    });

    // Get message by ID
    router.get('/master/messages/:messageId', localhostOnly, (req: Request, res: Response) => {
        const { messageId } = req.params;

        try {
            const message = masterMessagesDb.getMessage(parseInt(messageId));
            if (!message) {
                return res.status(404).json({ error: 'Message not found' });
            }
            res.json({ success: true, message });
        } catch (error) {
            console.error('[Master Messages] Get message error:', error);
            res.status(500).json({ error: (error as Error).message });
        }
    });

    // Update message status
    router.patch('/master/messages/:messageId', localhostOnly, express.json(), (req: Request, res: Response) => {
        const { messageId } = req.params;
        const { status, handledBy, response } = req.body;

        console.log('[Master Messages] Update message:', { messageId, status, handledBy });

        if (!status || !handledBy) {
            return res.status(400).json({ error: 'status and handledBy are required' });
        }

        try {
            let success = false;
            const id = parseInt(messageId);

            switch (status) {
                case 'processing':
                    success = masterMessagesDb.markProcessing(id, handledBy);
                    break;
                case 'handled':
                    success = masterMessagesDb.markHandled(id, handledBy, response);
                    break;
                case 'dismissed':
                    success = masterMessagesDb.dismissMessage(id, handledBy, response);
                    break;
                default:
                    return res.status(400).json({ error: 'Invalid status. Must be processing, handled, or dismissed' });
            }

            if (!success) {
                return res.status(404).json({ error: 'Message not found or already processed' });
            }

            res.json({ success: true, message: `Message marked as ${status}` });
        } catch (error) {
            console.error('[Master Messages] Update error:', error);
            res.status(500).json({ error: (error as Error).message });
        }
    });

    return router;
}