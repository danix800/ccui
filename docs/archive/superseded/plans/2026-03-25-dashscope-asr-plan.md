---
kind: plan
status: done
owner: dingfei
created: 2026-03-26
updated: 2026-03-26
archived_from: docs/plans/2026-03-25-dashscope-asr-plan.md
---

# DashScope Paraformer ASR Integration Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add DashScope Paraformer as a configurable alternative ASR engine alongside Whisper, selectable via `ASR_ENGINE` env var.

**Architecture:** Backend-only change. The `/api/transcribe` endpoint dispatches to either Whisper (existing) or DashScope (new) based on `ASR_ENGINE`. DashScope uses a WebSocket connection to `wss://dashscope.aliyuncs.com/api-ws/v1/inference` with the Paraformer model. Frontend is unchanged.

**Tech Stack:** Node.js WebSocket (`ws` package, already installed), DashScope WebSocket API

**Design doc:** `docs/plans/2026-03-25-dashscope-asr-design.md`

---

### Task 1: Extract Whisper transcription into a standalone function

**Files:**

- Modify: `server/index/file-operations.ts:154-238`

**Step 1: Extract `transcribeWithWhisper()` function**

Move lines 154-238 (the Whisper-specific transcription logic) into a standalone async function above `mountFileOperationRoutes`. The function signature:

```typescript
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
```

**Step 2: Update the `/api/transcribe` handler to call the extracted function**

Replace lines 154-238 in the route handler with:

```typescript
const engine = process.env.ASR_ENGINE || 'whisper';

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
```

For now, add a placeholder for `transcribeWithDashScope`:

```typescript
async function transcribeWithDashScope(
  _fileBuffer: Buffer,
  _fileMimetype: string
): Promise<string> {
  throw new Error('DashScope ASR not yet implemented');
}
```

**Step 3: Verify the refactoring doesn't break Whisper**

Run: `npm run typecheck`
Expected: PASS (no type errors introduced)

**Step 4: Commit**

```bash
git add server/index/file-operations.ts
git commit -m "refactor: extract transcribeWithWhisper function for engine dispatch"
```

---

### Task 2: Implement `transcribeWithDashScope()`

**Files:**

- Modify: `server/index/file-operations.ts`

**Step 1: Add crypto import at the top of file**

```typescript
import { randomUUID } from 'crypto';
```

**Step 2: Add format mapping helper**

```typescript
function getDashScopeFormat(mimeType: string): string {
  if (mimeType.includes('opus') || mimeType.includes('webm')) return 'opus';
  if (mimeType.includes('mp4') || mimeType.includes('m4a')) return 'aac';
  if (mimeType.includes('mp3') || mimeType.includes('mpeg')) return 'mp3';
  if (mimeType.includes('wav')) return 'wav';
  return 'pcm';
}
```

**Step 3: Implement `transcribeWithDashScope`**

Replace the placeholder with the full implementation:

