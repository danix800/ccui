---
kind: plan
status: done
owner: dingfei
created: 2026-04-03
updated: 2026-04-03
archived_from: docs/plans/2026-04-02-media-mcp-tools-plan.md
---

# Media MCP Tools Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add image/video generation (MuleRouter API) and video understanding (ffmpeg + ASR) MCP tools, with frontend inline rendering of images and videos in chat.

**Architecture:** New Python MCP sub-module `mcp-server/media.py` registers 3 tools on the shared FastMCP instance (same pattern as `notebook.py`). A `MuleRouterClient` class handles async task creation + polling. Frontend adds `MediaRenderer` component for inline images/videos in tool results.

**Tech Stack:** Python (FastMCP, httpx, asyncio), ffmpeg (subprocess), DashScope ASR API, React + TypeScript (VideoPlayer component)

---

### Task 1: MuleRouter Client + `generate_image` tool

**Files:**

- Create: `mcp-server/media.py`
- Modify: `mcp-server/server.py` (add import + register call at bottom)
- Modify: `.env.example` (add `MULEROUTER_API_KEY`)

**Step 1: Create `mcp-server/media.py` with MuleRouterClient and `generate_image`**

```python
"""
Media MCP Tools — Image/Video generation + Video understanding.

Sub-module registered by server.py (same pattern as notebook.py).
"""

import asyncio
import json
import os
import subprocess
import tempfile
from typing import Optional

import httpx


# ---------------------------------------------------------------------------
# MuleRouter async client
# ---------------------------------------------------------------------------

class MuleRouterClient:
    """Thin async wrapper around MuleRouter's async-task API."""

    BASE_URL = "https://api.mulerouter.ai"

    # model-slug → (vendor-path, extra-defaults)
    IMAGE_MODELS = {
        "wan2.6-t2i":       "/vendors/alibaba/v1/wan2.6-t2i/generation",
        "nano-banana-pro":  "/vendors/google/v1/nano-banana-pro/generation",
        "qwen-image-max":   "/vendors/alibaba/v1/qwen-image-max/generation",
        "nano-banana-2":    "/vendors/google/v1/nano-banana-2/generation",
        "midjourney":       "/vendors/midjourney/v1/midjourney/generation",
    }

    VIDEO_MODELS = {
        "wan2.6-t2v":  "/vendors/alibaba/v1/wan2.6-t2v/generation",
        "kling-v3":    "/vendors/klingai/v1/kling-v3/text-to-video/generation",
        "midjourney":  "/vendors/midjourney/v1/midjourney/video/generation",
    }

    def __init__(self, api_key: str):
        self.api_key = api_key

    def _headers(self):
        return {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

    async def create_task(self, endpoint: str, payload: dict) -> str:
        """POST to create an async task; returns task_id."""
        async with httpx.AsyncClient() as client:
            resp = await client.post(
                f"{self.BASE_URL}{endpoint}",
                headers=self._headers(),
                json=payload,
                timeout=30.0,
            )
            resp.raise_for_status()
            data = resp.json()
            return data["task_info"]["id"]

    async def poll_task(
        self,
        endpoint: str,
        task_id: str,
        *,
        timeout: int = 300,
        interval: int = 3,
    ) -> dict:
        """GET poll until succeeded / failed; returns full response body."""
        url = f"{self.BASE_URL}{endpoint}/{task_id}"
        deadline = asyncio.get_event_loop().time() + timeout
        async with httpx.AsyncClient() as client:
            while True:
                resp = await client.get(url, headers=self._headers(), timeout=30.0)
                resp.raise_for_status()
                data = resp.json()
                status = data.get("task_info", {}).get("status", "")
                if status == "succeeded":
                    return data
                if status == "failed":
                    raise RuntimeError(f"Task {task_id} failed: {json.dumps(data)}")
                if asyncio.get_event_loop().time() > deadline:
                    raise TimeoutError(
                        f"Task {task_id} timed out after {timeout}s (last status: {status})"
                    )
                await asyncio.sleep(interval)

    async def generate(
        self, endpoint: str, payload: dict, *, timeout: int = 300, interval: int = 3
    ) -> dict:
        """create_task + poll_task convenience wrapper."""
        task_id = await self.create_task(endpoint, payload)
        return await self.poll_task(
            endpoint, task_id, timeout=timeout, interval=interval
        )


# ---------------------------------------------------------------------------
# Registration (called by server.py)
# ---------------------------------------------------------------------------

def register(mcp_instance, url, headers_fn, log_fn):
    """Register media tools on the shared FastMCP instance."""

    log_fn("media.py registering media tools...")

    api_key = os.environ.get("MULEROUTER_API_KEY", "")
    dashscope_key = os.environ.get("DASHSCOPE_API_KEY", "")

    if not api_key:
        log_fn("  MULEROUTER_API_KEY not set — generate_image / generate_video will fail at runtime")

    mr = MuleRouterClient(api_key) if api_key else None

    # -----------------------------------------------------------------------
    # Tool 1: generate_image
    # -----------------------------------------------------------------------

    @mcp_instance.tool()
    async def generate_image(
        prompt: str,
        model: str = "wan2.6-t2i",
        size: str = "1280*1280",
        negative_prompt: str = "",
        n: int = 1,
    ) -> str:
        """
        Generate images from a text prompt using AI models (MuleRouter).

        Args:
            prompt: Text description of the image to generate (max 2000 chars).
            model: Model to use. Options: wan2.6-t2i (default), nano-banana-pro, qwen-image-max, nano-banana-2, midjourney.
            size: Image resolution like "1280*1280". Common: 1280*1280, 1280*720, 720*1280, 1024*1024.
            negative_prompt: Describe what you do NOT want in the image.
            n: Number of images to generate (1-4).

        Returns:
            JSON with status, image URLs, task_id, and model used.
        """
        if not mr:
            return json.dumps({"error": "MULEROUTER_API_KEY not configured. Set it in your environment."})

        endpoint = MuleRouterClient.IMAGE_MODELS.get(model)
        if not endpoint:
            return json.dumps({
                "error": f"Unknown model '{model}'. Available: {', '.join(MuleRouterClient.IMAGE_MODELS.keys())}"
            })

        payload = {"prompt": prompt}
        if negative_prompt:
            payload["negative_prompt"] = negative_prompt

        # Different models have different parameter names
        if model in ("nano-banana-pro", "nano-banana-2"):
            # These use aspect_ratio + resolution instead of size
            payload["aspect_ratio"] = "1:1"  # default, user can influence via size
        else:
            payload["size"] = size
            payload["n"] = max(1, min(4, n))

        try:
            result = await mr.generate(endpoint, payload, timeout=120, interval=3)
            images = result.get("images", [])
            return json.dumps({
                "status": "succeeded",
                "images": images,
                "task_id": result.get("task_info", {}).get("id", ""),
                "model": model,
                "count": len(images),
            }, indent=2)
        except Exception as e:
            return json.dumps({"error": str(e)})

    # -----------------------------------------------------------------------
    # Tool 2: generate_video
    # -----------------------------------------------------------------------

    @mcp_instance.tool()
    async def generate_video(
        prompt: str,
        model: str = "wan2.6-t2v",
        size: str = "1280*720",
        duration: int = 5,
        negative_prompt: str = "",
        audio: bool = True,
    ) -> str:
        """
        Generate a video from a text prompt using AI models (MuleRouter).

        Args:
            prompt: Text description of the video to generate.
            model: Model to use. Options: wan2.6-t2v (default), kling-v3, midjourney.
            size: Video resolution like "1280*720". Common: 1280*720 (16:9), 720*1280 (9:16), 960*960 (1:1).
            duration: Video length in seconds (5, 10, or 15 for wan2; 3-15 for kling).
            negative_prompt: Describe what you do NOT want in the video.
            audio: Whether to generate audio (default True).

        Returns:
            JSON with status, video URLs, task_id, and model used.
        """
        if not mr:
            return json.dumps({"error": "MULEROUTER_API_KEY not configured. Set it in your environment."})

        endpoint = MuleRouterClient.VIDEO_MODELS.get(model)
        if not endpoint:
            return json.dumps({
                "error": f"Unknown model '{model}'. Available: {', '.join(MuleRouterClient.VIDEO_MODELS.keys())}"
            })

        payload = {"prompt": prompt, "duration": duration}
        if negative_prompt:
            payload["negative_prompt"] = negative_prompt

        if model == "wan2.6-t2v":
            payload["size"] = size
            payload["audio"] = audio
        elif model == "kling-v3":
            # Kling uses aspect_ratio, mode, sound
            ar_map = {"1280*720": "16:9", "720*1280": "9:16", "960*960": "1:1"}
            payload["aspect_ratio"] = ar_map.get(size, "16:9")
            payload["mode"] = "pro"
            payload["sound"] = "on" if audio else "off"

        try:
            result = await mr.generate(endpoint, payload, timeout=600, interval=5)
            videos = result.get("videos", [])
            return json.dumps({
                "status": "succeeded",
                "videos": videos,
                "task_id": result.get("task_info", {}).get("id", ""),
                "model": model,
            }, indent=2)
        except Exception as e:
            return json.dumps({"error": str(e)})

    # -----------------------------------------------------------------------
    # Tool 3: understand_video
    # -----------------------------------------------------------------------

    @mcp_instance.tool()
    async def understand_video(
        video_path: str,
        frame_interval: int = 5,
        max_frames: int = 5,
        transcribe: bool = True,
    ) -> str:
        """
        Analyze a local video by extracting key frames and transcribing audio.

        Frames are saved as images that Claude can view with the Read tool.
        Audio is transcribed to text using speech-to-text.

        Args:
            video_path: Absolute path to the local video file.
            frame_interval: Extract one frame every N seconds (default 5).
            max_frames: Maximum number of frames to extract (default 5, max 5 due to Claude's image limit).
            transcribe: Whether to transcribe the audio track (default True).

        Returns:
            JSON with video metadata, frame paths, and transcription text.
        """
        import shutil

        video_path = os.path.expanduser(video_path)
        if not os.path.isfile(video_path):
            return json.dumps({"error": f"Video file not found: {video_path}"})

        # Check ffmpeg
        if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
            return json.dumps({"error": "ffmpeg/ffprobe not found. Install ffmpeg first."})

        max_frames = min(max_frames, 5)

        try:
            # --- Get video metadata ---
            probe_cmd = [
                "ffprobe", "-v", "quiet", "-print_format", "json",
                "-show_format", "-show_streams", video_path
            ]
            probe = subprocess.run(probe_cmd, capture_output=True, text=True, timeout=30)
            probe_data = json.loads(probe.stdout) if probe.returncode == 0 else {}

            duration = 0.0
            resolution = ""
            fps = 0
            codec = ""
            for stream in probe_data.get("streams", []):
                if stream.get("codec_type") == "video":
                    duration = float(stream.get("duration", 0) or probe_data.get("format", {}).get("duration", 0))
                    resolution = f"{stream.get('width', '?')}x{stream.get('height', '?')}"
                    fps_str = stream.get("r_frame_rate", "0/1")
                    if "/" in fps_str:
                        num, den = fps_str.split("/")
                        fps = round(int(num) / max(int(den), 1))
                    codec = stream.get("codec_name", "")
                    break

            if duration == 0:
                fmt_dur = probe_data.get("format", {}).get("duration")
                if fmt_dur:
                    duration = float(fmt_dur)

            # --- Extract frames ---
            tmp_dir = tempfile.mkdtemp(prefix="ccui-frames-")
            # Calculate which timestamps to extract
            actual_interval = max(1, frame_interval)
            timestamps = []
            t = 0.0
            while t < duration and len(timestamps) < max_frames:
                timestamps.append(t)
                t += actual_interval

            frames = []
            for ts in timestamps:
                out_path = os.path.join(tmp_dir, f"frame_{int(ts)}s.png")
                extract_cmd = [
                    "ffmpeg", "-y", "-ss", str(ts), "-i", video_path,
                    "-frames:v", "1", "-q:v", "2", out_path
                ]
                subprocess.run(extract_cmd, capture_output=True, timeout=30)
                if os.path.isfile(out_path):
                    frames.append({"path": out_path, "timestamp": int(ts)})

            # --- Transcribe audio (optional) ---
            transcription = ""
            if transcribe and dashscope_key:
                # Extract audio to wav
                audio_path = os.path.join(tmp_dir, "audio.wav")
                audio_cmd = [
                    "ffmpeg", "-y", "-i", video_path,
                    "-vn", "-acodec", "pcm_s16le", "-ar", "16000", "-ac", "1",
                    audio_path
                ]
                subprocess.run(audio_cmd, capture_output=True, timeout=60)

                if os.path.isfile(audio_path) and os.path.getsize(audio_path) > 1000:
                    # Use DashScope file-transcription API
                    transcription = await _transcribe_audio_dashscope(
                        audio_path, dashscope_key, log_fn
                    )
            elif transcribe and not dashscope_key:
                transcription = "(Transcription skipped: DASHSCOPE_API_KEY not set)"

            result = {
                "video_path": video_path,
                "duration_seconds": round(duration, 1),
                "metadata": {
                    "resolution": resolution,
                    "fps": fps,
                    "codec": codec,
                },
                "frames": frames,
                "frame_count": len(frames),
                "transcription": transcription,
            }
            return json.dumps(result, indent=2, ensure_ascii=False)

        except Exception as e:
            return json.dumps({"error": str(e)})

    log_fn(f"  media tools registered (MULEROUTER_API_KEY={'set' if api_key else 'NOT SET'}, DASHSCOPE_API_KEY={'set' if dashscope_key else 'NOT SET'})")


# ---------------------------------------------------------------------------
# DashScope audio transcription helper
# ---------------------------------------------------------------------------

async def _transcribe_audio_dashscope(
    audio_path: str, api_key: str, log_fn
) -> str:
    """
    Transcribe audio file using DashScope Paraformer file-transcription API.

    Uses the synchronous batch transcription endpoint:
    POST https://dashscope.aliyuncs.com/api/v1/services/audio/asr/transcription
    """
    import base64

    # Read audio and encode as base64 data URI
    with open(audio_path, "rb") as f:
        audio_bytes = f.read()

    # For files < 25MB, use the simpler recognition API
    if len(audio_bytes) > 25 * 1024 * 1024:
        return "(Audio too large for transcription — max 25MB)"

    try:
        # Use DashScope Paraformer recognition API (synchronous, for short audio)
        audio_b64 = base64.b64encode(audio_bytes).decode()
        async with httpx.AsyncClient() as client:
            resp = await client.post(
                "https://dashscope.aliyuncs.com/api/v1/services/audio/asr/recognition",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": "paraformer-v2",
                    "input": {
                        "audio": f"data:audio/wav;base64,{audio_b64}",
                    },
                    "parameters": {
                        "language_hints": ["zh", "en"],
                    },
                },
                timeout=120.0,
            )
            if resp.status_code == 200:
                data = resp.json()
                # Extract transcription text from response
                output = data.get("output", {})
                sentence = output.get("sentence", {})
                text = sentence.get("text", "")
                if not text:
                    # Try alternative response structures
                    results = output.get("results", [])
                    texts = [r.get("text", "") for r in results if r.get("text")]
                    text = " ".join(texts)
                return text or "(No speech detected)"
            else:
                log_fn(f"  DashScope ASR error: {resp.status_code} {resp.text[:200]}")
                return f"(Transcription failed: HTTP {resp.status_code})"
    except Exception as e:
        log_fn(f"  DashScope ASR exception: {e}")
        return f"(Transcription error: {e})"
```

