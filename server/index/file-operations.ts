/**
 * File Operations Module
 *
 * Audio transcription, image upload, and token usage endpoints.
 */

import { execFile } from 'child_process';
import { randomUUID } from 'crypto';
import { promises as fsPromises } from 'fs';
import os from 'os';
import path from 'path';

import { getProjectStoragePath } from '@server/claude-sdk/utilities';
import { appSessionDb } from '@server/database/app-sessions';
import { authenticateToken } from '@server/middleware/auth';
import { isRecord } from '@shared/utils/record';

import type { Request, Response, Express } from 'express';
import type { FileFilterCallback as MulterFileFilterCallback } from 'multer';

type OpenAIConstructor = new (opts: { apiKey: string }) => {
  chat: { completions: { create: (args: unknown) => Promise<unknown> } };
};

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return 'Unknown error';
  }
}

function getErrorCode(error: unknown): string | undefined {
  if (!isRecord(error)) return undefined;
  const code = error.code;
  return typeof code === 'string' ? code : undefined;
}

function safeJsonParse(line: string): unknown {
  try {
    const parsed: unknown = JSON.parse(line);
    return parsed;
  } catch {
    return null;
  }
}

function getCompletionText(result: unknown): string | undefined {
  if (!isRecord(result)) return undefined;
  const choices = result.choices;
  if (!Array.isArray(choices) || choices.length === 0) return undefined;
  const choice0 = choices[0];
  if (!isRecord(choice0)) return undefined;
  const message = choice0.message;
  if (!isRecord(message)) return undefined;
  const content = message.content;
  return typeof content === 'string' ? content : undefined;
}

// Helper type to access user from request (set by auth middleware)
type UserInfo = {
  id: string | number;
};

// Extend Request with Multer fields
type AuthenticatedRequest = Request & {
  user?: UserInfo;
  file?: Express.Multer.File;
  files?: Express.Multer.File[];
};

interface ProcessedImage {
  name: string;
  data: string;
  size: number;
  mimeType: string;
}

interface VideoFrame {
  name: string;
  data: string;
  size: number;
}

interface VideoUploadResponse {
  frames: VideoFrame[];
  duration: number;
  frameCount: number;
  transcription: string | null;
  videoPath: string;
}

