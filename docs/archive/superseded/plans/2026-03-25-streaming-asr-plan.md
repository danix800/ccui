---
kind: plan
status: done
owner: dingfei
created: 2026-03-25
updated: 2026-03-25
archived_from: docs/plans/2026-03-25-streaming-asr-plan.md
---

# Streaming ASR Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace record-then-send ASR with real-time streaming recognition via WebSocket, showing text in the textarea as the user speaks.

**Architecture:** Browser MediaRecorder sends webm chunks over WebSocket to server. Server pipes them through a long-running ffmpeg process (webm→PCM), forwards PCM to DashScope WebSocket, and relays partial/final recognition results back to the browser.

**Tech Stack:** WebSocket (ws), ffmpeg (child_process.spawn pipe mode), DashScope Paraformer realtime API, React hooks, MediaRecorder API.

**Design Doc:** `docs/plans/2026-03-25-streaming-asr-design.md`

---

### Task 1: Add `/api/asr-config` endpoint

**Files:**

- Modify: `server/index/file-operations.ts` (inside `mountFileOperationRoutes`, after the transcribe route ~line 542)

**Step 1: Add the endpoint**

Inside `mountFileOperationRoutes()`, after the existing `/api/transcribe` route block, add:

```typescript
app.get(
  '/api/asr-config',
  authenticateToken,
  asyncRoute(async (_req: Request, res: Response) => {
    res.json({ engine: process.env.ASR_ENGINE || 'whisper' });
  })
);
```

**Step 2: Verify**

Run: `npm run check`
Expected: PASS

**Step 3: Commit**

```bash
git add server/index/file-operations.ts
git commit -m "feat(speech): add /api/asr-config endpoint"
```

---

### Task 2: Create `server/index/asr-stream.ts` — WebSocket ASR bridge

This is the core server component. It handles one WebSocket connection per streaming session, managing an ffmpeg pipe process and a DashScope WebSocket connection.

**Files:**

- Create: `server/index/asr-stream.ts`

**Step 1: Write the module**

```typescript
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
  private sentenceIdx = 0;
  private finished = false;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private pcmBuffer = Buffer.alloc(0);

  private static readonly IDLE_TIMEOUT_MS = 60_000;
  private static readonly PCM_CHUNK_SIZE = 3200; // 100ms @ 16kHz 16-bit mono

  constructor(ws: WebSocket) {
    this.clientWs = ws;
    this.resetIdleTimer();

    ws.on('message', (data: Buffer | string) => this.onClientMessage(data));
    ws.on('close', () => this.cleanup());
    ws.on('error', () => this.cleanup());

    // Start pipeline immediately — browser connects when ready to record
    void this.startPipeline();
  }

  // ---- Client message handling ----

  private onClientMessage(data: Buffer | string): void {
    this.resetIdleTimer();

    if (typeof data === 'string') {
      const msg = safeJsonParse(data);
      if (isRecord(msg) && msg.type === 'stop') {
        this.onStop();
      }
      return;
    }

    // Binary: webm/opus audio chunk → feed to ffmpeg stdin
    if (this.ffmpeg?.stdin && !this.ffmpeg.stdin.destroyed) {
      this.ffmpeg.stdin.write(data);
    }
  }

  private onStop(): void {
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
          stdio: ['pipe', 'pipe', 'ignore'], // stdin, stdout, stderr(ignore)
        }
      );

      this.ffmpeg.on('error', (err) => {
        console.log(`[ERROR] ASR stream ffmpeg error: ${err.message}`);
        this.sendToClient({ type: 'error', message: 'Audio conversion failed' });
        this.cleanup();
      });

      // 2. Read PCM from ffmpeg stdout, buffer into chunks, forward to DashScope
      this.ffmpeg.stdout!.on('data', (chunk: Buffer) => {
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
    const taskId = randomUUID().replace(/-/g, '');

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
              format: 'pcm',
              sample_rate: 16000,
            },
          },
        };
        this.dashScopeWs!.send(JSON.stringify(runTask));
      });

      this.dashScopeWs.on('message', (raw: Buffer | string) => {
        const str = typeof raw === 'string' ? raw : raw.toString();
        const msg = safeJsonParse(str);
        if (!isRecord(msg) || !isRecord(msg.header)) return;

        const action = msg.header.action || msg.header.event;

        if (action === 'task-started') {
          clearTimeout(connectTimeout);
          console.log(`[INFO] ASR stream: DashScope ready, model=${model}, taskId=${taskId}`);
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
    console.log(`[OK] ASR stream: session finished, ${this.sentenceIdx} sentences`);
    this.sendToClient({ type: 'done' });
    this.cleanup();
  }

  private sendFinishTask(): void {
    if (!this.dashScopeWs || this.dashScopeWs.readyState !== WebSocket.OPEN) return;

    const taskId = randomUUID().replace(/-/g, '');
    this.dashScopeWs.send(
      JSON.stringify({
        header: {
          action: 'finish-task',
          task_id: taskId,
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
```