**Step 2: Register in `mcp-server/server.py`**

Add these lines before the health check (around line 1673, after the notebook import block):

```python
_log("Importing media module...")
try:
    import media  # noqa: F401, E402
    media.register(mcp, CLAUDE_CODE_UI_URL, get_headers, _log)
except Exception as _e:
    _log(f"FAILED to import/register media: {_e}")
```

**Step 3: Add `MULEROUTER_API_KEY` to `.env.example`**

Append to the end of `.env.example`:

```
# =============================================================================
# MEDIA GENERATION (MuleRouter)
# =============================================================================

# MuleRouter API key for image/video generation
# Get your key at https://mulerouter.ai/app/api-keys
# MULEROUTER_API_KEY=your-api-key-here
```

**Step 4: Verify the MCP server starts**

Run:

```bash
cd mcp-server && python -c "import media; print('media module OK')"
```

Expected: `media module OK`

**Step 5: Commit**

```bash
git add mcp-server/media.py mcp-server/server.py .env.example
git commit -m "feat: add generate_image and generate_video MCP tools via MuleRouter API"
```

---

### Task 2: Video file serving backend route

**Files:**

- Modify: `server/index/file-operations.ts` (add `/api/media/video` route)

**Step 1: Add video serving route**

Add a route that streams a local video file to the browser. This is needed for `understand_video` results where the video is a local file, and for the frontend `<video>` player.