interface UploadVideosRequest extends AuthenticatedRequest {
  params: {
    projectName: string;
  };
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

type MulterRequest = Request & {
  user?: UserInfo;
  file?: Express.Multer.File;
  files?: Express.Multer.File[];
};

type DestinationCallback = (error: Error | null, destination: string) => void;
type FileNameCallback = (error: Error | null, filename: string) => void;
type FileFilterCallback = MulterFileFilterCallback;

type AsyncRouteHandler<TReq extends Request> = (req: TReq, res: Response) => Promise<unknown>;

function asyncRoute<TReq extends Request>(handler: AsyncRouteHandler<TReq>) {
  return (req: Request, res: Response, next: (err?: unknown) => void): void => {
    void handler(req as TReq, res).catch(next);
  };
}

/**
 * Convert audio buffer to PCM 16kHz mono 16-bit signed little-endian using ffmpeg.
 * Returns the raw PCM buffer.
 */
async function convertToPcm16k(inputBuffer: Buffer, mimeType: string): Promise<Buffer> {
  const ext = mimeType.includes('webm')
    ? '.webm'
    : mimeType.includes('mp4')
      ? '.mp4'
      : mimeType.includes('mp3')
        ? '.mp3'
        : '.wav';
  const tmpInput = path.join(os.tmpdir(), `asr-input-${Date.now()}${ext}`);
  const tmpOutput = path.join(os.tmpdir(), `asr-output-${Date.now()}.pcm`);

  try {
    await fsPromises.writeFile(tmpInput, inputBuffer);

    await new Promise<void>((resolve, reject) => {
      execFile(
        'ffmpeg',
        ['-i', tmpInput, '-f', 's16le', '-ar', '16000', '-ac', '1', '-y', tmpOutput],
        { timeout: 15000 },
        (error) => {
          if (error) reject(new Error(`ffmpeg conversion failed: ${error.message}`));
          else resolve();
        }
      );
    });

    return await fsPromises.readFile(tmpOutput);
  } finally {
    await fsPromises.unlink(tmpInput).catch(() => {});
    await fsPromises.unlink(tmpOutput).catch(() => {});
  }
}

async function transcribeWithDashScope(fileBuffer: Buffer, fileMimetype: string): Promise<string> {
  const apiKey = process.env.DASHSCOPE_API_KEY;
  if (!apiKey) {
    throw new Error(
      'DashScope API key not configured. Please set DASHSCOPE_API_KEY in server environment.'
    );
  }

  const model = process.env.DASHSCOPE_ASR_MODEL || 'paraformer-realtime-v2';
  const taskId = randomUUID().replace(/-/g, '');

  // Convert to PCM 16kHz mono — DashScope requires raw PCM frames
  const pcmBuffer = await convertToPcm16k(fileBuffer, fileMimetype);
  const format = 'pcm';
  const durationSec = (pcmBuffer.length / 32000).toFixed(1);

  console.log(`[INFO] DashScope ASR: model=${model}, ${durationSec}s audio, taskId=${taskId}`);

  const { default: WebSocket } = await import('ws');

  return new Promise<string>((resolve, reject) => {
    const ws = new WebSocket('wss://dashscope.aliyuncs.com/api-ws/v1/inference', {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });

    const sentences: string[] = [];
    let finished = false;

    const timeout = setTimeout(() => {
      if (!finished) {
        finished = true;
        ws.close();
        reject(new Error('DashScope ASR timeout (30s)'));
      }
    }, 30000);

    ws.on('open', () => {
      const runTask = {
        header: {
          action: 'run-task',
          task_id: taskId,
          streaming: 'duplex',
        },
        payload: {
          task_group: 'audio',
          task: 'asr',
          function: 'recognition',
          model,
          input: {},
          parameters: {
            format,
            sample_rate: 16000,
          },
        },
      };
      ws.send(JSON.stringify(runTask));
    });

    ws.on('message', (data: Buffer | string) => {
      const raw = typeof data === 'string' ? data : data.toString();
      const msg = safeJsonParse(raw);
      if (!isRecord(msg) || !isRecord(msg.header)) return;

      const action = msg.header.action || msg.header.event;

      if (action === 'task-started') {
        const chunkSize = 3200; // 100ms @ 16kHz 16-bit mono

        const sendChunks = async () => {
          for (let i = 0; i < pcmBuffer.length; i += chunkSize) {
            const chunk = pcmBuffer.subarray(i, i + chunkSize);
            ws.send(chunk);
            if (i + chunkSize < pcmBuffer.length) {
              await new Promise((r) => setTimeout(r, 20));
            }
          }

          // Brief pause before finish-task to let server process last chunks
          await new Promise((r) => setTimeout(r, 200));

          // Send finish-task
          const finishTask = {
            header: {
              action: 'finish-task',
              task_id: taskId,
              streaming: 'duplex',
            },
            payload: {
              input: {},
            },
          };
          ws.send(JSON.stringify(finishTask));
        };

        void sendChunks();
      } else if (action === 'result-generated') {
        const payload = isRecord(msg.payload) ? msg.payload : null;
        const output = payload && isRecord(payload.output) ? payload.output : null;
        const sentence = output && isRecord(output.sentence) ? output.sentence : null;
        if (sentence && sentence.sentence_end === true && typeof sentence.text === 'string') {
          sentences.push(sentence.text);
        }
      } else if (action === 'task-finished') {
        finished = true;
        clearTimeout(timeout);
        ws.close();
        const result = sentences.join('');
        console.log(`[OK] DashScope ASR: "${result}"`);
        resolve(result);
      } else if (action === 'task-failed') {
        finished = true;
        clearTimeout(timeout);
        ws.close();
        const header = msg.header;
        const errMsg =
          typeof header.error_message === 'string'
            ? header.error_message
            : 'DashScope ASR task failed';
        console.log(`[ERROR] DashScope ASR: ${errMsg}`);
        reject(new Error(errMsg));
      }
    });

    ws.on('error', (err: Error) => {
      if (!finished) {
        finished = true;
        clearTimeout(timeout);
        reject(new Error(`DashScope WebSocket error: ${err.message}`));
      }
    });

    ws.on('close', () => {
      if (!finished) {
        finished = true;
        clearTimeout(timeout);
        resolve(sentences.join(''));
      }
    });
  });
}

async function transcribeWithWhisper(
  fileBuffer: Buffer,
  fileMimetype: string,
  fileOriginalname: string
): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'OpenAI API key not configured. Please set OPENAI_API_KEY in server environment.'
    );
  }

  const baseUrl = (
    process.env.WHISPER_API_URL ||
    process.env.OPENAI_BASE_URL ||
    'https://api.openai.com/v1'
  ).replace(/\/+$/, '');
  const transcriptionUrl = `${baseUrl}/audio/transcriptions`;

  const fileBlob = new Blob([new Uint8Array(fileBuffer)], {
    type: fileMimetype,
  });

  const envModel = process.env.WHISPER_MODEL;
  const modelCandidates = envModel
    ? [envModel]
    : ['whisper-1', 'whisper-large-v3', 'whisper-large-v2', 'whisper-large'];

  let lastError = '';
  let transcribedText = '';

  for (const model of modelCandidates) {
    const formData = new FormData();
    formData.append('file', fileBlob, fileOriginalname);
    formData.append('model', model);
    formData.append('response_format', 'json');

    const response = await fetch(transcriptionUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: formData,
    });

    if (response.ok) {
      const data: unknown = await response.json();
      const text = isRecord(data) ? data.text : undefined;
      transcribedText = typeof text === 'string' ? text : '';
      if (envModel !== model) {
        console.log(
          `[INFO] Whisper model "${model}" works. Set WHISPER_MODEL=${model} to skip probing.`
        );
      }
      break;
    }

    const errorData: unknown = await response.json().catch(() => null);
    const errorMessage = (() => {
      if (!isRecord(errorData)) return `Whisper API error: ${response.status}`;
      const err = errorData.error;
      if (!isRecord(err)) return `Whisper API error: ${response.status}`;
      return typeof err.message === 'string'
        ? err.message
        : `Whisper API error: ${response.status}`;
    })();

    const isModelError =
      errorMessage.toLowerCase().includes('model') ||
      errorMessage.toLowerCase().includes('channel');
    if (isModelError && modelCandidates.indexOf(model) < modelCandidates.length - 1) {
      console.log(`[INFO] Whisper model "${model}" not available, trying next...`);
      lastError = errorMessage;
      continue;
    }

    throw new Error(errorMessage);
  }

  if (!transcribedText && lastError) {
    throw new Error(`No working Whisper model found. Last error: ${lastError}`);
  }

  return transcribedText;
}

