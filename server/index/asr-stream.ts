/**
 * Streaming ASR WebSocket handler.
 *
 * Bridges browser audio (webm/opus chunks) to DashScope Paraformer
 * via a long-running ffmpeg pipe that converts webm→PCM 16kHz mono.
 *
 * Protocol (client → server):
 *   - JSON { type: "stop" }     — user stopped recording
 *   - Binary frame              — webm/opus audio chunk
 *
 * Protocol (server → client):
 *   - { type: "ready" }                        — pipeline ready
 *   - { type: "partial", text: "...", idx: N } — intermediate result
 *   - { type: "final",   text: "...", idx: N } — confirmed sentence
 *   - { type: "done" }                         — all done
 *   - { type: "error",   message: "..." }      — error
 */

import { spawn, type ChildProcess } from 'child_process';
import { randomUUID } from 'crypto';

import WebSocket from 'ws';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface AsrMessage {
  type: string;
  text?: string;
  idx?: number;
  message?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function isRecord(v: unknown): v is Record<string, any> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function safeJsonParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Per-connection session
// ---------------------------------------------------------------------------

class AsrSession {
  private clientWs: WebSocket;
  private ffmpeg: ChildProcess | null = null;
  private dashScopeWs: WebSocket | null = null;
  private taskId: string = '';
  private sentenceIdx = 0;
  private finished = false;
  private stopped = false;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private pcmBuffer = Buffer.alloc(0);
  private bytesFromClient = 0;
  private bytesToFfmpeg = 0;
  private bytesFromFfmpeg = 0;
  private chunksToDashScope = 0;

  private static readonly IDLE_TIMEOUT_MS = 60_000;
  private static readonly PCM_CHUNK_SIZE = 3200; // 100ms @ 16kHz 16-bit mono

  constructor(ws: WebSocket) {
    this.clientWs = ws;
    this.resetIdleTimer();

    ws.on('message', (data: Buffer, isBinary: boolean) => this.onClientMessage(data, isBinary));
    ws.on('close', () => this.cleanup());
    ws.on('error', () => this.cleanup());

    // Start pipeline immediately — browser connects when ready to record
    void this.startPipeline();
  }

  // ---- Client message handling ----

  private onClientMessage(data: Buffer, isBinary: boolean): void {
    this.resetIdleTimer();

    // Text frame: JSON control messages (e.g. { type: "stop" })
    if (!isBinary) {
      const msg = safeJsonParse(data.toString());
      if (isRecord(msg) && msg.type === 'stop') {
        this.onStop();
      }
      return;
    }

    // Binary frame: webm/opus audio chunk → feed to ffmpeg stdin
    if (!this.stopped && this.ffmpeg?.stdin && !this.ffmpeg.stdin.destroyed) {
      this.bytesFromClient += (data as Buffer).length;
      this.bytesToFfmpeg += (data as Buffer).length;
      this.ffmpeg.stdin.write(data);
    }
  }

  private onStop(): void {
    if (this.stopped) return;
    this.stopped = true;
    console.log(
      `[DEBUG] ASR stream stop: client→${this.bytesFromClient}B, →ffmpeg=${this.bytesToFfmpeg}B, ffmpeg→${this.bytesFromFfmpeg}B, →dashscope=${this.chunksToDashScope} chunks`
    );
    // Close ffmpeg stdin to flush remaining data
    if (this.ffmpeg?.stdin && !this.ffmpeg.stdin.destroyed) {
      this.ffmpeg.stdin.end();
    }
  }

  // ---- Pipeline setup ----

  private async startPipeline(): Promise<void> {
    const apiKey = process.env.DASHSCOPE_API_KEY;
    if (!apiKey) {
      this.sendToClient({ type: 'error', message: 'DASHSCOPE_API_KEY not configured' });
      this.cleanup();
      return;
    }

    try {
      // 1. Start ffmpeg: pipe:0 (stdin=webm) → pipe:1 (stdout=PCM)
      this.ffmpeg = spawn(
        'ffmpeg',
        ['-i', 'pipe:0', '-f', 's16le', '-ar', '16000', '-ac', '1', 'pipe:1'],
        {
          stdio: ['pipe', 'pipe', 'pipe'], // stdin, stdout, stderr
        }
      );

      this.ffmpeg.on('error', (err) => {
        console.log(`[ERROR] ASR stream ffmpeg error: ${err.message}`);
        this.sendToClient({ type: 'error', message: 'Audio conversion failed' });
        this.cleanup();
      });

      // Log ffmpeg stderr for diagnostics
      this.ffmpeg.stderr!.on('data', (chunk: Buffer) => {
        console.log(`[DEBUG] ffmpeg stderr: ${chunk.toString().trim()}`);
      });

      // 2. Read PCM from ffmpeg stdout, buffer into chunks, forward to DashScope
      this.ffmpeg.stdout!.on('data', (chunk: Buffer) => {
        this.bytesFromFfmpeg += chunk.length;
        this.pcmBuffer = Buffer.concat([this.pcmBuffer, chunk]);
        this.flushPcmChunks();
      });

      this.ffmpeg.stdout!.on('end', () => {
        // Flush any remaining PCM data
        if (this.pcmBuffer.length > 0 && this.dashScopeWs?.readyState === WebSocket.OPEN) {
          this.dashScopeWs.send(this.pcmBuffer);
          this.pcmBuffer = Buffer.alloc(0);
        }
        // Send finish-task to DashScope
        this.sendFinishTask();
      });

      // 3. Connect to DashScope WebSocket
      await this.connectDashScope(apiKey);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Pipeline setup failed';
      console.log(`[ERROR] ASR stream pipeline: ${msg}`);
      this.sendToClient({ type: 'error', message: msg });
      this.cleanup();
    }
  }

  private connectDashScope(apiKey: string): Promise<void> {
    const model = process.env.DASHSCOPE_ASR_MODEL || 'paraformer-realtime-v2';
    this.taskId = randomUUID().replace(/-/g, '');

    return new Promise<void>((resolve, reject) => {
      const url = 'wss://dashscope.aliyuncs.com/api-ws/v1/inference';
      this.dashScopeWs = new WebSocket(url, {
        headers: { Authorization: `bearer ${apiKey}` },
      });

      const connectTimeout = setTimeout(() => {
        reject(new Error('DashScope connection timeout'));
      }, 10_000);

      this.dashScopeWs.on('open', () => {
        // Send run-task
        const runTask = {
          header: {
            action: 'run-task',
            task_id: this.taskId,
            streaming: 'duplex',
          },
          payload: {
            task_group: 'audio',
            task: 'asr',
            function: 'recognition',
            model,
            input: {},
            parameters: {
              format: 'pcm',
              sample_rate: 16000,
            },
          },
        };
        this.dashScopeWs!.send(JSON.stringify(runTask));
      });

      this.dashScopeWs.on('message', (raw: Buffer | string) => {
        const str = typeof raw === 'string' ? raw : raw.toString();
        console.log(`[DEBUG] DashScope msg: ${str.substring(0, 200)}`);
        const msg = safeJsonParse(str);
        if (!isRecord(msg) || !isRecord(msg.header)) return;

        const action = msg.header.action || msg.header.event;

        if (action === 'task-started') {
          clearTimeout(connectTimeout);
          console.log(`[INFO] ASR stream: DashScope ready, model=${model}, taskId=${this.taskId}`);
          this.sendToClient({ type: 'ready' });
          resolve();
        } else if (action === 'result-generated') {
          this.onDashScopeResult(msg);
        } else if (action === 'task-finished') {
          this.onDashScopeFinished();
        } else if (action === 'task-failed') {
          const errMsg =
            typeof msg.header.error_message === 'string'
              ? msg.header.error_message
              : 'DashScope ASR failed';
          console.log(`[ERROR] ASR stream: ${errMsg}`);
          this.sendToClient({ type: 'error', message: errMsg });
          this.cleanup();
        }
      });

      this.dashScopeWs.on('error', (err) => {
        clearTimeout(connectTimeout);
        reject(err);
      });

      this.dashScopeWs.on('close', () => {
        if (!this.finished) {
          this.onDashScopeFinished();
        }
      });
    });
  }

  // ---- DashScope result handling ----

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private onDashScopeResult(msg: Record<string, any>): void {
    const payload = isRecord(msg.payload) ? msg.payload : null;
    const output = payload && isRecord(payload.output) ? payload.output : null;
    const sentence = output && isRecord(output.sentence) ? output.sentence : null;
    if (!sentence) return;

    const text = typeof sentence.text === 'string' ? sentence.text : '';
    const sentenceEnd = sentence.end_time !== undefined && sentence.sentence_end === true;

    if (sentenceEnd) {
      this.sendToClient({ type: 'final', text, idx: this.sentenceIdx });
      this.sentenceIdx++;
    } else {
      this.sendToClient({ type: 'partial', text, idx: this.sentenceIdx });
    }
  }

  private onDashScopeFinished(): void {
    if (this.finished) return;
    this.finished = true;
    console.log(
      `[OK] ASR stream: session finished, ${this.sentenceIdx} sentences | client→${this.bytesFromClient}B, ffmpeg→${this.bytesFromFfmpeg}B, ${this.chunksToDashScope} PCM chunks sent`
    );
    this.sendToClient({ type: 'done' });
    this.cleanup();
  }

  private sendFinishTask(): void {
    if (!this.dashScopeWs || this.dashScopeWs.readyState !== WebSocket.OPEN) return;

    this.dashScopeWs.send(
      JSON.stringify({
        header: {
          action: 'finish-task',
          task_id: this.taskId,
          streaming: 'duplex',
        },
        payload: { input: {} },
      })
    );
  }

  // ---- PCM chunk forwarding ----

  private flushPcmChunks(): void {
    while (this.pcmBuffer.length >= AsrSession.PCM_CHUNK_SIZE) {
      const chunk = this.pcmBuffer.subarray(0, AsrSession.PCM_CHUNK_SIZE);
      this.pcmBuffer = this.pcmBuffer.subarray(AsrSession.PCM_CHUNK_SIZE);
      if (this.dashScopeWs?.readyState === WebSocket.OPEN) {
        this.chunksToDashScope++;
        this.dashScopeWs.send(chunk);
      }
    }
  }

  // ---- Utilities ----

  private sendToClient(msg: AsrMessage): void {
    if (this.clientWs.readyState === WebSocket.OPEN) {
      this.clientWs.send(JSON.stringify(msg));
    }
  }

  private resetIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      console.log(`[WARN] ASR stream: idle timeout, closing`);
      this.sendToClient({ type: 'error', message: 'Session timed out' });
      this.cleanup();
    }, AsrSession.IDLE_TIMEOUT_MS);
  }

  private cleanup(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.ffmpeg) {
      this.ffmpeg.stdin?.destroy();
      this.ffmpeg.stdout?.destroy();
      this.ffmpeg.kill();
      this.ffmpeg = null;
    }
    if (this.dashScopeWs) {
      this.dashScopeWs.close();
      this.dashScopeWs = null;
    }
    if (this.clientWs.readyState === WebSocket.OPEN) {
      this.clientWs.close();
    }
  }
}

// ---------------------------------------------------------------------------
// Export handler
// ---------------------------------------------------------------------------

export function handleAsrStreamConnection(ws: WebSocket): void {
  new AsrSession(ws);
}