**Step 2: Verify**

Run: `npm run check`
Expected: PASS

**Step 3: Commit**

```bash
git add server/index/asr-stream.ts
git commit -m "feat(speech): add streaming ASR WebSocket bridge"
```

---

### Task 3: Register ASR WebSocket route in server

**Files:**

- Modify: `server/index/ws-connection-manager.ts` (~line 469-476, the `wss.on('connection')` handler)
- Modify: `server/index.ts` (~line 75, `createWebSocketServer` call)

**Step 1: Update `createWebSocketServer` signature**

In `server/index/ws-connection-manager.ts`, find the `createWebSocketServer` function signature (~line 409). Add a third handler parameter:

```typescript
export function createWebSocketServer(
  server: HttpServer,
  handleChatConnection: (ws: WebSocket) => void,
  handleShellConnection: (ws: WebSocket) => void,
  handleAsrConnection: (ws: WebSocket) => void
): WebSocketServer;
```

**Step 2: Add pathname dispatch**

In the `wss.on('connection')` handler (~line 469-476), add a new branch:

```typescript
} else if (pathname === '/asr') {
  handleAsrConnection(ws);
}
```

After the existing `/shell` and `/ws` checks.

**Step 3: Pass handler from `server/index.ts`**

In `server/index.ts`, import the ASR handler and pass it to `createWebSocketServer`:

```typescript
import { handleAsrStreamConnection } from '@server/index/asr-stream';
```

Update the `createWebSocketServer` call (~line 75) to pass `handleAsrStreamConnection` as the fourth argument.

**Step 4: Verify**

Run: `npm run check`
Expected: PASS

**Step 5: Commit**

```bash
git add server/index/ws-connection-manager.ts server/index.ts
git commit -m "feat(speech): register /asr WebSocket route"
```

---

### Task 4: Create `useStreamingASR` hook

**Files:**

- Create: `src/hooks/useStreamingASR.ts`

**Step 1: Write the hook**

The hook must export the same interface as `useSpeechRecognition` so callers can swap between them. Key additions: WebSocket connection, `confirmedText` / `pendingText` tracking.

