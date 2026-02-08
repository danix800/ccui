/**
 * File Operations Module
 *
 * Audio transcription, image upload, and token usage endpoints.
 */

import path from 'path';
import os from 'os';
import { promises as fsPromises } from 'fs';
import fetch from 'node-fetch';
import { Request, Response, Express } from 'express';
import { authenticateToken } from '../middleware/auth.js';

interface AuthenticatedRequest extends Request {
    user?: {
        id: string | number;
    };
    file?: Express.Multer.File;
    files?: Express.Multer.File[];
}

interface ProcessedImage {
    name: string;
    data: string;
    size: number;
    mimeType: string;
}

interface TokenUsageResponse {
    used: number;
    total: number;
    breakdown?: {
        input: number;
        cacheCreation: number;
        cacheRead: number;
    };
    unsupported?: boolean;
    message?: string;
}

interface TranscriptionRequest extends AuthenticatedRequest {
    body: {
        mode?: 'default' | 'prompt' | 'vibe' | 'instructions' | 'architect';
    };
}

interface UploadImagesRequest extends AuthenticatedRequest {
    params: {
        projectName: string;
    };
}

interface TokenUsageRequest extends AuthenticatedRequest {
    params: {
        projectName: string;
        sessionId: string;
    };
    query: {
        provider?: 'claude' | 'cursor' | 'codex';
    };
}

/**
 * Mount file operation routes on the Express app
 */
