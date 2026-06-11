---
kind: plan
status: done
owner: dingfei
created: 2026-03-25
updated: 2026-03-25
archived_from: docs/plans/2026-03-25-streaming-asr-design.md
---

# Streaming ASR Design - Real-time Speech Recognition

**Date**: 2026-03-25
**Status**: Approved

## Goal

Replace the current "record-then-send" ASR flow with real-time streaming recognition, similar to Baidu/WeChat voice input. Text appears in the textarea as the user speaks, with intelligent correction and automatic punctuation.

## Architecture

End-to-end WebSocket streaming pipeline:

```
Browser MediaRecorder → WS → Server ffmpeg (pipe) → DashScope WS
Browser textarea       ← WS ← Server              ← DashScope partial results
```

## Protocol

### Client → Server (WebSocket `/api/asr-stream`)

| Message                            | Type   | Description                              |
| ---------------------------------- | ------ | ---------------------------------------- |
| `{ type: "start", mime?: string }` | JSON   | Begin new recognition session            |
| Binary frame                       | Binary | webm/opus audio chunk from MediaRecorder |
| `{ type: "stop" }`                 | JSON   | User stopped recording                   |

### Server → Client

| Message                                    | Type | Description                                     |
| ------------------------------------------ | ---- | ----------------------------------------------- |
| `{ type: "ready" }`                        | JSON | ffmpeg + DashScope ready, client may send audio |
| `{ type: "partial", text: "...", idx: N }` | JSON | Intermediate result for current sentence        |
| `{ type: "final", text: "...", idx: N }`   | JSON | Confirmed sentence result                       |
| `{ type: "done" }`                         | JSON | All recognition complete                        |
| `{ type: "error", message: "..." }`        | JSON | Error occurred                                  |

## Server Pipeline (`server/index/asr-stream.ts`)

### Connection Lifecycle

1. Client sends `{ type: "start" }`
2. Server spawns ffmpeg: `ffmpeg -i pipe:0 -f s16le -ar 16000 -ac 1 pipe:1`
3. Server opens DashScope WebSocket, sends `run-task`
4. DashScope returns `task-started` → server sends `{ type: "ready" }` to client

### Audio Streaming

5. Client sends binary webm chunks (MediaRecorder timeslice=250ms)
6. Server writes chunks to ffmpeg stdin
7. ffmpeg stdout produces PCM data, server reads 3200-byte chunks (100ms)
8. Server forwards PCM chunks to DashScope WebSocket

### Result Forwarding

9. DashScope `result-generated` with `sentence_end: false` → `{ type: "partial" }`
10. DashScope `result-generated` with `sentence_end: true` → `{ type: "final" }`, idx++

### Shutdown

11. Client sends `{ type: "stop" }`
12. Server closes ffmpeg stdin → ffmpeg flushes remaining PCM → exits
13. Server sends `finish-task` to DashScope
14. DashScope `task-finished` → server sends `{ type: "done" }` → close all

### Resource Management

- Each WS connection holds: 1 ffmpeg process + 1 DashScope WS
- Disconnect → kill ffmpeg, close DashScope WS
- 60s idle timeout (no audio data) → auto-cleanup

## Frontend Changes

### New Hook: `useStreamingASR`

State machine: `idle → connecting → streaming → stopping → idle`

- `connecting`: WebSocket to `/api/asr-stream` + mic permission
- `streaming`: recording, sending chunks, receiving results
- `stopping`: user clicked stop, waiting for `done`

### Textarea Integration (Replace Mode)

Two tracked segments:

- `confirmedText`: concatenation of all `final` results (immutable)
- `pendingText`: latest `partial` result (replaced on each update)

Display: `existingInput + confirmedText + pendingText`

On `final`: append text to `confirmedText`, clear `pendingText`
On `partial`: replace `pendingText` entirely

### Engine Detection

- New endpoint `GET /api/asr-config` returns `{ engine: "whisper" | "dashscope" }`
- Frontend checks on mount; if `dashscope`, use `useStreamingASR`; if `whisper`, use existing `useSpeechRecognition`

## File Changes

### New Files

- `server/index/asr-stream.ts` — WebSocket endpoint, ffmpeg pipe, DashScope bridge
- `src/hooks/useStreamingASR.ts` — Streaming ASR React hook

### Modified Files

- `server/index.ts` — Register `/api/asr-stream` WS route
- `server/index/file-operations.ts` — Add `GET /api/asr-config` endpoint
- `src/features/chat/components/InputControls.tsx` — Select hook by engine type
- `src/components/MicButton.tsx` — Select hook by engine type

### Unchanged

- `src/utils/whisper.ts` — Whisper HTTP flow preserved
- `src/hooks/useSpeechRecognition.ts` — Retained for Whisper engine
