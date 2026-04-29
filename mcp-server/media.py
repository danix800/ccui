"""
Media MCP Tools

Provides tools for generating images and videos via MuleRouter API.

NOTE: This module is imported by server.py at module-level.  To avoid a
circular-import issue we must NOT do ``from server import ...`` at the top
of this file.  Instead we accept the shared objects via ``register()``.
"""

import os
import json
import asyncio
import subprocess
import tempfile
import base64
from pathlib import Path
from typing import Optional

import httpx


# ---------------------------------------------------------------------------
# MuleRouter helpers
# ---------------------------------------------------------------------------

MULEROUTER_BASE_URL = os.environ.get("MULEROUTER_BASE_URL", "https://api.mulerouter.ai")


def _mulerouter_key() -> str:
    key = os.environ.get("MULEROUTER_API_KEY", "")
    if not key:
        raise RuntimeError(
            "MULEROUTER_API_KEY not set. "
            "Please set this environment variable to use image/video generation."
        )
    return key


def _mulerouter_headers() -> dict[str, str]:
    return {
        "Authorization": f"Bearer {_mulerouter_key()}",
        "Content-Type": "application/json",
    }


async def _poll_task(
    client: httpx.AsyncClient,
    task_url: str,
    headers: dict[str, str],
    timeout_sec: int = 600,
    poll_interval: float = 5.0,
    log_fn=print,
) -> tuple[dict, float, int]:
    """Poll a MuleRouter async task until completion or timeout.

    The API returns:
      {"task_info": {"id": "...", "status": "pending|completed|failed", ...}, ...}

    Returns (result_data, elapsed_seconds, poll_count).
    """
    import time
    t0 = time.monotonic()
    polls = 0
    elapsed = 0.0
    while elapsed < timeout_sec:
        polls += 1
        resp = await client.get(task_url, headers=headers, timeout=30.0)
        resp.raise_for_status()
        data = resp.json()
        task_info = data.get("task_info", {})
        status = task_info.get("status", "")
        if status == "completed":
            wall = time.monotonic() - t0
            log_fn(f"  task completed after {wall:.1f}s ({polls} polls)")
            return data, wall, polls
        if status == "failed":
            err_msg = task_info.get("message", task_info.get("error", "Task failed"))
            raise RuntimeError(f"Task failed: {err_msg}")
        log_fn(f"  poll #{polls}: status={status}, elapsed={elapsed:.0f}s, waiting {poll_interval}s...")
        await asyncio.sleep(poll_interval)
        elapsed += poll_interval
    raise TimeoutError(f"Task did not complete within {timeout_sec}s")


# ---------------------------------------------------------------------------
# Model catalogs
# ---------------------------------------------------------------------------

IMAGE_MODELS = {
    "wan2.6-t2i": {
        "endpoint": "/vendors/alibaba/v1/wan2.6-t2i/generation",
        "description": "Alibaba Wan 2.6 Text-to-Image",
    },
    "wan2.1-t2i": {
        "endpoint": "/vendors/alibaba/v1/wan2.1-t2i/generation",
        "description": "Alibaba Wan 2.1 Text-to-Image",
    },
    "flux-schnell": {
        "endpoint": "/vendors/alibaba/v1/flux-schnell/generation",
        "description": "FLUX Schnell (fast)",
    },
}

VIDEO_MODELS = {
    "wan2.6-t2v": {
        "endpoint": "/vendors/alibaba/v1/wan2.6-t2v/generation",
        "description": "Alibaba Wan 2.6 Text-to-Video",
    },
    "wan2.6-i2v": {
        "endpoint": "/vendors/alibaba/v1/wan2.6-i2v/generation",
        "description": "Alibaba Wan 2.6 Image-to-Video",
    },
    "kling-v3-t2v": {
        "endpoint": "/vendors/klingai/v1/kling-v3/text-to-video/generation",
        "description": "Kling V3 Text-to-Video",
    },
}


# ---------------------------------------------------------------------------
# register() — called by server.py
# ---------------------------------------------------------------------------