```typescript
async function transcribeWithDashScope(fileBuffer: Buffer, fileMimetype: string): Promise<string> {
  const apiKey = process.env.DASHSCOPE_API_KEY;
  if (!apiKey) {
    throw new Error(
      'DashScope API key not configured. Please set DASHSCOPE_API_KEY in server environment.'
    );
  }

  const model = process.env.DASHSCOPE_ASR_MODEL || 'paraformer-realtime-v2';
  const format = getDashScopeFormat(fileMimetype);
  const taskId = randomUUID().replace(/-/g, '');

  const { default: WebSocket } = await import('ws');

  return new Promise<string>((resolve, reject) => {
    const ws = new WebSocket('wss://dashscope.aliyuncs.com/api-ws/v1/inference', {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });

    let sentences: string[] = [];
    let finished = false;

    const timeout = setTimeout(() => {
      if (!finished) {
        finished = true;
        ws.close();
        reject(new Error('DashScope ASR timeout (30s)'));
      }
    }, 30000);

    ws.on('open', () => {
      // Send run-task command
      const runTask = {
        header: {
          action: 'run-task',
          task_id: taskId,
          streaming: 'duplex',
        },
        payload: {
          model,
          parameters: {
            format,
            sample_rate: 16000,
          },
        },
      };
      ws.send(JSON.stringify(runTask));
    });

    ws.on('message', (data: Buffer | string) => {
      const msg = safeJsonParse(typeof data === 'string' ? data : data.toString());
      if (!isRecord(msg) || !isRecord(msg.header)) return;

      const action = msg.header.action;

      if (action === 'task-started') {
        // Send audio in chunks
        const chunkSize = 3200; // 100ms @ 16kHz 16-bit mono
        for (let i = 0; i < fileBuffer.length; i += chunkSize) {
          const chunk = fileBuffer.subarray(i, i + chunkSize);
          ws.send(chunk);
        }

        // Send finish-task
        const finishTask = {
          header: {
            action: 'finish-task',
            task_id: taskId,
            streaming: 'duplex',
          },
        };
        ws.send(JSON.stringify(finishTask));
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
        resolve(sentences.join(''));
      } else if (action === 'task-failed') {
        finished = true;
        clearTimeout(timeout);
        ws.close();
        const payload = isRecord(msg.payload) ? msg.payload : null;
        const errMsg =
          payload && typeof payload.message === 'string'
            ? payload.message
            : 'DashScope ASR task failed';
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
```

**Step 4: Verify typecheck passes**

Run: `npm run typecheck`
Expected: PASS

**Step 5: Commit**

```bash
git add server/index/file-operations.ts
git commit -m "feat: implement DashScope Paraformer ASR via WebSocket"
```

---

### Task 3: Update `.env.example` with DashScope config

**Files:**

- Modify: `.env.example`

**Step 1: Add ASR engine section to `.env.example`**

Append after the existing content:

```bash

# =============================================================================
# SPEECH-TO-TEXT (ASR) CONFIGURATION
# =============================================================================

# ASR engine: "whisper" (default) | "dashscope"
# - whisper: Uses OpenAI Whisper API (requires OPENAI_API_KEY)
# - dashscope: Uses Alibaba DashScope Paraformer (requires DASHSCOPE_API_KEY)
# ASR_ENGINE=whisper

# OpenAI Whisper settings (only when ASR_ENGINE=whisper)
# OPENAI_API_KEY=sk-xxxxx
# WHISPER_API_URL=https://api.openai.com/v1
# WHISPER_MODEL=whisper-1

# DashScope Paraformer settings (only when ASR_ENGINE=dashscope)
# DASHSCOPE_API_KEY=sk-xxxxx
# DASHSCOPE_ASR_MODEL=paraformer-realtime-v2
```

**Step 2: Commit**

```bash
git add .env.example
git commit -m "docs: add DashScope ASR config to .env.example"
```

---

### Task 4: Run full quality check and fix any issues

**Step 1: Run full check**

Run: `npm run check`
Expected: PASS (typecheck + lint + format)

**Step 2: Fix any lint/format issues if found**

Run: `npm run lint:fix && npm run format`

**Step 3: Commit fixes if any**

```bash
git add -A
git commit -m "chore: fix lint/format issues"
```

---

### Task 5: Manual testing

**Step 1: Set env vars and restart server**

```bash
# In .env file:
ASR_ENGINE=dashscope
DASHSCOPE_API_KEY=<your-key>
```

Then restart: `npm run dev:stop && npm run dev:start`

**Step 2: Test DashScope Chinese recognition**

- Open the UI in browser
- Click the mic button, speak a Chinese sentence
- Verify transcription returns accurate Chinese text

**Step 3: Test Whisper fallback**

```bash
# Change to whisper mode:
ASR_ENGINE=whisper
```

Restart and verify Whisper still works as before.

**Step 4: Test error handling**

- Remove `DASHSCOPE_API_KEY` → should get clear error message
- Set invalid key → should get auth error from DashScope
