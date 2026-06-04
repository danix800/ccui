"""
Notification MCP Tools

Outbound-only notification helpers. Currently exposes ding_send for posting
markdown messages to the configured DingTalk group via the existing Stream
channel on the CCUI backend.

NOTE: This module is imported by server.py at module-level.  To avoid a
circular-import issue we must NOT do ``from server import ...`` at the top
of this file.  Instead we accept the shared objects via ``get_tools()``.
"""

import json
import httpx


def get_tools(url, headers_fn, log_fn) -> dict:
    """Return {name: async_fn} without MCP registration."""

    async def send_dingtalk_msg(title: str = "", text: str = "", image_path: str = "") -> str:
        """
        Send a markdown OR image message to the configured DingTalk group via Stream channel.

        Two modes (mutually exclusive):
        - Markdown: pass title + text (both required). text supports DingTalk markdown
          (### headings, **bold**, lists, ![](url) with PUBLIC https URLs).
        - Image: pass image_path (absolute path to a local image file ≤ 10 MB).
          jpg/png/gif/webp are supported. When image_path is set, title/text are IGNORED
          because DingTalk's Stream robot only accepts one msgKey per call.

        Prerequisites:
        - User must enable DingTalk Stream in CCUI Settings (AppKey + AppSecret).
        - User must @mention the bot in the target group once so CCUI captures the conversationId.

        Args:
            title: Short title for markdown mode (required when image_path is empty).
            text: Markdown body for markdown mode (required when image_path is empty).
            image_path: Absolute path to a local image file (≤ 10 MB). When non-empty,
                this is uploaded to DingTalk and posted as an image; title/text ignored.

        Returns JSON string: {"success": true} or {"success": false, "error": "..."}.
        """
        endpoint = f"{url}/api/internal/notifications/dingtalk/send"
        payload: dict = {"title": title, "text": text}
        if image_path:
            payload["image_path"] = image_path
            log_fn(f"ding_send: POST {endpoint} image_path={image_path!r}")
        else:
            log_fn(f"ding_send: POST {endpoint} title={title!r} text[:100]={text[:100]!r}")
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.post(
                    endpoint,
                    headers=headers_fn(),
                    json=payload,
                    timeout=60.0,
                )
            # Pass the backend payload through verbatim when it is JSON; otherwise
            # surface the HTTP status + body as an error.
            try:
                payload_out = resp.json()
            except ValueError:
                log_fn(f"  non-JSON backend response: {resp.status_code} {resp.text[:200]}")
                return json.dumps({
                    "success": False,
                    "error": f"HTTP {resp.status_code}: {resp.text[:200]}",
                })
            log_fn(
                f"  backend response: status={resp.status_code} "
                f"body={json.dumps(payload_out, ensure_ascii=False)[:200]}"
            )
            return json.dumps(payload_out, ensure_ascii=False)
        except Exception as e:
            log_fn(f"  ERROR: {type(e).__name__}: {e}")
            return json.dumps({"success": False, "error": f"{type(e).__name__}: {e}"})

    return {"ding_send": send_dingtalk_msg}


# ---------------------------------------------------------------------------
# register() — backward compat (matches the pattern used by media.py et al.)
# ---------------------------------------------------------------------------

def register(mcp_instance, url, headers_fn, log_fn):
    """Backward compat: register tools with MCP."""
    log_fn("notification_tools.py registering notification tools...")
    tools = get_tools(url, headers_fn, log_fn)
    for fn in tools.values():
        mcp_instance.tool()(fn)
    log_fn("notification_tools.py done — 1 notification tool registered")