def register(mcp_instance, url, headers_fn, log_fn, should_register_fn=None):
    """Called by server.py after its own globals are ready."""
    log_fn("media.py registering media tools...")

    def _reg(name: str) -> bool:
        return should_register_fn is None or should_register_fn(name)

    registered_count = 0

    # ------------------------------------------------------------------
    # generate_image
    # ------------------------------------------------------------------
    if _reg("generate_image"):
        registered_count += 1

        @mcp_instance.tool()
        async def generate_image(
            prompt: str,
            model: str = "wan2.6-t2i",
            aspect_ratio: str = "1:1",
            resolution: str = "1K",
            negative_prompt: Optional[str] = None,
        ) -> str:
            """
            Generate images using MuleRouter API.

            Args:
                prompt: Text description of the image to generate.
                model: Model to use. Options: wan2.6-t2i (default), wan2.1-t2i, flux-schnell.
                aspect_ratio: Aspect ratio, e.g. "1:1", "16:9", "9:16", "4:3", "5:4". Default "1:1".
                resolution: Image resolution, e.g. "1K", "2K". Default "1K".
                negative_prompt: Things to avoid in the image (optional).
            """
            model_info = IMAGE_MODELS.get(model)
            if not model_info:
                return f"Error: Unknown model '{model}'. Available: {', '.join(IMAGE_MODELS.keys())}"

            headers = _mulerouter_headers()
            body: dict = {
                "prompt": prompt,
                "aspect_ratio": aspect_ratio,
                "resolution": resolution,
            }
            if negative_prompt:
                body["negative_prompt"] = negative_prompt

            endpoint = model_info["endpoint"]
            api_url = f"{MULEROUTER_BASE_URL}{endpoint}"
            log_fn(f"generate_image: model={model} ({model_info['description']})")
            log_fn(f"  prompt: {prompt[:100]}")
            log_fn(f"  aspect_ratio={aspect_ratio}, resolution={resolution}, endpoint={endpoint}")

            try:
                async with httpx.AsyncClient() as client:
                    # Step 1: Submit task
                    log_fn(f"  submitting task to {api_url}...")
                    resp = await client.post(
                        api_url,
                        headers=headers,
                        json=body,
                        timeout=30.0,
                    )
                    resp.raise_for_status()
                    submit_data = resp.json()
                    log_fn(f"  submit response: {json.dumps(submit_data)}")

                    task_info = submit_data.get("task_info", {})
                    task_id = task_info.get("id", "")
                    if not task_id:
                        return f"Error: No task id in response: {json.dumps(submit_data)}"

                    log_fn(f"  task submitted: id={task_id}, status={task_info.get('status', '?')}")

                    # Step 2: Poll for completion
                    task_url = f"{api_url}/{task_id}"
                    result, elapsed_sec, poll_count = await _poll_task(
                        client, task_url, headers, log_fn=log_fn
                    )

                    # Step 3: Extract image URLs (flat string array)
                    images = result.get("images", [])
                    if not images:
                        return f"Task completed but no images returned: {json.dumps(result)}"

                    urls = [str(img) for img in images]

                    log_fn(f"  done: {len(urls)} image(s) in {elapsed_sec:.1f}s")

                    result_obj = {
                        "status": "success",
                        "model": model,
                        "model_description": model_info["description"],
                        "images": [{"url": u} for u in urls],
                        "prompt": prompt,
                        "parameters": {"aspect_ratio": aspect_ratio, "resolution": resolution},
                        "task_id": task_id,
                        "elapsed_seconds": round(elapsed_sec, 1),
                        "poll_count": poll_count,
                    }
                    if negative_prompt:
                        result_obj["negative_prompt"] = negative_prompt
                    return json.dumps(result_obj, ensure_ascii=False)

            except Exception as e:
                log_fn(f"  ERROR: {e}")
                return f"Error generating image: {e}"

    # ------------------------------------------------------------------
    # generate_video
    # ------------------------------------------------------------------
    if _reg("generate_video"):
        registered_count += 1

        @mcp_instance.tool()
        async def generate_video(
            prompt: str,
            model: str = "wan2.6-t2v",
            aspect_ratio: str = "16:9",
            resolution: str = "1K",
            duration: Optional[str] = None,
            image_url: Optional[str] = None,
        ) -> str:
            """
            Generate videos using MuleRouter API.

            Args:
                prompt: Text description of the video to generate.
                model: Model to use. Options: wan2.6-t2v (default), wan2.6-i2v, kling-v3-t2v.
                aspect_ratio: Aspect ratio, e.g. "16:9", "9:16", "1:1", "4:3". Default "16:9".
                resolution: Video resolution, e.g. "1K", "2K". Default "1K".
                duration: Video duration hint (e.g. "5" for 5 seconds). Optional.
                image_url: Reference image URL for image-to-video models (wan2.6-i2v). Optional.
            """
            model_info = VIDEO_MODELS.get(model)
            if not model_info:
                return f"Error: Unknown model '{model}'. Available: {', '.join(VIDEO_MODELS.keys())}"

            headers = _mulerouter_headers()
            body: dict = {
                "prompt": prompt,
                "aspect_ratio": aspect_ratio,
                "resolution": resolution,
            }
            if duration:
                body["duration"] = duration
            if image_url:
                body["image_url"] = image_url

            endpoint = model_info["endpoint"]
            api_url = f"{MULEROUTER_BASE_URL}{endpoint}"
            log_fn(f"generate_video: model={model} ({model_info['description']})")
            log_fn(f"  prompt: {prompt[:100]}")
            log_fn(f"  aspect_ratio={aspect_ratio}, resolution={resolution}, duration={duration}, endpoint={endpoint}")

            try:
                async with httpx.AsyncClient() as client:
                    # Step 1: Submit task
                    log_fn(f"  submitting task to {api_url}...")
                    resp = await client.post(
                        api_url,
                        headers=headers,
                        json=body,
                        timeout=30.0,
                    )
                    resp.raise_for_status()
                    submit_data = resp.json()
                    log_fn(f"  submit response: {json.dumps(submit_data)}")

                    task_info = submit_data.get("task_info", {})
                    task_id = task_info.get("id", "")
                    if not task_id:
                        return f"Error: No task id in response: {json.dumps(submit_data)}"

                    log_fn(f"  task submitted: id={task_id}, status={task_info.get('status', '?')}")

                    # Step 2: Poll for completion (videos take longer)
                    task_url = f"{api_url}/{task_id}"
                    result, elapsed_sec, poll_count = await _poll_task(
                        client, task_url, headers, timeout_sec=900, poll_interval=10.0, log_fn=log_fn
                    )

                    # Step 3: Extract video URLs (flat string array)
                    videos = result.get("videos", [])
                    if not videos:
                        return f"Task completed but no videos returned: {json.dumps(result)}"

                    urls = [str(vid) for vid in videos]

                    log_fn(f"  done: {len(urls)} video(s) in {elapsed_sec:.1f}s")

                    result_obj = {
                        "status": "success",
                        "model": model,
                        "model_description": model_info["description"],
                        "videos": [{"url": u} for u in urls],
                        "prompt": prompt,
                        "parameters": {"aspect_ratio": aspect_ratio, "resolution": resolution, "duration": duration},
                        "task_id": task_id,
                        "elapsed_seconds": round(elapsed_sec, 1),
                        "poll_count": poll_count,
                    }
                    if image_url:
                        result_obj["image_url"] = image_url
                    return json.dumps(result_obj, ensure_ascii=False)

            except Exception as e:
                log_fn(f"  ERROR: {e}")
                return f"Error generating video: {e}"

    log_fn(f"media.py done — {registered_count} media tools registered")