Find the end of the route definitions in `server/index/file-operations.ts` and add:

```typescript
/**
 * GET /api/media/video — Stream a local video file.
 * Query params:
 *   - path: absolute path to the video file (URL-encoded)
 *
 * Security: only serves files with video extensions.
 */
router.get('/api/media/video', (req: Request, res: Response) => {
  const filePath = req.query.path as string | undefined;
  if (!filePath) {
    return res.status(400).json({ error: 'Missing path parameter' });
  }

  const resolved = path.resolve(filePath);
  const ext = path.extname(resolved).toLowerCase();
  const allowedExts = ['.mp4', '.webm', '.mov', '.avi', '.mkv'];

  if (!allowedExts.includes(ext)) {
    return res.status(400).json({ error: `Not a video file: ${ext}` });
  }

  if (!fs.existsSync(resolved)) {
    return res.status(404).json({ error: 'File not found' });
  }

  const stat = fs.statSync(resolved);
  const mimeMap: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.avi': 'video/x-msvideo',
    '.mkv': 'video/x-matroska',
  };

  const range = req.headers.range;
  const mime = mimeMap[ext] || 'video/mp4';

  if (range) {
    // Range request for seeking
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    const chunkSize = end - start + 1;

    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': mime,
    });
    fs.createReadStream(resolved, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': stat.size,
      'Content-Type': mime,
    });
    fs.createReadStream(resolved).pipe(res);
  }
});
```

