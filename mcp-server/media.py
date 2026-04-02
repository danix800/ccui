"""
Media MCP Tools

Provides tools for generating images and videos via MuleRouter API,
and understanding video content via frame extraction + audio transcription.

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
) -> dict:
    """Poll a MuleRouter async task until completion or timeout."""
    elapsed = 0.0
    while elapsed < timeout_sec:
        resp = await client.get(task_url, headers=headers, timeout=30.0)
        resp.raise_for_status()
        data = resp.json()
        task_info = data.get("task_info", data.get("output", {}))
        status = task_info.get("task_status", task_info.get("status", ""))
        if status in ("SUCCEEDED", "succeeded"):
            return data
        if status in ("FAILED", "failed"):
            err_msg = task_info.get("message", task_info.get("error", "Task failed"))
            raise RuntimeError(f"Task failed: {err_msg}")
        log_fn(f"  task status={status}, waiting {poll_interval}s...")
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

def register(mcp_instance, url, headers_fn, log_fn):
    """Called by server.py after its own globals are ready."""
    log_fn("media.py registering media tools...")

    # ------------------------------------------------------------------
    # generate_image
    # ------------------------------------------------------------------
    @mcp_instance.tool()
    async def generate_image(
        prompt: str,
        model: str = "wan2.6-t2i",
        size: str = "1024*1024",
        negative_prompt: Optional[str] = None,
        n: int = 1,
    ) -> str:
        """
        Generate images using MuleRouter API.

        Args:
            prompt: Text description of the image to generate.
            model: Model to use. Options: wan2.6-t2i (default), wan2.1-t2i, flux-schnell.
            size: Image size, e.g. "1024*1024", "1280*720". Default "1024*1024".
            negative_prompt: Things to avoid in the image (optional).
            n: Number of images to generate (1-4). Default 1.
        """
        model_info = IMAGE_MODELS.get(model)
        if not model_info:
            return f"Error: Unknown model '{model}'. Available: {', '.join(IMAGE_MODELS.keys())}"

        headers = _mulerouter_headers()
        body: dict = {
            "model": model,
            "input": {
                "prompt": prompt,
            },
            "parameters": {
                "size": size,
                "n": n,
            },
        }
        if negative_prompt:
            body["input"]["negative_prompt"] = negative_prompt

        log_fn(f"generate_image: model={model}, prompt={prompt[:60]}...")

        try:
            async with httpx.AsyncClient() as client:
                # Submit task
                resp = await client.post(
                    f"{MULEROUTER_BASE_URL}{model_info['endpoint']}",
                    headers=headers,
                    json=body,
                    timeout=30.0,
                )
                resp.raise_for_status()
                submit_data = resp.json()

                task_info = submit_data.get("task_info", submit_data.get("output", {}))
                task_id = task_info.get("task_id", task_info.get("id", ""))
                if not task_id:
                    return f"Error: No task_id in response: {json.dumps(submit_data)}"

                # Poll for completion
                task_url = f"{MULEROUTER_BASE_URL}{model_info['endpoint']}/{task_id}"
                result = await _poll_task(client, task_url, headers, log_fn=log_fn)

                # Extract image URLs
                images = result.get("images", result.get("output", {}).get("results", []))
                if not images:
                    return f"Task completed but no images returned: {json.dumps(result)}"

                urls = []
                for img in images:
                    if isinstance(img, dict):
                        u = img.get("url", img.get("b64_image", ""))
                    else:
                        u = str(img)
                    urls.append(u)

                result_obj = {
                    "status": "success",
                    "model": model,
                    "images": [{"url": u} for u in urls],
                    "prompt": prompt,
                }
                return json.dumps(result_obj, ensure_ascii=False)

        except Exception as e:
            return f"Error generating image: {e}"

    # ------------------------------------------------------------------
    # generate_video
    # ------------------------------------------------------------------
    @mcp_instance.tool()
    async def generate_video(
        prompt: str,
        model: str = "wan2.6-t2v",
        size: str = "1280*720",
        duration: Optional[str] = None,
        image_url: Optional[str] = None,
    ) -> str:
        """
        Generate videos using MuleRouter API.

        Args:
            prompt: Text description of the video to generate.
            model: Model to use. Options: wan2.6-t2v (default), wan2.6-i2v, kling-v3-t2v.
            size: Video size, e.g. "1280*720". Default "1280*720".
            duration: Video duration hint (e.g. "5" for 5 seconds). Optional.
            image_url: Reference image URL for image-to-video models (wan2.6-i2v). Optional.
        """
        model_info = VIDEO_MODELS.get(model)
        if not model_info:
            return f"Error: Unknown model '{model}'. Available: {', '.join(VIDEO_MODELS.keys())}"

        headers = _mulerouter_headers()
        body: dict = {
            "model": model,
            "input": {
                "prompt": prompt,
            },
            "parameters": {
                "size": size,
            },
        }
        if duration:
            body["parameters"]["duration"] = duration
        if image_url:
            body["input"]["image_url"] = image_url

        log_fn(f"generate_video: model={model}, prompt={prompt[:60]}...")

        try:
            async with httpx.AsyncClient() as client:
                # Submit task
                resp = await client.post(
                    f"{MULEROUTER_BASE_URL}{model_info['endpoint']}",
                    headers=headers,
                    json=body,
                    timeout=30.0,
                )
                resp.raise_for_status()
                submit_data = resp.json()

                task_info = submit_data.get("task_info", submit_data.get("output", {}))
                task_id = task_info.get("task_id", task_info.get("id", ""))
                if not task_id:
                    return f"Error: No task_id in response: {json.dumps(submit_data)}"

                # Poll for completion (videos take longer)
                task_url = f"{MULEROUTER_BASE_URL}{model_info['endpoint']}/{task_id}"
                result = await _poll_task(
                    client, task_url, headers, timeout_sec=900, poll_interval=10.0, log_fn=log_fn
                )

                # Extract video URLs
                videos = result.get("videos", result.get("output", {}).get("results", []))
                if not videos:
                    return f"Task completed but no videos returned: {json.dumps(result)}"

                urls = []
                for vid in videos:
                    if isinstance(vid, dict):
                        u = vid.get("url", vid.get("video_url", ""))
                    else:
                        u = str(vid)
                    urls.append(u)

                result_obj = {
                    "status": "success",
                    "model": model,
                    "videos": [{"url": u} for u in urls],
                    "prompt": prompt,
                }
                return json.dumps(result_obj, ensure_ascii=False)

        except Exception as e:
            return f"Error generating video: {e}"

    # ------------------------------------------------------------------
    # understand_video
    # ------------------------------------------------------------------
    @mcp_instance.tool()
    async def understand_video(
        video_path: str,
        max_frames: int = 8,
        transcribe_audio: bool = True,
    ) -> str:
        """
        Extract visual frames and transcribe audio from a local video file.

        Uses ffmpeg for frame extraction and DashScope ASR for audio transcription.
        Returns base64-encoded frames and transcription text for further analysis.

        Args:
            video_path: Absolute path to the local video file.
            max_frames: Maximum number of frames to extract (evenly spaced). Default 8.
            transcribe_audio: Whether to transcribe the audio track. Default True.
        """
        video = Path(video_path)
        if not video.exists():
            return f"Error: Video file not found: {video_path}"
        if not video.is_file():
            return f"Error: Path is not a file: {video_path}"

        result: dict = {
            "video_path": video_path,
            "frames": [],
            "transcription": None,
        }

        log_fn(f"understand_video: {video_path} (max_frames={max_frames})")

        with tempfile.TemporaryDirectory(prefix="media-mcp-") as tmpdir:
            # --- Get video duration ---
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

            # --- Extract frames ---
            try:
                if duration > 0 and max_frames > 1:
                    interval = duration / max_frames
                    # Use select filter for evenly spaced frames
                    frame_pattern = os.path.join(tmpdir, "frame_%04d.jpg")
                    subprocess.run(
                        [
                            "ffmpeg", "-i", str(video),
                            "-vf", f"fps=1/{interval:.2f}",
                            "-frames:v", str(max_frames),
                            "-q:v", "3",
                            frame_pattern,
                        ],
                        capture_output=True, timeout=60,
                        check=True,
                    )
                else:
                    # Fallback: extract first N frames
                    frame_pattern = os.path.join(tmpdir, "frame_%04d.jpg")
                    subprocess.run(
                        [
                            "ffmpeg", "-i", str(video),
                            "-frames:v", str(max_frames),
                            "-q:v", "3",
                            frame_pattern,
                        ],
                        capture_output=True, timeout=60,
                        check=True,
                    )

                # Collect extracted frames
                frame_files = sorted(Path(tmpdir).glob("frame_*.jpg"))
                for ff in frame_files[:max_frames]:
                    data = ff.read_bytes()
                    b64 = base64.b64encode(data).decode("ascii")
                    result["frames"].append({
                        "filename": ff.name,
                        "data": f"data:image/jpeg;base64,{b64}",
                        "size": len(data),
                    })
                log_fn(f"  extracted {len(result['frames'])} frames")

            except subprocess.CalledProcessError as e:
                log_fn(f"  frame extraction failed: {e.stderr}")
                result["frame_error"] = f"Frame extraction failed: {e.stderr.decode() if isinstance(e.stderr, bytes) else str(e.stderr)}"
            except Exception as e:
                log_fn(f"  frame extraction error: {e}")
                result["frame_error"] = str(e)

            # --- Transcribe audio ---
            if transcribe_audio:
                dashscope_key = os.environ.get("DASHSCOPE_API_KEY", "")
                if not dashscope_key:
                    result["transcription"] = None
                    result["transcription_note"] = "DASHSCOPE_API_KEY not set, skipping audio transcription"
                else:
                    try:
                        # Extract audio as PCM 16kHz mono
                        pcm_path = os.path.join(tmpdir, "audio.pcm")
                        subprocess.run(
                            [
                                "ffmpeg", "-i", str(video),
                                "-vn",
                                "-f", "s16le",
                                "-ar", "16000",
                                "-ac", "1",
                                "-y", pcm_path,
                            ],
                            capture_output=True, timeout=60,
                            check=True,
                        )
                        pcm_data = Path(pcm_path).read_bytes()
                        duration_sec = len(pcm_data) / 32000
                        log_fn(f"  audio extracted: {duration_sec:.1f}s")

                        if len(pcm_data) < 3200:
                            result["transcription"] = ""
                            result["transcription_note"] = "Audio too short to transcribe"
                        else:
                            # Call DashScope ASR via WebSocket
                            text = await _dashscope_asr(pcm_data, dashscope_key, log_fn)
                            result["transcription"] = text
                            log_fn(f"  transcription: {text[:80]}...")

                    except subprocess.CalledProcessError:
                        result["transcription"] = None
                        result["transcription_note"] = "No audio track found or extraction failed"
                    except Exception as e:
                        result["transcription"] = None
                        result["transcription_error"] = str(e)

        return json.dumps(result, ensure_ascii=False)

    log_fn("media.py done — 3 media tools registered")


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