# ---------------------------------------------------------------------------
# Video utility helpers (not MCP tools — for use in the input pipeline)
# ---------------------------------------------------------------------------

async def _extract_video_frames(
    video_path: str,
    max_frames: int = 8,
    log_fn=print,
) -> list[dict]:
    """Extract evenly-spaced JPEG frames from a local video file.

    Returns a list of dicts with keys: filename, data (base64 data URL), size.
    """
    video = Path(video_path)
    frames: list[dict] = []

    with tempfile.TemporaryDirectory(prefix="media-mcp-") as tmpdir:
        # Get video duration
        try:
            probe = subprocess.run(
                [
                    "ffprobe", "-v", "quiet",
                    "-show_entries", "format=duration",
                    "-of", "csv=p=0",
                    str(video),
                ],
                capture_output=True, text=True, timeout=15,
            )
            duration = float(probe.stdout.strip())
        except Exception:
            duration = 0.0

        frame_pattern = os.path.join(tmpdir, "frame_%04d.jpg")
        if duration > 0 and max_frames > 1:
            interval = duration / max_frames
            cmd = [
                "ffmpeg", "-i", str(video),
                "-vf", f"fps=1/{interval:.2f}",
                "-frames:v", str(max_frames),
                "-q:v", "3",
                frame_pattern,
            ]
        else:
            cmd = [
                "ffmpeg", "-i", str(video),
                "-frames:v", str(max_frames),
                "-q:v", "3",
                frame_pattern,
            ]

        subprocess.run(cmd, capture_output=True, timeout=60, check=True)

        frame_files = sorted(Path(tmpdir).glob("frame_*.jpg"))
        for ff in frame_files[:max_frames]:
            data = ff.read_bytes()
            b64 = base64.b64encode(data).decode("ascii")
            frames.append({
                "filename": ff.name,
                "data": f"data:image/jpeg;base64,{b64}",
                "size": len(data),
            })

    log_fn(f"_extract_video_frames: extracted {len(frames)} frames from {video_path}")
    return frames