export function mountFileOperationRoutes(app: Express): void {
    // Audio transcription endpoint
    app.post('/api/transcribe', authenticateToken, async (req: TranscriptionRequest, res: Response) => {
        try {
            const multer = (await import('multer')).default;
            const upload = multer({ storage: multer.memoryStorage() });

            // Handle multipart form data
            upload.single('audio')(req, res, async (err: any) => {
                if (err) {
                    return res.status(400).json({ error: 'Failed to process audio file' });
                }

                if (!req.file) {
                    return res.status(400).json({ error: 'No audio file provided' });
                }

                const apiKey = process.env.OPENAI_API_KEY;
                if (!apiKey) {
                    return res.status(500).json({ error: 'OpenAI API key not configured. Please set OPENAI_API_KEY in server environment.' });
                }

                try {
                    // Create form data for OpenAI
                    const FormData = (await import('form-data')).default;
                    const formData = new FormData();
                    formData.append('file', req.file.buffer, {
                        filename: req.file.originalname,
                        contentType: req.file.mimetype
                    });
                    formData.append('model', 'whisper-1');
                    formData.append('response_format', 'json');
                    formData.append('language', 'en');

                    // Make request to OpenAI
                    const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
                        method: 'POST',
                        headers: {
                            'Authorization': `Bearer ${apiKey}`,
                            ...formData.getHeaders()
                        },
                        body: formData
                    });

                    if (!response.ok) {
                        const errorData = await response.json().catch(() => ({})) as any;
                        throw new Error(errorData.error?.message || `Whisper API error: ${response.status}`);
                    }

                    const data = await response.json() as any;
                    let transcribedText: string = data.text || '';

                    // Check if enhancement mode is enabled
                    const mode = req.body.mode || 'default';

                    // If no transcribed text, return empty
                    if (!transcribedText) {
                        return res.json({ text: '' });
                    }

                    // If default mode, return transcribed text without enhancement
                    if (mode === 'default') {
                        return res.json({ text: transcribedText });
                    }

                    // Handle different enhancement modes
                    try {
                        const OpenAI = (await import('openai')).default;
                        const openai = new OpenAI({ apiKey });

                        let prompt: string;
                        let systemMessage: string;
                        let temperature = 0.7;
                        const maxTokens = 800;

                        switch (mode) {
                            case 'prompt':
                                systemMessage = 'You are an expert prompt engineer who creates clear, detailed, and effective prompts.';
                                prompt = `You are an expert prompt engineer. Transform the following rough instruction into a clear, detailed, and context-aware AI prompt.

Your enhanced prompt should:
1. Be specific and unambiguous
2. Include relevant context and constraints
3. Specify the desired output format
4. Use clear, actionable language
5. Include examples where helpful
6. Consider edge cases and potential ambiguities

Transform this rough instruction into a well-crafted prompt:
"${transcribedText}"

Enhanced prompt:`;
                                break;

                            case 'vibe':
                            case 'instructions':
                            case 'architect':
                                systemMessage = 'You are a helpful assistant that formats ideas into clear, actionable instructions for AI agents.';
                                temperature = 0.5; // Lower temperature for more controlled output
                                prompt = `Transform the following idea into clear, well-structured instructions that an AI agent can easily understand and execute.

IMPORTANT RULES:
- Format as clear, step-by-step instructions
- Add reasonable implementation details based on common patterns
- Only include details directly related to what was asked
- Do NOT add features or functionality not mentioned
- Keep the original intent and scope intact
- Use clear, actionable language an agent can follow

Transform this idea into agent-friendly instructions:
"${transcribedText}"

Agent instructions:`;
                                break;

                            default:
                                // No enhancement needed
                                prompt = '';
                                systemMessage = '';
                                break;
                        }

                        // Only make GPT call if we have a prompt
                        if (prompt) {
                            const completion = await openai.chat.completions.create({
                                model: 'gpt-4o-mini',
                                messages: [
                                    { role: 'system', content: systemMessage },
                                    { role: 'user', content: prompt }
                                ],
                                temperature: temperature,
                                max_tokens: maxTokens
                            });

                            transcribedText = completion.choices[0].message.content || transcribedText;
                        }

                    } catch (gptError) {
                        console.error('GPT processing error:', gptError);
                        // Fall back to original transcription if GPT fails
                    }

                    res.json({ text: transcribedText });

                } catch (error: any) {
                    console.error('Transcription error:', error);
                    res.status(500).json({ error: error.message });
                }
            });
        } catch (error) {
            console.error('Endpoint error:', error);
            res.status(500).json({ error: 'Internal server error' });
        }
    });

    // Image upload endpoint
    app.post('/api/projects/:projectName/upload-images', authenticateToken, async (req: UploadImagesRequest, res: Response) => {
        try {
            const multer = (await import('multer')).default;
            const fs = (await import('fs')).promises;

            // Configure multer for image uploads
            const storage = multer.diskStorage({
                destination: async (req: UploadImagesRequest, file: Express.Multer.File, cb: Function) => {
                    const uploadDir = path.join(os.tmpdir(), 'claude-ui-uploads', String(req.user?.id));
                    await fs.mkdir(uploadDir, { recursive: true });
                    cb(null, uploadDir);
                },
                filename: (req: UploadImagesRequest, file: Express.Multer.File, cb: Function) => {
                    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
                    const sanitizedName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
                    cb(null, uniqueSuffix + '-' + sanitizedName);
                }
            });

            const fileFilter = (req: UploadImagesRequest, file: Express.Multer.File, cb: Function) => {
                const allowedMimes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml'];
                if (allowedMimes.includes(file.mimetype)) {
                    cb(null, true);
                } else {
                    cb(new Error('Invalid file type. Only JPEG, PNG, GIF, WebP, and SVG are allowed.'));
                }
            };

            const upload = multer({
                storage,
                fileFilter,
                limits: {
                    fileSize: 5 * 1024 * 1024, // 5MB
                    files: 5
                }
            });

            // Handle multipart form data
            upload.array('images', 5)(req, res, async (err: any) => {
                if (err) {
                    return res.status(400).json({ error: err.message });
                }

                if (!req.files || req.files.length === 0) {
                    return res.status(400).json({ error: 'No image files provided' });
                }

                try {
                    // Process uploaded images
                    const processedImages: ProcessedImage[] = await Promise.all(
                        req.files.map(async (file: Express.Multer.File): Promise<ProcessedImage> => {
                            // Read file and convert to base64
                            const buffer = await fs.readFile(file.path);
                            const base64 = buffer.toString('base64');
                            const mimeType = file.mimetype;

                            // Clean up temp file immediately
                            await fs.unlink(file.path);

                            return {
                                name: file.originalname,
                                data: `data:${mimeType};base64,${base64}`,
                                size: file.size,
                                mimeType: mimeType
                            };
                        })
                    );

                    res.json({ images: processedImages });
                } catch (error) {
                    console.error('Error processing images:', error);
                    // Clean up any remaining files
                    await Promise.all(req.files!.map(f => fs.unlink(f.path).catch(() => { })));
                    res.status(500).json({ error: 'Failed to process images' });
                }
            });
        } catch (error) {
            console.error('Error in image upload endpoint:', error);
            res.status(500).json({ error: 'Internal server error' });
        }
    });

    // Get token usage for a specific session
    app.get('/api/projects/:projectName/sessions/:sessionId/token-usage', authenticateToken, async (req: TokenUsageRequest, res: Response) => {
        try {
            const { projectName, sessionId } = req.params;
            const { provider = 'claude' } = req.query;
            const homeDir = os.homedir();

            // Allow only safe characters in sessionId
            const safeSessionId = String(sessionId).replace(/[^a-zA-Z0-9._-]/g, '');
            if (!safeSessionId) {
                return res.status(400).json({ error: 'Invalid sessionId' });
            }

            // Handle Cursor sessions - they use SQLite and don't have token usage info
            if (provider === 'cursor') {
                const response: TokenUsageResponse = {
                    used: 0,
                    total: 0,
                    breakdown: { input: 0, cacheCreation: 0, cacheRead: 0 },
                    unsupported: true,
                    message: 'Token usage tracking not available for Cursor sessions'
                };
                return res.json(response);
            }

            // Handle Codex sessions
            if (provider === 'codex') {
                const codexSessionsDir = path.join(homeDir, '.codex', 'sessions');

                // Find the session file by searching for the session ID
                const findSessionFile = async (dir: string): Promise<string | null> => {
                    try {
                        const entries = await fsPromises.readdir(dir, { withFileTypes: true });
                        for (const entry of entries) {
                            const fullPath = path.join(dir, entry.name);
                            if (entry.isDirectory()) {
                                const found = await findSessionFile(fullPath);
                                if (found) return found;
                            } else if (entry.name.includes(safeSessionId) && entry.name.endsWith('.jsonl')) {
                                return fullPath;
                            }
                        }
                    } catch (error) {
                        // Skip directories we can't read
                    }
                    return null;
                };

                const sessionFilePath = await findSessionFile(codexSessionsDir);

                if (!sessionFilePath) {
                    return res.status(404).json({ error: 'Codex session file not found', sessionId: safeSessionId });
                }

                // Read and parse the Codex JSONL file
                let fileContent: string;
                try {
                    fileContent = await fsPromises.readFile(sessionFilePath, 'utf8');
                } catch (error: any) {
                    if (error.code === 'ENOENT') {
                        return res.status(404).json({ error: 'Session file not found', path: sessionFilePath });
                    }
                    throw error;
                }
                const lines = fileContent.trim().split('\n');
                let totalTokens = 0;
                let contextWindow = 200000; // Default for Codex/OpenAI

                // Find the latest token_count event with info (scan from end)
                for (let i = lines.length - 1; i >= 0; i--) {
                    try {
                        const entry = JSON.parse(lines[i]) as any;

                        // Codex stores token info in event_msg with type: "token_count"
                        if (entry.type === 'event_msg' && entry.payload?.type === 'token_count' && entry.payload?.info) {
                            const tokenInfo = entry.payload.info;
                            if (tokenInfo.total_token_usage) {
                                totalTokens = tokenInfo.total_token_usage.total_tokens || 0;
                            }
                            if (tokenInfo.model_context_window) {
                                contextWindow = tokenInfo.model_context_window;
                            }
                            break; // Stop after finding the latest token count
                        }
                    } catch (parseError) {
                        // Skip lines that can't be parsed
                        continue;
                    }
                }

                const response: TokenUsageResponse = {
                    used: totalTokens,
                    total: contextWindow
                };
                return res.json(response);
            }

            // Handle Claude sessions (default)
            // Construct the JSONL file path
            // Claude stores session files in ~/.claude/projects/[projectName]/[session-id].jsonl
            // The projectName is already the encoded directory name (from the URL)
            const projectDir = path.join(homeDir, '.claude', 'projects', projectName);

            const jsonlPath = path.join(projectDir, `${safeSessionId}.jsonl`);

            // Constrain to projectDir
            const rel = path.relative(path.resolve(projectDir), path.resolve(jsonlPath));
            if (rel.startsWith('..') || path.isAbsolute(rel)) {
                return res.status(400).json({ error: 'Invalid path' });
            }

            // Read and parse the JSONL file
            let fileContent: string;
            try {
                fileContent = await fsPromises.readFile(jsonlPath, 'utf8');
            } catch (error: any) {
                if (error.code === 'ENOENT') {
                    return res.status(404).json({ error: 'Session file not found', path: jsonlPath });
                }
                throw error; // Re-throw other errors to be caught by outer try-catch
            }
            const lines = fileContent.trim().split('\n');

            const parsedContextWindow = parseInt(process.env.CONTEXT_WINDOW || '160000', 10);
            const contextWindow = Number.isFinite(parsedContextWindow) ? parsedContextWindow : 160000;
            let inputTokens = 0;
            let cacheCreationTokens = 0;
            let cacheReadTokens = 0;

            // Find the latest assistant message with usage data (scan from end)
            for (let i = lines.length - 1; i >= 0; i--) {
                try {
                    const entry = JSON.parse(lines[i]) as any;

                    // Only count assistant messages which have usage data
                    if (entry.type === 'assistant' && entry.message?.usage) {
                        const usage = entry.message.usage;

                        // Use token counts from latest assistant message only
                        inputTokens = usage.input_tokens || 0;
                        cacheCreationTokens = usage.cache_creation_input_tokens || 0;
                        cacheReadTokens = usage.cache_read_input_tokens || 0;

                        break; // Stop after finding the latest assistant message
                    }
                } catch (parseError) {
                    // Skip lines that can't be parsed
                    continue;
                }
            }

            // Calculate total context usage (excluding output_tokens, as per ccusage)
            const totalUsed = inputTokens + cacheCreationTokens + cacheReadTokens;

            const response: TokenUsageResponse = {
                used: totalUsed,
                total: contextWindow,
                breakdown: {
                    input: inputTokens,
                    cacheCreation: cacheCreationTokens,
                    cacheRead: cacheReadTokens
                }
            };

            res.json(response);
        } catch (error) {
            console.error('Error reading session token usage:', error);
            res.status(500).json({ error: 'Failed to read session token usage' });
        }
    });
}