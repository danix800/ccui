---
kind: plan
status: done
owner: dingfei
created: 2026-03-26
updated: 2026-03-26
archived_from: docs/plans/2026-03-25-dashscope-asr-design.md
---

# DashScope Paraformer ASR Integration Design

**Date**: 2026-03-25
**Branch**: feature/speech-to-text
**Status**: Approved

## Goal

Integrate Alibaba Cloud DashScope Paraformer real-time speech recognition as an alternative ASR engine alongside the existing Whisper API. The two engines are selectable via environment variable.

## Background

The current speech-to-text pipeline uses OpenAI Whisper API:

```
Frontend MediaRecorder → FormData POST /api/transcribe → Whisper HTTP API → { text }
```

Whisper's Chinese recognition accuracy (CER ~3.5% on AISHELL-1) is significantly lower than Paraformer (CER ~1.95%). DashScope provides a WebSocket-based real-time recognition API that can accept audio data directly without requiring file URLs or OSS upload.

## Architecture

```
Frontend (no changes)              Backend /api/transcribe
┌──────────────────┐             ┌──────────────────────────────┐
│ MediaRecorder     │── FormData─→│ engine = env.ASR_ENGINE       │
│ Record → Blob     │             │                              │
│                  │             │  ┌── "whisper" (default) ───→ Whisper HTTP API
│                  │◄── { text }─│  │                            │
│                  │             │  └── "dashscope" ────────────→ DashScope WebSocket
└──────────────────┘             └──────────────────────────────┘
```

**Key principle**: Frontend zero changes. Backend dispatches to the selected engine based on `ASR_ENGINE` env var. Both engines return `{ text: "..." }` in the same format. Enhancement modes (prompt/vibe/instructions) remain unchanged.

## DashScope WebSocket Protocol

### Connection

```
URL: wss://dashscope.aliyuncs.com/api-ws/v1/inference
Headers:
  Authorization: Bearer {DASHSCOPE_API_KEY}
```

### Message Flow

```
Client                              Server
  │                                    │
  │─── run-task JSON ─────────────────→│
  │                                    │
  │←── task-started event ─────────────│
  │                                    │
  │─── binary audio frames ──────────→│  (100ms chunks, 3200 bytes each @16kHz)
  │←── result-generated events ────────│  (partial + sentence_end results)
  │    ...                             │
  │                                    │
  │─── finish-task JSON ──────────────→│
  │                                    │
  │←── task-finished event ────────────│
  │                                    │
  │─── close ─────────────────────────→│
```

### run-task Message

```json
{
  "header": {
    "action": "run-task",
    "task_id": "<uuid>",
    "streaming": "duplex"
  },
  "payload": {
    "model": "paraformer-realtime-v2",
    "parameters": {
      "format": "pcm",
      "sample_rate": 16000
    }
  }
}
```

### finish-task Message

```json
{
  "header": {
    "action": "finish-task",
    "task_id": "<same-uuid>",
    "streaming": "duplex"
  }
}
```

### Response Events

- **task-started**: Task initialization successful, safe to send audio.
- **result-generated**: Contains `payload.output.sentence` with:
  - `text`: Recognized text
  - `sentence_end`: Boolean, true when sentence is finalized
  - `begin_time` / `end_time`: Timestamps in ms
- **task-finished**: All processing complete, close connection.
- **task-failed**: Error occurred, read error details and close.

### Available Models

| Model                       | Description                            |
| --------------------------- | -------------------------------------- |
| `paraformer-realtime-v2`    | Recommended, best accuracy for Chinese |
| `paraformer-realtime-v1`    | Previous generation                    |
| `paraformer-realtime-8k-v2` | For 8kHz audio (telephony)             |
| `fun-asr-realtime`          | FunASR-based, multi-language           |

### Supported Audio Formats

`pcm`, `wav`, `mp3`, `opus`, `speex`, `aac`, `amr`

### Key Parameters