**Step 2: Verify the route compiles**

Run: `npm run typecheck`
Expected: No new errors from the added route.

**Step 3: Commit**

```bash
git add server/index/file-operations.ts
git commit -m "feat: add /api/media/video route for local video streaming"
```

---

### Task 3: Frontend VideoPlayer component

**Files:**

- Create: `src/features/chat/components/VideoPlayer.tsx`

**Step 1: Create VideoPlayer component**

```tsx
import React, { useRef, useState } from 'react';

import { authenticatedFetch } from '@/utils/api';

interface VideoPlayerProps {
  /** Remote URL or local file path */
  src: string;
  /** Whether src is a local file path (needs backend proxy) */
  isLocalFile?: boolean;
  /** Optional poster image */
  poster?: string;
  className?: string;
}

/**
 * VideoPlayer — renders a <video> element for remote URLs or local files.
 * Local files are proxied through /api/media/video.
 */
const VideoPlayer: React.FC<VideoPlayerProps> = ({
  src,
  isLocalFile = false,
  poster,
  className = '',
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState(false);

  const videoSrc = isLocalFile ? `/api/media/video?path=${encodeURIComponent(src)}` : src;

  if (error) {
    return (
      <div className="flex items-center gap-2 px-3 py-2 text-sm text-red-500 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded-lg">
        <span>Failed to load video</span>
        <a
          href={videoSrc}
          target="_blank"
          rel="noopener noreferrer"
          className="underline hover:text-red-700 dark:hover:text-red-300"
        >
          Open directly
        </a>
      </div>
    );
  }

  return (
    <video
      ref={videoRef}
      src={videoSrc}
      poster={poster}
      controls
      preload="metadata"
      className={`max-w-full rounded-lg ${className}`}
      style={{ maxHeight: '480px' }}
      onError={() => setError(true)}
    >
      <track kind="captions" />
      Your browser does not support the video element.
    </video>
  );
};

export default VideoPlayer;
```

