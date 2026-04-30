"""
Code Intelligence MCP Tools

Provides tools for querying the code intelligence service: project skeleton,
file outlines, symbol references, dependency graphs, and symbol search.

NOTE: This module is imported by server.py at module-level.  To avoid a
circular-import issue we must NOT do ``from server import ...`` at the top
of this file.  Instead we accept the shared objects via ``register()``.
"""

import os
import json
import httpx
from typing import Optional


def get_tools(url, headers_fn, log_fn) -> dict:
    """Return {name: async_fn} without MCP registration."""

    # Code intelligence service runs on port 3002
    ci_url = url.replace(":3001", ":3002").replace(":3000", ":3002")

    # Fallback project path (same as FROM_PROJECT_PATH in server.py)
    from_project_path = os.getcwd()

    async def code_intelligence_skeleton(
        project_path: Optional[str] = None,
        token_budget: int = 2000,
        format: str = "compact",
    ) -> str:
        """
        Get a high-level structural overview of the entire project: top-level symbols ranked by
        importance (PageRank over reference graph). Use this FIRST when exploring an unfamiliar
        codebase — much cheaper than reading files one by one.

        Args:
            project_path: Project root path (defaults to caller's project)
            token_budget: Max tokens for the skeleton output (default 2000)
            format: Output format: "compact" or "detailed" (default "compact")
        """
        path = project_path or from_project_path
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{ci_url}/api/internal/code-intelligence/skeleton",
                    params={
                        "project_path": path,
                        "token_budget": str(token_budget),
                        "format": format,
                    },
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json()
                    if data.get("status") == "fresh" and data.get("data"):
                        return data["data"]["content"]
                    return data.get("hint", "Code intelligence index not available. Use Glob to explore the project structure.")
                elif response.status_code == 503:
                    return "Code intelligence service is initializing. Try again in a few seconds, or use Glob/Read to explore."
                else:
                    return f"Error: HTTP {response.status_code}"
        except Exception as e:
            return f"Code intelligence unavailable: {str(e)}. Use Glob to explore the project structure."

    async def code_intelligence_outline(
        path: str,
        project_path: Optional[str] = None,
        include_private: bool = False,
        include_body_preview: bool = False,
    ) -> str:
        """
        Get the structural outline of a file: exported symbols, classes, functions, types with
        signatures and line numbers. Much cheaper than reading the full file.

        Args:
            path: File path (relative to project root)
            project_path: Project root path (defaults to caller's project)
            include_private: Include non-exported symbols (default false)
            include_body_preview: Include first few lines of function/method bodies (default false)
        """
        proj = project_path or from_project_path
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{ci_url}/api/internal/code-intelligence/outline",
                    params={
                        "project_path": proj,
                        "path": path,
                        "include_private": str(include_private).lower(),
                        "include_body_preview": str(include_body_preview).lower(),
                    },
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json()
                    if data.get("formatted"):
                        return data["formatted"]
                    if data.get("status") == "fresh" and data.get("data"):
                        # Fallback: format the data ourselves
                        symbols = data["data"]
                        lines = [f"{path} ({len(symbols)} symbols)", ""]
                        for s in symbols:
                            export_tag = "export " if s.get("exported") else ""
                            line_range = f"L{s['lineStart']}" if s['lineStart'] == s['lineEnd'] else f"L{s['lineStart']}-L{s['lineEnd']}"
                            read_hint = f"[read: offset={s['lineStart']}, limit={s['lineEnd'] - s['lineStart'] + 1}]"
                            indent = "  " if s.get("parentName") else ""
                            sig = s.get("signature") or f"{s['kind']} {s['name']}"
                            lines.append(f"{indent}{export_tag}{sig}  // {line_range}  {read_hint}")
                        return "\n".join(lines)
                    return data.get("hint", "File not indexed yet. Use Read tool to view the file.")
                elif response.status_code == 503:
                    return "Code intelligence service is initializing. Use Read tool to view the file."
                else:
                    return f"Error: HTTP {response.status_code}"
        except Exception as e:
            return f"Code intelligence unavailable: {str(e)}. Use Read tool to view the file."

    async def code_intelligence_references(
        symbol: str,
        project_path: Optional[str] = None,
        kind: str = "all",
        limit: int = 20,
    ) -> str:
        """
        Find all references to a symbol: who calls this function, who imports this type,
        who extends this class.

        Args:
            symbol: Symbol name to find references for
            project_path: Project root path (defaults to caller's project)
            kind: Filter by reference kind: "all", "call", "import", "type_ref", "extends", "instantiate", "assignment", "write" (default "all")
            limit: Maximum number of results (default 20)
        """
        proj = project_path or from_project_path
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{ci_url}/api/internal/code-intelligence/references",
                    params={
                        "project_path": proj,
                        "symbol": symbol,
                        "kind": kind,
                        "limit": str(limit),
                    },
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json()
                    if data.get("status") == "fresh" and data.get("data"):
                        refs = data["data"]
                        if not refs:
                            return f"No references found for '{symbol}'."
                        lines = [f"References to '{symbol}' ({len(refs)} found):", ""]
                        for r in refs:
                            lines.append(f"  {r['fromFile']}:{r['fromLine']}  ({r['refKind']})")
                        return "\n".join(lines)
                    return data.get("hint", f"No references found for '{symbol}'. Use Grep to search.")
                elif response.status_code == 503:
                    return "Code intelligence service is initializing. Use Grep to search for references."
                else:
                    return f"Error: HTTP {response.status_code}"
        except Exception as e:
            return f"Code intelligence unavailable: {str(e)}. Use Grep to search for references."

    async def code_intelligence_dependencies(
        path: str,
        project_path: Optional[str] = None,
        direction: str = "both",
    ) -> str:
        """
        Get the import/dependency graph for a file: what it imports and what imports it.

        Args:
            path: File path (relative to project root)
            project_path: Project root path (defaults to caller's project)
            direction: "imports", "imported_by", or "both" (default "both")
        """
        proj = project_path or from_project_path
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{ci_url}/api/internal/code-intelligence/dependencies",
                    params={
                        "project_path": proj,
                        "path": path,
                        "direction": direction,
                    },
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json()
                    if data.get("status") == "fresh" and data.get("data"):
                        deps = data["data"]
                        lines = [f"Dependencies for {path}:", ""]
                        if deps.get("imports"):
                            lines.append(f"Imports ({len(deps['imports'])}):")
                            for f in deps["imports"]:
                                lines.append(f"  → {f}")
                        if deps.get("importedBy"):
                            lines.append(f"\nImported by ({len(deps['importedBy'])}):")
                            for f in deps["importedBy"]:
                                lines.append(f"  ← {f}")
                        if not deps.get("imports") and not deps.get("importedBy"):
                            lines.append("  No dependencies found.")
                        return "\n".join(lines)
                    return data.get("hint", "File not indexed. Use Grep to search for imports.")
                elif response.status_code == 503:
                    return "Code intelligence service is initializing. Use Grep to search for imports."
                else:
                    return f"Error: HTTP {response.status_code}"
        except Exception as e:
            return f"Code intelligence unavailable: {str(e)}. Use Grep to search for imports."

    async def code_intelligence_search(
        query: str,
        project_path: Optional[str] = None,
        kind: str = "all",
        exported_only: bool = False,
        limit: int = 20,
    ) -> str:
        """
        Search symbols by name pattern. Faster than grep for finding function/class definitions.
        Supports * wildcard (e.g. "create*Service").

        Args:
            query: Symbol name or pattern (supports * wildcard)
            project_path: Project root path (defaults to caller's project)
            kind: Filter by kind: "all", "function", "class", "interface", "type", "method" (default "all")
            exported_only: Only return exported symbols (default false)
            limit: Maximum number of results (default 20)
        """
        proj = project_path or from_project_path
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{ci_url}/api/internal/code-intelligence/search",
                    params={
                        "project_path": proj,
                        "query": query,
                        "kind": kind,
                        "exported_only": str(exported_only).lower(),
                        "limit": str(limit),
                    },
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json()
                    if data.get("status") == "fresh" and data.get("data"):
                        results = data["data"]
                        if not results:
                            return f"No symbols matching '{query}' found."
                        lines = [f"Symbols matching '{query}' ({len(results)} found):", ""]
                        for r in results:
                            export_tag = "export " if r.get("exported") else ""
                            sig = r.get("signature") or f"{r['kind']} {r['name']}"
                            read_hint = f"[read: offset={r['lineStart']}, limit={r['lineEnd'] - r['lineStart'] + 1}]"
                            lines.append(f"  {r['file']}:{r['lineStart']}  {export_tag}{sig}  {read_hint}")
                        return "\n".join(lines)
                    return data.get("hint", f"No results for '{query}'. Use Grep to search.")
                elif response.status_code == 503:
                    return "Code intelligence service is initializing. Use Grep to search for symbols."
                else:
                    return f"Error: HTTP {response.status_code}"
        except Exception as e:
            return f"Code intelligence unavailable: {str(e)}. Use Grep to search for symbols."

    return {
        "code_intelligence_skeleton": code_intelligence_skeleton,
        "code_intelligence_outline": code_intelligence_outline,
        "code_intelligence_references": code_intelligence_references,
        "code_intelligence_dependencies": code_intelligence_dependencies,
        "code_intelligence_search": code_intelligence_search,
    }


def register(mcp_instance, url, headers_fn, log_fn):
    """Backward compat: register tools with MCP."""
    log_fn("code_intelligence_tools.py registering code intelligence tools...")
    tools = get_tools(url, headers_fn, log_fn)
    for fn in tools.values():
        mcp_instance.tool()(fn)
    log_fn("code_intelligence_tools.py done — 5 code intelligence tools registered")
