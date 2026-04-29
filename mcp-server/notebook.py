"""
Notebook MCP Tools

Provides tools for AI Master and external agents to manage notebooks
(notes with Markdown support) stored in Claude Code UI.

NOTE: This module is imported by server.py at module-level.  To avoid a
circular-import issue we must NOT do ``from server import ...`` at the top
of this file.  Instead we accept the shared objects via ``register()``.
"""

import json
import httpx
from typing import Optional


def register(mcp_instance, url, headers_fn, log_fn, should_register_fn=None):
    """Called by server.py after its own globals are ready."""
    log_fn("notebook.py registering notebook tools...")

    def _reg(name: str) -> bool:
        return should_register_fn is None or should_register_fn(name)

    registered_count = 0

    if _reg("list_notebooks"):
        registered_count += 1

        @mcp_instance.tool()
        async def list_notebooks() -> str:
            """
            List all notebooks for the current user.
            Returns notebook id, title, and last updated time (no content).
            """
            try:
                async with httpx.AsyncClient() as client:
                    response = await client.get(
                        f"{url}/api/internal/notebooks",
                        headers=headers_fn(),
                        timeout=30.0,
                    )

                    if response.status_code == 200:
                        data = response.json()
                        notebooks = data.get("notebooks", [])
                        if not notebooks:
                            return "No notebooks found."
                        lines = []
                        for nb in notebooks:
                            lines.append(
                                f"- [{nb['id']}] {nb['title']} (updated: {nb['updated_at']})"
                            )
                        return f"Found {len(notebooks)} notebook(s):\n" + "\n".join(lines)
                    else:
                        return f"Error listing notebooks: HTTP {response.status_code}"
            except Exception as e:
                return f"Error: {str(e)}"

    if _reg("get_notebook"):
        registered_count += 1

        @mcp_instance.tool()
        async def get_notebook(notebook_id: int) -> str:
            """
            Get a notebook's full content by ID.

            Args:
                notebook_id: The ID of the notebook to retrieve
            """
            try:
                async with httpx.AsyncClient() as client:
                    response = await client.get(
                        f"{url}/api/internal/notebooks/{notebook_id}",
                        headers=headers_fn(),
                        timeout=30.0,
                    )

                    if response.status_code == 200:
                        data = response.json()
                        nb = data.get("notebook", {})
                        # Return compact JSON — content field may be large
                        return json.dumps({
                            "id": nb.get("id"),
                            "title": nb.get("title", ""),
                            "content": nb.get("content", ""),
                        }, ensure_ascii=False)
                    elif response.status_code == 404:
                        return f"Notebook {notebook_id} not found."
                    else:
                        return f"Error getting notebook: HTTP {response.status_code}"
            except Exception as e:
                return f"Error: {str(e)}"

    if _reg("create_notebook"):
        registered_count += 1

        @mcp_instance.tool()
        async def create_notebook(
            title: str = "Untitled",
            content: str = "",
        ) -> str:
            """
            Create a new notebook.

            Args:
                title: The notebook title (default: "Untitled")
                content: Initial Markdown content (default: empty)
            """
            try:
                async with httpx.AsyncClient() as client:
                    response = await client.post(
                        f"{url}/api/internal/notebooks",
                        headers=headers_fn(),
                        json={"title": title, "content": content},
                        timeout=30.0,
                    )

                    if response.status_code == 201:
                        data = response.json()
                        nb = data.get("notebook", {})
                        return f"Created notebook [{nb['id']}] \"{nb['title']}\""
                    else:
                        return f"Error creating notebook: HTTP {response.status_code}"
            except Exception as e:
                return f"Error: {str(e)}"

    if _reg("update_notebook"):
        registered_count += 1

        @mcp_instance.tool()
        async def update_notebook(
            notebook_id: int,
            title: Optional[str] = None,
            content: Optional[str] = None,
        ) -> str:
            """
            Update a notebook's title and/or content.

            Args:
                notebook_id: The ID of the notebook to update
                title: New title (optional, omit to keep current)
                content: New Markdown content (optional, omit to keep current)
            """
            try:
                body: dict[str, str] = {}
                if title is not None:
                    body["title"] = title
                if content is not None:
                    body["content"] = content

                if not body:
                    return "Nothing to update. Provide title and/or content."

                async with httpx.AsyncClient() as client:
                    response = await client.put(
                        f"{url}/api/internal/notebooks/{notebook_id}",
                        headers=headers_fn(),
                        json=body,
                        timeout=30.0,
                    )

                    if response.status_code == 200:
                        data = response.json()
                        nb = data.get("notebook", {})
                        return f"Updated notebook [{nb['id']}] \"{nb['title']}\""
                    elif response.status_code == 404:
                        return f"Notebook {notebook_id} not found."
                    else:
                        return f"Error updating notebook: HTTP {response.status_code}"
            except Exception as e:
                return f"Error: {str(e)}"

    if _reg("delete_notebook"):
        registered_count += 1

        @mcp_instance.tool()
        async def delete_notebook(notebook_id: int) -> str:
            """
            Delete a notebook by ID.

            Args:
                notebook_id: The ID of the notebook to delete
            """
            try:
                async with httpx.AsyncClient() as client:
                    response = await client.delete(
                        f"{url}/api/internal/notebooks/{notebook_id}",
                        headers=headers_fn(),
                        timeout=30.0,
                    )

                    if response.status_code == 200:
                        return f"Deleted notebook {notebook_id}."
                    elif response.status_code == 404:
                        return f"Notebook {notebook_id} not found."
                    else:
                        return f"Error deleting notebook: HTTP {response.status_code}"
            except Exception as e:
                return f"Error: {str(e)}"

    log_fn(f"notebook.py done — {registered_count} notebook tools registered")