**Step 2: Verify it compiles**

Run: `npm run typecheck`
Expected: No new errors.

**Step 3: Commit**

```bash
git add src/features/chat/components/VideoPlayer.tsx
git commit -m "feat: add VideoPlayer component for inline video playback"
```

---

### Task 4: MediaRenderer — inline media in tool results

**Files:**

- Create: `src/features/chat/components/MediaRenderer.tsx`
- Modify: `src/features/chat/components/ToolResultRenderers.tsx` (add media rendering)
- Modify: `src/features/chat/components/MessageComponent.tsx` (render media in assistant text)

**Step 1: Create MediaRenderer component**

This component detects image/video URLs in text and renders them inline.

```tsx
import React, { useState } from 'react';

import ImagePreviewModal from '@/features/chat/components/ImagePreviewModal';
import VideoPlayer from '@/features/chat/components/VideoPlayer';

const IMAGE_EXTS = /\.(png|jpe?g|webp|gif|bmp)(\?[^)\s]*)?$/i;
const VIDEO_EXTS = /\.(mp4|webm|mov)(\?[^)\s]*)?$/i;
const URL_PATTERN = /https?:\/\/[^\s"'<>]+/g;
const LOCAL_VIDEO_PATTERN = /\/[\w/.+-]+\.(mp4|webm|mov)/gi;

interface MediaItem {
  type: 'image' | 'video';
  url: string;
  isLocal: boolean;
}

/**
 * Extract media URLs from text content.
 */
export function extractMediaUrls(text: string): MediaItem[] {
  const items: MediaItem[] = [];
  const seen = new Set<string>();

  // Remote URLs
  const urlMatches = text.match(URL_PATTERN) || [];
  for (const url of urlMatches) {
    if (seen.has(url)) continue;
    seen.add(url);
    if (IMAGE_EXTS.test(url)) {
      items.push({ type: 'image', url, isLocal: false });
    } else if (VIDEO_EXTS.test(url)) {
      items.push({ type: 'video', url, isLocal: false });
    }
  }

  // Local video paths (from understand_video results)
  const localMatches = text.match(LOCAL_VIDEO_PATTERN) || [];
  for (const p of localMatches) {
    if (seen.has(p)) continue;
    seen.add(p);
    items.push({ type: 'video', url: p, isLocal: true });
  }

  return items;
}

interface MediaRendererProps {
  /** Text content that may contain media URLs */
  text: string;
}

/**
 * MediaRenderer — Scans text for image/video URLs and renders them inline.
 */
const MediaRenderer: React.FC<MediaRendererProps> = ({ text }) => {
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const items = extractMediaUrls(text);

  if (items.length === 0) return null;

  return (
    <>
      <div className="flex flex-wrap gap-3 mt-3">
        {items.map((item, i) =>
          item.type === 'image' ? (
            <div
              key={`img-${i}`}
              className="cursor-pointer rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700 hover:border-blue-400 dark:hover:border-blue-500 transition-colors"
              onClick={() => setPreviewImage(item.url)}
            >
              <img
                src={item.url}
                alt={`Generated image ${i + 1}`}
                className="max-h-64 max-w-xs object-contain"
                loading="lazy"
              />
            </div>
          ) : (
            <div key={`vid-${i}`} className="w-full max-w-lg">
              <VideoPlayer src={item.url} isLocalFile={item.isLocal} />
            </div>
          )
        )}
      </div>

      {previewImage && (
        <ImagePreviewModal
          src={previewImage}
          alt="Generated image"
          onClose={() => setPreviewImage(null)}
        />
      )}
    </>
  );
};

export default MediaRenderer;
```