```typescript
/**
 * Streaming ASR hook — real-time speech recognition via WebSocket.
 *
 * Matches the API surface of useSpeechRecognition so callers can
 * switch between the two based on engine config.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

type StreamingState = 'idle' | 'connecting' | 'streaming' | 'stopping';

type SpeechError = 'none' | 'not-allowed' | 'no-speech' | 'network' | 'aborted' | 'unknown';

interface UseStreamingASROptions {
  onResult?: (transcript: string) => void;
  /** Called on each intermediate update while streaming */
  onPartial?: (confirmed: string, pending: string) => void;
}

interface UseStreamingASRReturn {
  isListening: boolean;
  isTranscribing: boolean;
  isSupported: boolean;
  startListening: () => void;
  stopListening: () => void;
  transcript: string;
  error: SpeechError;
}

export function useStreamingASR(options: UseStreamingASROptions = {}): UseStreamingASRReturn {
  const [state, setState] = useState<StreamingState>('idle');
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState<SpeechError>('none');
  const [isSupported, setIsSupported] = useState(true);

  const onResultRef = useRef(options.onResult);
  const onPartialRef = useRef(options.onPartial);
  onResultRef.current = options.onResult;
  onPartialRef.current = options.onPartial;

  const wsRef = useRef<WebSocket | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const confirmedRef = useRef('');
  const pendingRef = useRef('');

  // Check browser support
  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setIsSupported(false);
    }
  }, []);

  const cleanup = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    recorderRef.current = null;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    confirmedRef.current = '';
    pendingRef.current = '';
  }, []);

  const startListening = useCallback(() => {
    if (state !== 'idle') return;
    setState('connecting');
    setError('none');
    setTranscript('');
    confirmedRef.current = '';
    pendingRef.current = '';

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const token = localStorage.getItem('auth-token');
    const wsUrl = `${protocol}//${window.location.host}/asr${token ? `?token=${token}` : ''}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);

      if (msg.type === 'ready') {
        // Pipeline ready — start recording
        navigator.mediaDevices
          .getUserMedia({ audio: true })
          .then((stream) => {
            streamRef.current = stream;

            const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
              ? 'audio/webm;codecs=opus'
              : 'audio/webm';
            const recorder = new MediaRecorder(stream, { mimeType });
            recorderRef.current = recorder;

            recorder.ondataavailable = (e) => {
              if (e.data.size > 0 && ws.readyState === WebSocket.OPEN) {
                ws.send(e.data);
              }
            };

            recorder.start(250); // 250ms timeslice
            setState('streaming');
          })
          .catch(() => {
            setError('not-allowed');
            setState('idle');
            cleanup();
          });
      } else if (msg.type === 'partial') {
        pendingRef.current = msg.text || '';
        const full = confirmedRef.current + pendingRef.current;
        setTranscript(full);
        onPartialRef.current?.(confirmedRef.current, pendingRef.current);
      } else if (msg.type === 'final') {
        confirmedRef.current += msg.text || '';
        pendingRef.current = '';
        const full = confirmedRef.current;
        setTranscript(full);
        onPartialRef.current?.(confirmedRef.current, '');
      } else if (msg.type === 'done') {
        const finalText = confirmedRef.current;
        setTranscript(finalText);
        if (finalText) {
          onResultRef.current?.(finalText);
        }
        cleanup();
        setState('idle');
      } else if (msg.type === 'error') {
        setError('network');
        cleanup();
        setState('idle');
      }
    };

    ws.onerror = () => {
      setError('network');
      cleanup();
      setState('idle');
    };

    ws.onclose = () => {
      if (state !== 'idle') {
        // Unexpected close — finalize what we have
        const finalText = confirmedRef.current;
        if (finalText) {
          setTranscript(finalText);
          onResultRef.current?.(finalText);
        }
        cleanup();
        setState('idle');
      }
    };
  }, [state, cleanup]);

  const stopListening = useCallback(() => {
    if (state !== 'streaming') return;
    setState('stopping');

    // Stop MediaRecorder first so it flushes final chunk
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    // Tell server we're done
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'stop' }));
    }
  }, [state]);

  // Cleanup on unmount
  useEffect(() => {
    return () => cleanup();
  }, [cleanup]);

  return {
    isListening: state === 'streaming' || state === 'connecting',
    isTranscribing: state === 'stopping',
    isSupported,
    startListening,
    stopListening,
    transcript,
    error,
  };
}
```

**Step 2: Verify**

Run: `npm run check`
Expected: PASS

**Step 3: Commit**

```bash
git add src/hooks/useStreamingASR.ts
git commit -m "feat(speech): add useStreamingASR hook for real-time recognition"
```

---

### Task 5: Integrate streaming hook into `InputControls.tsx`

**Files:**

- Modify: `src/features/chat/components/InputControls.tsx`

**Step 1: Add engine detection and hook selection**

At the top of the component, add a state for engine type and fetch it on mount:

```typescript
import { useStreamingASR } from '@/hooks/useStreamingASR';
```

Add a state + effect to detect engine:

```typescript
const [asrEngine, setAsrEngine] = useState<'whisper' | 'dashscope'>('whisper');