| Parameter                      | Description                                     |
| ------------------------------ | ----------------------------------------------- |
| `format`                       | Audio format                                    |
| `sample_rate`                  | Sample rate in Hz                               |
| `language_hints`               | Language codes: zh, en, ja, yue, ko, de, fr, ru |
| `disfluency_removal_enabled`   | Filter filler words (嗯、啊)                    |
| `semantic_punctuation_enabled` | Smart sentence segmentation                     |

## Recognition Mode

**Record-then-send** (not real-time streaming):

1. User holds mic button to record
2. User releases → complete audio blob sent to `/api/transcribe`
3. Backend opens WebSocket to DashScope, sends entire audio, collects results
4. Returns `{ text }` to frontend

This matches the existing Whisper flow exactly. Real-time streaming can be added later.

## Audio Format Handling

Browser MediaRecorder produces webm (opus codec) or mp4. DashScope supports `opus` natively.

**Strategy**:

1. First attempt: send audio as-is with `format: "opus"` (for webm/opus recordings)
2. Fallback: use ffmpeg to convert to PCM 16kHz mono if DashScope rejects the format

The format detection logic:

- `audio/webm; codecs=opus` → try `format: "opus"`
- `audio/mp4` → try `format: "aac"` or convert to PCM
- Other → convert to PCM via ffmpeg

## Configuration

### New Environment Variables

```bash
# ASR engine selection: "whisper" (default) | "dashscope"
ASR_ENGINE=dashscope

# DashScope API key (required when ASR_ENGINE=dashscope)
DASHSCOPE_API_KEY=sk-xxxxx

# DashScope ASR model (optional, default: paraformer-realtime-v2)
DASHSCOPE_ASR_MODEL=paraformer-realtime-v2
```

### Backward Compatibility

- Default engine remains `whisper` — existing deployments unaffected
- All existing Whisper env vars (`OPENAI_API_KEY`, `WHISPER_API_URL`, `WHISPER_MODEL`) continue to work
- Enhancement modes work identically regardless of engine

## File Changes

| File                              | Change                                                           |
| --------------------------------- | ---------------------------------------------------------------- |
| `server/index/file-operations.ts` | Add engine dispatch logic + `transcribeWithDashScope()` function |
| `.env.example`                    | Add `ASR_ENGINE`, `DASHSCOPE_API_KEY`, `DASHSCOPE_ASR_MODEL`     |
| `package.json`                    | Add `ws` dependency (Node.js WebSocket client)                   |

**Frontend: zero changes.**

## Implementation Details

### `transcribeWithDashScope(audioBuffer, mimeType)` Function

```typescript
async function transcribeWithDashScope(audioBuffer: Buffer, mimeType: string): Promise<string> {
  // 1. Determine audio format from mimeType
  // 2. Open WebSocket to wss://dashscope.aliyuncs.com/api-ws/v1/inference
  // 3. Send run-task with model + format + sample_rate
  // 4. Wait for task-started
  // 5. Send audio in 3200-byte chunks (100ms @16kHz PCM)
  // 6. Send finish-task
  // 7. Collect sentence_end texts from result-generated events
  // 8. Wait for task-finished
  // 9. Close WebSocket, return concatenated text
}
```

### Error Handling

- WebSocket connection failure → return 500 with descriptive error
- task-failed event → extract error message, return 500
- Timeout (30s) → close WebSocket, return 500
- Missing DASHSCOPE_API_KEY → return 500 with config error message

### Format Mapping

```typescript
function getDashScopeFormat(mimeType: string): string {
  if (mimeType.includes('opus')) return 'opus';
  if (mimeType.includes('webm')) return 'opus'; // webm usually contains opus
  if (mimeType.includes('mp4')) return 'aac';
  if (mimeType.includes('mp3')) return 'mp3';
  if (mimeType.includes('wav')) return 'wav';
  return 'pcm'; // fallback
}
```

## Testing Plan

1. Set `ASR_ENGINE=dashscope` and `DASHSCOPE_API_KEY` in `.env`
2. Record Chinese speech via mic button
3. Verify transcription returns accurate Chinese text with punctuation
4. Switch to `ASR_ENGINE=whisper`, verify Whisper still works
5. Test with missing `DASHSCOPE_API_KEY` → expect clear error message
6. Test enhancement modes (prompt/vibe) work with DashScope output