**Step 2: Integrate into ToolResultRenderers.tsx**

Add a `renderMediaResult` export function and wire it into the tool result rendering pipeline.

Find where tool results are rendered in `ToolResultRenderers.tsx` and add at the top of the file:

```tsx
import MediaRenderer from '@/features/chat/components/MediaRenderer';
```

Then add a new export function:

```tsx
/**
 * Render media content (images/videos) found in MCP tool results.
 * Call this from the tool result display to show inline media.
 */
export function renderMediaInToolResult(content: string): React.ReactNode | null {
  // Only render if content looks like it contains URLs
  if (!content.includes('http') && !content.includes('.mp4') && !content.includes('.png')) {
    return null;
  }
  return <MediaRenderer text={content} />;
}
```

**Step 3: Wire into MessageComponent.tsx**

In `MessageComponent.tsx`, find where tool results are displayed (the `renderToolOutput` function around line 581). After the existing tool result content is rendered, add the media renderer.

Find the section where `toolResult` content is displayed and add below it:

```tsx
{
  /* Inline media from tool results */
}
{
  toolResultContent && renderMediaInToolResult(toolResultContent);
}
```

Import at the top:

```tsx
import { renderMediaInToolResult } from '@/features/chat/components/ToolResultRenderers';
```

**Step 4: Also render media in regular assistant messages**