/**
 * Mount file operation routes on the Express app
 */
export function mountFileOperationRoutes(app: Express): void {
  // Audio transcription endpoint
  app.post(
    '/api/transcribe',
    authenticateToken,
    asyncRoute(async (req: TranscriptionRequest, res: Response) => {
      try {
        const multer = (await import('multer')).default;
        const upload = multer({ storage: multer.memoryStorage() });

        // Handle multipart form data
        upload.single('audio')(req, res, async (_err: unknown) => {
          if (_err) {
            return res.status(400).json({ error: 'Failed to process audio file' });
          }

          if (!req.file) {
            return res.status(400).json({ error: 'No audio file provided' });
          }

          try {
            const engine = process.env.ASR_ENGINE || 'dashscope';

            let transcribedText: string;
            if (engine === 'dashscope') {
              transcribedText = await transcribeWithDashScope(req.file.buffer, req.file.mimetype);
            } else {
              transcribedText = await transcribeWithWhisper(
                req.file.buffer,
                req.file.mimetype,
                req.file.originalname
              );
            }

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
              const enhanceApiKey = process.env.OPENAI_API_KEY;
              if (!enhanceApiKey) {
                return res.json({ text: transcribedText });
              }
              const openaiModule = (await import('openai')) as { default: OpenAIConstructor };
              const openai = new openaiModule.default({ apiKey: enhanceApiKey });

              let prompt: string;
              let systemMessage: string;
              let temperature = 0.7;
              const maxTokens = 800;

              switch (mode) {
                case 'prompt':
                  systemMessage =
                    'You are an expert prompt engineer who creates clear, detailed, and effective prompts.';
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
                  systemMessage =
                    'You are a helpful assistant that formats ideas into clear, actionable instructions for AI agents.';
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
                    { role: 'user', content: prompt },
                  ],
                  temperature: temperature,
                  max_tokens: maxTokens,
                });

                transcribedText = getCompletionText(completion) || transcribedText;
              }
            } catch (_gptError) {
              console.error('GPT processing error:', _gptError);
              // Fall back to original transcription if GPT fails
            }

            res.json({ text: transcribedText });
          } catch (_error: unknown) {
            console.error('Transcription error:', _error);
            res.status(500).json({ error: getErrorMessage(_error) });
          }
        });
      } catch (_error) {
        console.error('Endpoint error:', _error);
        res.status(500).json({ error: 'Internal server error' });
      }
    })
  );

  app.get(
    '/api/asr-config',
    authenticateToken,
    asyncRoute(async (_req: Request, res: Response) => {
      res.json({ engine: process.env.ASR_ENGINE || 'dashscope' });
    })
  );

  // Image upload endpoint
  app.post(
    '/api/projects/:projectName/upload-images',
    authenticateToken,
    asyncRoute(async (req: UploadImagesRequest, res: Response) => {
      try {
        const multer = (await import('multer')).default;
        const fs = (await import('fs')).promises;

        // Configure multer for image uploads
        const storage = multer.diskStorage({
          destination: async (
            req: Request,
            _file: Express.Multer.File,
            cb: DestinationCallback
          ) => {
            const authReq = req as MulterRequest;
            const uploadDir = path.join(os.tmpdir(), 'claude-ui-uploads', String(authReq.user?.id));
            await fs.mkdir(uploadDir, { recursive: true });
            cb(null, uploadDir);
          },
          filename: (_req: Request, file: Express.Multer.File, cb: FileNameCallback) => {
            const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
            const sanitizedName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
            cb(null, uniqueSuffix + '-' + sanitizedName);
          },
        });

        const fileFilter = (req: Request, file: Express.Multer.File, cb: FileFilterCallback) => {
          void req;
          const allowedMimes = [
            'image/jpeg',
            'image/png',
            'image/gif',
            'image/webp',
            'image/svg+xml',
          ];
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
            files: 5,
          },
        });

        // Handle multipart form data
        upload.array('images', 5)(req, res, async (_err: unknown) => {
          if (_err) {
            return res.status(400).json({ error: getErrorMessage(_err) });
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
                  mimeType: mimeType,
                };
              })
            );

            res.json({ images: processedImages });
          } catch (_error) {
            console.error('Error processing images:', _error);
            // Clean up any remaining files
            await Promise.all(req.files!.map((f) => fs.unlink(f.path).catch(() => {})));
            res.status(500).json({ error: 'Failed to process images' });
          }
        });
      } catch (_error) {
        console.error('Error in image upload endpoint:', _error);
        res.status(500).json({ error: 'Internal server error' });
      }
    })
  );

  // Video upload + frame extraction endpoint
  app.post(
    '/api/projects/:projectName/upload-videos',
    authenticateToken,
    asyncRoute(async (req: UploadVideosRequest, res: Response) => {
      try {
        const multer = (await import('multer')).default;
        const fs = (await import('fs')).promises;

        const storage = multer.diskStorage({
          destination: async (
            req: Request,
            _file: Express.Multer.File,
            cb: DestinationCallback
          ) => {
            const authReq = req as MulterRequest;
            const uploadDir = path.join(os.tmpdir(), 'claude-ui-uploads', String(authReq.user?.id));
            await fs.mkdir(uploadDir, { recursive: true });
            cb(null, uploadDir);
          },
          filename: (_req: Request, file: Express.Multer.File, cb: FileNameCallback) => {
            const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
            const sanitizedName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
            cb(null, uniqueSuffix + '-' + sanitizedName);
          },
        });

        const fileFilter = (req: Request, file: Express.Multer.File, cb: FileFilterCallback) => {
          void req;
          const allowedMimes = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-msvideo'];
          if (allowedMimes.includes(file.mimetype)) {
            cb(null, true);
          } else {
            cb(new Error('Invalid file type. Only MP4, WebM, MOV, and AVI are allowed.'));
          }
        };

        const upload = multer({
          storage,
          fileFilter,
          limits: {
            fileSize: 100 * 1024 * 1024, // 100MB
            files: 1,
          },
        });

        upload.single('video')(req, res, async (_err: unknown) => {
          if (_err) {
            return res.status(400).json({ error: getErrorMessage(_err) });
          }

          if (!req.file) {
            return res.status(400).json({ error: 'No video file provided' });
          }

          const videoPath = req.file.path;

          try {
            // Get video duration via ffprobe
            let duration = 0;
            try {
              const durationResult = await new Promise<string>((resolve, reject) => {
                execFile(
                  'ffprobe',
                  ['-v', 'quiet', '-show_entries', 'format=duration', '-of', 'csv=p=0', videoPath],
                  { timeout: 15000 },
                  (error, stdout) => {
                    if (error) reject(error);
                    else resolve(stdout.trim());
                  }
                );
              });
              duration = parseFloat(durationResult) || 0;
            } catch (_probeErr) {
              console.log('[WARN] ffprobe failed, proceeding with default frame extraction');
            }

            // Dynamic frame count based on video duration:
            //   <10s  → 1 frame/sec (min 2)
            //   10-60s → 1 frame per 2s
            //   1-5min → 1 frame per 5s
            //   >5min  → 1 frame per 10s
            // Capped at 30 frames to limit token usage.
            const MAX_FRAMES = 30;
            let maxFrames: number;
            if (duration <= 0) {
              maxFrames = 8; // fallback when duration unknown
            } else if (duration <= 10) {
              maxFrames = Math.max(2, Math.ceil(duration));
            } else if (duration <= 60) {
              maxFrames = Math.ceil(duration / 2);
            } else if (duration <= 300) {
              maxFrames = Math.ceil(duration / 5);
            } else {
              maxFrames = Math.ceil(duration / 10);
            }
            maxFrames = Math.min(maxFrames, MAX_FRAMES);

            console.log(`[VIDEO] duration=${duration.toFixed(1)}s, extracting ${maxFrames} frames`);

            // Extract frames using ffmpeg with scene change detection + uniform fallback
            const tmpFrameDir = path.join(os.tmpdir(), `claude-ui-frames-${Date.now()}`);
            await fs.mkdir(tmpFrameDir, { recursive: true });

            const framePattern = path.join(tmpFrameDir, 'frame_%04d.jpg');
            const ffmpegArgs: string[] = [];

            if (duration > 0 && maxFrames > 1) {
              // Uniform sampling at calculated intervals, downscaled to max 640px width
              const interval = duration / maxFrames;
              ffmpegArgs.push(
                '-i',
                videoPath,
                '-vf',
                `fps=1/${interval.toFixed(2)},scale='min(640,iw)':-1`,
                '-frames:v',
                String(maxFrames),
                '-q:v',
                '3',
                framePattern
              );
            } else {
              ffmpegArgs.push(
                '-i',
                videoPath,
                '-vf',
                `scale='min(640,iw)':-1`,
                '-frames:v',
                String(maxFrames),
                '-q:v',
                '3',
                framePattern
              );
            }

            await new Promise<void>((resolve, reject) => {
              execFile('ffmpeg', ffmpegArgs, { timeout: 60000 }, (error) => {
                if (error) reject(new Error(`ffmpeg frame extraction failed: ${error.message}`));
                else resolve();
              });
            });

            // Read extracted frames and convert to base64
            const frameFiles = (await fs.readdir(tmpFrameDir))
              .filter((f) => f.startsWith('frame_') && f.endsWith('.jpg'))
              .sort()
              .slice(0, maxFrames);

            const frames: VideoFrame[] = await Promise.all(
              frameFiles.map(async (filename): Promise<VideoFrame> => {
                const framePath = path.join(tmpFrameDir, filename);
                const buffer = await fs.readFile(framePath);
                return {
                  name: filename,
                  data: `data:image/jpeg;base64,${buffer.toString('base64')}`,
                  size: buffer.length,
                };
              })
            );

            // Clean up temp frame files
            await Promise.all(
              frameFiles.map((f) => fs.unlink(path.join(tmpFrameDir, f)).catch(() => {}))
            );
            await fs.rmdir(tmpFrameDir).catch(() => {});

            // Save video file to persistent storage (so it survives page refresh)
            // Use project path from query or a default
            const cwd = typeof req.query?.cwd === 'string' ? req.query.cwd : process.cwd();
            const videoStorageDir = getProjectStoragePath(
              cwd,
              path.join('videos', Date.now().toString())
            );
            await fs.mkdir(videoStorageDir, { recursive: true });
            const storedVideoName = req.file!.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
            const storedVideoPath = path.join(videoStorageDir, storedVideoName);
            await fs.rename(videoPath, storedVideoPath);

            console.log(`[VIDEO] Saved video to persistent storage: ${storedVideoPath}`);

            // Extract audio and transcribe if ASR is configured
            let transcription: string | null = null;
            const asrEngine = process.env.ASR_ENGINE;
            const hasDashScope = !!process.env.DASHSCOPE_API_KEY;
            const hasWhisper = !!process.env.OPENAI_API_KEY;
            if (asrEngine || hasDashScope || hasWhisper) {
              try {
                console.log('[VIDEO] Extracting audio for transcription...');
                // Extract audio from video using ffmpeg
                const audioPath = path.join(os.tmpdir(), `video-audio-${Date.now()}.wav`);
                await new Promise<void>((resolve, reject) => {
                  execFile(
                    'ffmpeg',
                    [
                      '-i',
                      storedVideoPath,
                      '-vn',
                      '-acodec',
                      'pcm_s16le',
                      '-ar',
                      '16000',
                      '-ac',
                      '1',
                      '-y',
                      audioPath,
                    ],
                    { timeout: 30000 },
                    (error) => {
                      if (error)
                        reject(new Error(`ffmpeg audio extraction failed: ${error.message}`));
                      else resolve();
                    }
                  );
                });

                const audioBuffer = await fs.readFile(audioPath);
                await fs.unlink(audioPath).catch(() => {});

                const engine = asrEngine || (hasDashScope ? 'dashscope' : 'whisper');
                if (engine === 'dashscope') {
                  transcription = await transcribeWithDashScope(audioBuffer, 'audio/wav');
                } else {
                  transcription = await transcribeWithWhisper(
                    audioBuffer,
                    'audio/wav',
                    'audio.wav'
                  );
                }
                console.log(
                  `[VIDEO] Transcription result: "${transcription?.substring(0, 100) ?? '(empty)'}"`
                );
              } catch (asrError) {
                console.log(
                  `[VIDEO] Transcription failed (non-fatal): ${getErrorMessage(asrError)}`
                );
                // Continue without transcription - it's optional
              }
            }

            const response: VideoUploadResponse = {
              frames,
              duration,
              frameCount: frames.length,
              transcription,
              videoPath: storedVideoPath,
            };

            console.log(
              `[VIDEO] Upload response: ${frames.length} frames extracted, duration=${duration}s, ` +
                `videoPath=${storedVideoPath}, transcription=${transcription ? 'yes' : 'no'}`
            );

            res.json(response);
          } catch (_error) {
            console.error('Error processing video:', _error);
            // Clean up - videoPath may or may not still exist at this point
            await fs.unlink(videoPath).catch(() => {});
            res.status(500).json({ error: 'Failed to process video' });
          }
        });
      } catch (_error) {
        console.error('Error in video upload endpoint:', _error);
        res.status(500).json({ error: 'Internal server error' });
      }
    })
  );

  // Get token usage for a specific session
  app.get(
    '/api/projects/:projectName/sessions/:sessionId/token-usage',
    authenticateToken,
    asyncRoute(async (req: TokenUsageRequest, res: Response) => {
      try {
        const { sessionId } = req.params;
        const projectName = req.params.projectName;
        const { provider = 'claude' } = req.query;
        const homeDir = os.homedir();

        // Allow only safe characters in sessionId
        let safeSessionId = String(sessionId).replace(/[^a-zA-Z0-9._-]/g, '');
        if (!safeSessionId) {
          return res.status(400).json({ error: 'Invalid sessionId' });
        }

        // Resolve app-* session IDs to provider session IDs via database
        if (safeSessionId.startsWith('app-')) {
          const appSession = appSessionDb.getAppSession(safeSessionId);
          if (appSession?.provider_session_id) {
            safeSessionId = appSession.provider_session_id;
          }
        }

        // Handle Cursor sessions - they use SQLite and don't have token usage info
        if (provider === 'cursor') {
          const response: TokenUsageResponse = {
            used: 0,
            total: 0,
            breakdown: { input: 0, cacheCreation: 0, cacheRead: 0 },
            unsupported: true,
            message: 'Token usage tracking not available for Cursor sessions',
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
            } catch (_error) {
              // Skip directories we can't read
            }
            return null;
          };

          const sessionFilePath = await findSessionFile(codexSessionsDir);

          if (!sessionFilePath) {
            return res
              .status(404)
              .json({ error: 'Codex session file not found', sessionId: safeSessionId });
          }

          // Read and parse the Codex JSONL file
          let fileContent: string;
          try {
            fileContent = await fsPromises.readFile(sessionFilePath, 'utf8');
          } catch (error: unknown) {
            if (getErrorCode(error) === 'ENOENT') {
              return res
                .status(404)
                .json({ error: 'Session file not found', path: sessionFilePath });
            }
            throw error;
          }
          const lines = fileContent.trim().split('\n');
          let totalTokens = 0;
          let contextWindow = 200000; // Default for Codex/OpenAI

          // Find the latest token_count event with info (scan from end)
          for (let i = lines.length - 1; i >= 0; i--) {
            const entry = safeJsonParse(lines[i]);
            if (!isRecord(entry)) continue;

            // Codex stores token info in event_msg with type: "token_count"
            if (entry.type !== 'event_msg') continue;
            const payload = isRecord(entry.payload) ? entry.payload : null;
            if (!payload || payload.type !== 'token_count') continue;
            const info = isRecord(payload.info) ? payload.info : null;
            if (!info) continue;

            const totalUsage = isRecord(info.total_token_usage) ? info.total_token_usage : null;
            if (totalUsage && typeof totalUsage.total_tokens === 'number') {
              totalTokens = totalUsage.total_tokens;
            }
            if (typeof info.model_context_window === 'number') {
              contextWindow = info.model_context_window;
            }
            break; // Stop after finding the latest token count
          }

          const response: TokenUsageResponse = {
            used: totalTokens,
            total: contextWindow,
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
        } catch (error: unknown) {
          if (getErrorCode(error) === 'ENOENT') {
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
          const entry = safeJsonParse(lines[i]);
          if (!isRecord(entry) || entry.type !== 'assistant') continue;
          const message = isRecord(entry.message) ? entry.message : null;
          const usage = message && isRecord(message.usage) ? message.usage : null;
          if (!usage) continue;

          // Use token counts from latest assistant message only
          inputTokens = typeof usage.input_tokens === 'number' ? usage.input_tokens : 0;
          cacheCreationTokens =
            typeof usage.cache_creation_input_tokens === 'number'
              ? usage.cache_creation_input_tokens
              : 0;
          cacheReadTokens =
            typeof usage.cache_read_input_tokens === 'number' ? usage.cache_read_input_tokens : 0;

          break; // Stop after finding the latest assistant message
        }

        // Calculate total context usage (excluding output_tokens, as per ccusage)
        const totalUsed = inputTokens + cacheCreationTokens + cacheReadTokens;

        const response: TokenUsageResponse = {
          used: totalUsed,
          total: contextWindow,
          breakdown: {
            input: inputTokens,
            cacheCreation: cacheCreationTokens,
            cacheRead: cacheReadTokens,
          },
        };

        res.json(response);
      } catch (_error) {
        console.error('Error reading session token usage:', _error);
        res.status(500).json({ error: 'Failed to read session token usage' });
      }
    })
  );
}