useEffect(() => {
  authenticatedFetch('/api/asr-config')
    .then((r) => r.json())
    .then((data) => {
      if (data.engine === 'dashscope') setAsrEngine('dashscope');
    })
    .catch(() => {}); // default to whisper
}, []);
```

**Step 2: Use both hooks, select by engine**

Call both hooks unconditionally (React rules of hooks), but use results from the active one:

```typescript
const whisper = useSpeechRecognition({ onResult: onTranscript });
const streaming = useStreamingASR({ onResult: onTranscript });
const asr = asrEngine === 'dashscope' ? streaming : whisper;

const { isListening, isTranscribing, isSupported, startListening, stopListening, error } = asr;
```

Remove the old direct `useSpeechRecognition` destructuring call (~line 32-35) and replace it with the above.

**Step 3: Verify**

Run: `npm run check`
Expected: PASS

**Step 4: Manual test**

1. Set `ASR_ENGINE=dashscope` in `.env`
2. Run `npm run dev`
3. Open browser, click mic button
4. Speak — text should appear in real-time in the textarea
5. Click mic button again to stop
6. Verify final text is correct

**Step 5: Commit**

```bash
git add src/features/chat/components/InputControls.tsx
git commit -m "feat(speech): integrate streaming ASR into InputControls"
```

---

### Task 6: Integrate streaming hook into `MicButton.tsx`

**Files:**

- Modify: `src/components/MicButton.tsx`

**Step 1: Same pattern as InputControls**

Add engine detection state + effect, import `useStreamingASR`, call both hooks unconditionally, select by engine.

The `MicButton` has a `processing` state for enhancement modes. The streaming hook's `onResult` callback should feed into the same enhancement flow that already exists.

Key difference: `MicButton` calls `transcribeWithWhisper(blob)` directly, while the streaming hook handles transcription internally. When using the streaming hook:

- Recording + transcription is handled by the hook
- The `onResult` callback receives the final transcript
- Enhancement mode (if any) can still run after `onResult`

**Step 2: Verify**

Run: `npm run check`
Expected: PASS

**Step 3: Commit**

```bash
git add src/components/MicButton.tsx
git commit -m "feat(speech): integrate streaming ASR into MicButton"
```

---

### Task 7: End-to-end testing and polish

**Step 1: Test with DashScope engine**

1. Ensure `.env` has `ASR_ENGINE=dashscope` and `DASHSCOPE_API_KEY` set
2. `npm run dev`
3. Open browser, navigate to chat input
4. Click mic → verify "connecting" state shown briefly
5. Speak a sentence → verify text appears in real-time
6. Speak another sentence → verify first sentence stays, second appears
7. Click stop → verify final text is clean with punctuation
8. Submit the message → verify it sends correctly

**Step 2: Test with Whisper engine fallback**

1. Set `ASR_ENGINE=whisper`
2. Restart dev server
3. Click mic → verify old record-then-send behavior still works

**Step 3: Test error cases**

1. Remove `DASHSCOPE_API_KEY` → verify error message shown
2. Deny microphone permission → verify graceful error
3. Kill server mid-recording → verify cleanup (no hung processes)

**Step 4: Run quality checks**

Run: `npm run check`
Expected: PASS with zero errors

**Step 5: Final commit if any polish needed**

```bash
git add -A
git commit -m "fix(speech): polish streaming ASR integration"
```