# ---------------------------------------------------------------------------
# DashScope ASR helper (WebSocket-based, similar to server backend)
# ---------------------------------------------------------------------------

async def _dashscope_asr(pcm_data: bytes, api_key: str, log_fn) -> str:
    """Transcribe PCM audio via DashScope streaming ASR."""
    import websockets
    import uuid

    model = os.environ.get("DASHSCOPE_ASR_MODEL", "paraformer-realtime-v2")
    task_id = uuid.uuid4().hex

    uri = "wss://dashscope.aliyuncs.com/api-ws/v1/inference"
    headers = {"Authorization": f"Bearer {api_key}"}

    sentences: list[str] = []

    async with websockets.connect(uri, additional_headers=headers) as ws:
        # Send run-task
        run_task = {
            "header": {
                "action": "run-task",
                "task_id": task_id,
                "streaming": "duplex",
            },
            "payload": {
                "task_group": "audio",
                "task": "asr",
                "function": "recognition",
                "model": model,
                "input": {},
                "parameters": {
                    "format": "pcm",
                    "sample_rate": 16000,
                },
            },
        }
        await ws.send(json.dumps(run_task))

        # Wait for task-started
        started = False
        async for raw_msg in ws:
            msg = json.loads(raw_msg)
            action = msg.get("header", {}).get("action", msg.get("header", {}).get("event", ""))
            if action == "task-started":
                started = True
                break
            if action == "task-failed":
                err = msg.get("header", {}).get("error_message", "ASR task failed to start")
                raise RuntimeError(err)

        if not started:
            raise RuntimeError("ASR task did not start")

        # Send audio chunks
        chunk_size = 3200  # 100ms
        for i in range(0, len(pcm_data), chunk_size):
            chunk = pcm_data[i:i + chunk_size]
            await ws.send(chunk)
            if i + chunk_size < len(pcm_data):
                await asyncio.sleep(0.02)

        await asyncio.sleep(0.2)

        # Send finish-task
        finish_task = {
            "header": {
                "action": "finish-task",
                "task_id": task_id,
                "streaming": "duplex",
            },
            "payload": {"input": {}},
        }
        await ws.send(json.dumps(finish_task))

        # Collect results
        async for raw_msg in ws:
            msg = json.loads(raw_msg)
            action = msg.get("header", {}).get("action", msg.get("header", {}).get("event", ""))

            if action == "result-generated":
                sentence = (
                    msg.get("payload", {})
                    .get("output", {})
                    .get("sentence", {})
                )
                if sentence.get("sentence_end") and isinstance(sentence.get("text"), str):
                    sentences.append(sentence["text"])
            elif action == "task-finished":
                break
            elif action == "task-failed":
                err = msg.get("header", {}).get("error_message", "ASR failed")
                raise RuntimeError(err)

    return "".join(sentences)