In the markdown rendering for assistant messages, add media detection. Find where `ReactMarkdown` renders assistant text and add a `MediaRenderer` after it:

```tsx
import MediaRenderer from '@/features/chat/components/MediaRenderer';

// After the ReactMarkdown block for assistant messages:
{
  isAssistant && message?.content && <MediaRenderer text={String(message.content)} />;
}
```

**Step 5: Run typecheck**

Run: `npm run typecheck`
Expected: No new type errors.

**Step 6: Run lint**

Run: `npm run lint`
Fix any lint issues.

**Step 7: Commit**

```bash
git add src/features/chat/components/MediaRenderer.tsx src/features/chat/components/ToolResultRenderers.tsx src/features/chat/components/MessageComponent.tsx
git commit -m "feat: add inline media rendering for images and videos in chat"
```

---

### Task 5: Full integration verification

**Step 1: Run full quality check**

Run: `npm run check`
Expected: All checks pass (typecheck + lint + format).

**Step 2: Fix any issues**

Address any errors from the check.

**Step 3: Final commit (if fixes needed)**

```bash
git add -A
git commit -m "fix: address quality check issues for media tools"
```

---

## Summary of all files changed

| File                                                   | Action | Purpose                                                               |
| ------------------------------------------------------ | ------ | --------------------------------------------------------------------- |
| `mcp-server/media.py`                                  | Create | MuleRouterClient + generate_image + generate_video + understand_video |
| `mcp-server/server.py`                                 | Modify | Import and register media module                                      |
| `.env.example`                                         | Modify | Add MULEROUTER_API_KEY docs                                           |
| `server/index/file-operations.ts`                      | Modify | Add /api/media/video route                                            |
| `src/features/chat/components/VideoPlayer.tsx`         | Create | Video player component                                                |
| `src/features/chat/components/MediaRenderer.tsx`       | Create | Media URL detection + inline rendering                                |
| `src/features/chat/components/ToolResultRenderers.tsx` | Modify | Add media rendering function                                          |
| `src/features/chat/components/MessageComponent.tsx`    | Modify | Wire media rendering into messages                                    |
