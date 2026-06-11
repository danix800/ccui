---
kind: plan
status: done
owner: dingfei
created: 2026-04-03
updated: 2026-04-03
archived_from: docs/plans/2026-04-02-media-mcp-tools-design.md
---

# Media MCP Tools — Design Document

**Date**: 2026-04-02
**Scope**: MCP tools for image/video generation + video understanding, with frontend rendering support

## Overview

Add three MCP tools to the existing `mcp-server/server.py` (Python FastMCP) and update the CCUI frontend to render images and videos inline in chat messages.

### API Provider

**MuleRouter** (`https://api.mulerouter.ai`) — unified API gateway for multiple AI model providers. All generation tasks are async: POST to create task → GET to poll status → result contains URLs.

Auth: `Authorization: Bearer <MULEROUTER_API_KEY>`

## MCP Tools

### 1. `generate_image`

Generate images from text prompts via MuleRouter.

**Parameters:**

| Param             | Type | Default        | Description                                                                             |
| ----------------- | ---- | -------------- | --------------------------------------------------------------------------------------- |
| `prompt`          | str  | required       | Text description (max 2000 chars)                                                       |
| `model`           | str  | `"wan2.6-t2i"` | Model: `wan2.6-t2i`, `nano-banana-pro`, `qwen-image-max`, `nano-banana-2`, `midjourney` |
| `size`            | str  | `"1280*1280"`  | Resolution (model-dependent)                                                            |
| `negative_prompt` | str  | `""`           | Unwanted content description                                                            |
| `n`               | int  | `1`            | Number of images (1-4)                                                                  |

**Model → Endpoint mapping:**

| Model             | Endpoint                                        |
| ----------------- | ----------------------------------------------- |
| `wan2.6-t2i`      | `/vendors/alibaba/v1/wan2.6-t2i/generation`     |
| `nano-banana-pro` | `/vendors/google/v1/nano-banana-pro/generation` |
| `qwen-image-max`  | `/vendors/alibaba/v1/qwen-image-max/generation` |
| `nano-banana-2`   | `/vendors/google/v1/nano-banana-2/generation`   |
| `midjourney`      | `/vendors/midjourney/v1/midjourney/generation`  |

**Return:**

```json
{
  "status": "succeeded",
  "images": ["https://...image1.png", "https://...image2.png"],
  "task_id": "uuid",
  "model": "wan2.6-t2i"
}
```

### 2. `generate_video`

Generate videos from text prompts via MuleRouter.

**Parameters:**

| Param             | Type | Default        | Description                                   |
| ----------------- | ---- | -------------- | --------------------------------------------- |
| `prompt`          | str  | required       | Text description                              |
| `model`           | str  | `"wan2.6-t2v"` | Model: `wan2.6-t2v`, `kling-v3`, `midjourney` |
| `size`            | str  | `"1280*720"`   | Resolution                                    |
| `duration`        | int  | `5`            | Duration in seconds                           |
| `negative_prompt` | str  | `""`           | Unwanted content                              |
| `audio`           | bool | `True`         | Generate audio                                |

**Model → Endpoint mapping:**

| Model        | Endpoint                                                |
| ------------ | ------------------------------------------------------- |
| `wan2.6-t2v` | `/vendors/alibaba/v1/wan2.6-t2v/generation`             |
| `kling-v3`   | `/vendors/klingai/v1/kling-v3/text-to-video/generation` |
| `midjourney` | `/vendors/midjourney/v1/midjourney/video/generation`    |

**Return:**

```json
{
  "status": "succeeded",
  "videos": ["https://...video.mp4"],
  "task_id": "uuid",
  "model": "wan2.6-t2v"
}
```

### 3. `understand_video`

Analyze a local video by extracting frames (for Claude vision) and transcribing audio.

**Parameters:**

| Param            | Type | Default  | Description                          |
| ---------------- | ---- | -------- | ------------------------------------ |
| `video_path`     | str  | required | Local video file path                |
| `frame_interval` | int  | `5`      | Extract one frame every N seconds    |
| `max_frames`     | int  | `5`      | Max frames to extract (Claude limit) |
| `transcribe`     | bool | `True`   | Whether to transcribe audio          |

**Dependencies:**

- `ffmpeg` (local, for frame extraction + audio extraction)
- Alibaba Cloud DashScope ASR API (reuse existing CCUI config via `DASHSCOPE_API_KEY`)

**Return:**

```json
{
  "video_path": "/path/to/video.mp4",
  "duration_seconds": 120.5,
  "metadata": { "resolution": "1920x1080", "fps": 30, "codec": "h264" },
  "frames": [
    { "path": "/tmp/frames/frame_0s.png", "timestamp": 0 },
    { "path": "/tmp/frames/frame_5s.png", "timestamp": 5 }
  ],
  "transcription": "Full transcription text..."
}
```

**Key behavior:** The tool returns frame image paths. Claude will then use its Read tool to view these frames as images, combined with the transcription text, to understand the video content.

## Shared Infrastructure

### MuleRouter Client

A reusable async helper class within `mcp-server/server.py`:

```python
class MuleRouterClient:
    BASE_URL = "https://api.mulerouter.ai"

    async def create_task(self, endpoint: str, payload: dict) -> str:
        """POST to create async task, return task_id"""

    async def poll_task(self, endpoint: str, task_id: str,
                        timeout: int = 300, interval: int = 3) -> dict:
        """GET poll until succeeded/failed, return result"""

    async def generate(self, endpoint: str, payload: dict,
                       timeout: int = 300) -> dict:
        """create_task + poll_task combo"""
```

### Polling Strategy

- Image generation: poll every 3s, timeout 120s
- Video generation: poll every 5s, timeout 600s (videos take longer)
- Task status transitions: `queued` → `running` → `succeeded` | `failed`

## Frontend Changes

### 1. Media URL Detection in Tool Results

When a tool result contains URLs ending in image/video extensions, render them inline.

**Detection logic** in message rendering:

- Image URLs: `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`
- Video URLs: `.mp4`, `.webm`, `.mov`

### 2. Image Inline Rendering

Render image URLs from tool results as clickable thumbnails (reuse existing `ImagePreviewModal`).

### 3. Video Player Component

New `VideoPlayer` component:

- `<video>` element with native controls
- Supports both remote URLs (generated videos) and local file paths (video understanding)
- Responsive sizing, max-width constraint
- Poster frame (first frame or loading state)

### 4. Local Video File Serving

For `understand_video`, the video is a local file. Need a backend route to serve local video files:

- `GET /api/media/video?path=<encoded_path>` — streams local video file
- Security: validate path is a real video file, restrict to reasonable directories

### 5. Integration Points

- `ToolResultRenderers.tsx` — add media URL detection and rendering
- New `VideoPlayer.tsx` component
- Reuse existing `ImagePreviewModal` for image viewing

## Configuration

| Env Var              | Purpose                                              |
| -------------------- | ---------------------------------------------------- |
| `MULEROUTER_API_KEY` | MuleRouter API authentication                        |
| `DASHSCOPE_API_KEY`  | Alibaba Cloud ASR for video transcription (existing) |

## File Changes

### Backend (mcp-server/)

| File                              | Change                                       |
| --------------------------------- | -------------------------------------------- |
| `mcp-server/server.py`            | Add MuleRouterClient class + 3 new tools     |
| `mcp-server/pyproject.toml`       | No new deps needed (httpx already available) |
| `server/index/file-operations.ts` | Add video file serving route                 |
| `.env.example`                    | Add `MULEROUTER_API_KEY`                     |

### Frontend (src/)

| File                                                   | Change                                 |
| ------------------------------------------------------ | -------------------------------------- |
| `src/features/chat/components/ToolResultRenderers.tsx` | Media URL detection + inline rendering |
| `src/features/chat/components/VideoPlayer.tsx`         | New video player component             |
| `src/features/chat/components/MediaRenderer.tsx`       | Shared media rendering logic           |
