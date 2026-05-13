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

    # Fallback project path (same as FROM_PROJECT_PATH in server.py)
    from_project_path = os.getcwd()

    async def code_intelligence_skeleton(
        project_path: Optional[str] = None,
        token_budget: int = 2000,
        format: str = "compact",
    ) -> str:
        """
        Get a high-level structural overview of the entire project: top-level symbols ranked by importance (PageRank over reference graph).

        Use this FIRST when exploring an unfamiliar codebase — much cheaper than reading files one by one.

        Args:
            project_path: Project root path (defaults to caller's project)
            token_budget: Max tokens for the skeleton output (default 2000)
            format: Output format: "compact" or "detailed" (default "compact")
        """
        path = project_path or from_project_path
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{url}/api/internal/code-intelligence/skeleton",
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
        Get the structural outline of a file: exported symbols, classes, functions, types with signatures and line numbers.

        Much cheaper than reading the full file.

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
                    f"{url}/api/internal/code-intelligence/outline",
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
        Find all references to a symbol: function call, imports and class derivatives.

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
                    f"{url}/api/internal/code-intelligence/references",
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
                    f"{url}/api/internal/code-intelligence/dependencies",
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
        Search symbols by name pattern. Supports * wildcard.

        Faster than grep for finding function/class definitions.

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
                    f"{url}/api/internal/code-intelligence/search",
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

    # ── Advanced tools ───────────────────────────────────────────────────────

    async def code_intelligence_impact(
        symbol: str,
        project_path: Optional[str] = None,
        direction: str = "downstream",
        max_depth: int = 3,
        min_confidence: float = 0.5,
        include_tests: bool = False,
        file: Optional[str] = None,
    ) -> str:
        """
        Analyze the blast radius of a symbol: what depends on it (downstream) or what it depends on (upstream).

        Returns affected symbols grouped by distance, with confidence scores that decay with depth.
        Use this to understand the impact of changing a function, class, or variable.

        Args:
            symbol: The symbol name to analyze
            project_path: Project root path (defaults to caller's project)
            direction: "downstream" (what depends on me) or "upstream" (what I depend on)
            max_depth: Maximum traversal depth, 1-10 (default 3)
            min_confidence: Minimum confidence threshold, 0-1 (default 0.5)
            include_tests: Include test files in results (default false)
            file: Relative file path to disambiguate when same-name symbols exist in multiple files
        """
        proj = project_path or from_project_path
        try:
            async with httpx.AsyncClient() as client:
                params: dict = {
                    "project_path": proj,
                    "symbol": symbol,
                    "direction": direction,
                    "max_depth": str(max_depth),
                    "min_confidence": str(min_confidence),
                    "include_tests": str(include_tests).lower(),
                }
                if file:
                    params["file"] = file
                response = await client.get(
                    f"{url}/api/internal/code-intelligence/impact",
                    params=params,
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json()
                    if data.get("status") == "fresh" and data.get("data"):
                        return _format_impact(data["data"])
                    return data.get("hint", "Impact analysis not available.")
                elif response.status_code == 503:
                    return "Code intelligence service is initializing. Try again in a few seconds."
                else:
                    return f"Error: HTTP {response.status_code}"
        except Exception as e:
            return f"Impact analysis unavailable: {str(e)}. Use code_refs to find direct references."

    async def code_intelligence_detect_changes(
        project_path: Optional[str] = None,
        scope: str = "all",
        base_ref: Optional[str] = None,
        expand_impact: bool = True,
        impact_depth: int = 1,
    ) -> str:
        """
        Detect which symbols were affected by git changes and optionally expand their impact.

        Maps git diff hunks to code symbols, showing what functions/classes changed and what depends on them.

        Args:
            project_path: Project root path (defaults to caller's project)
            scope: "unstaged", "staged", "all" (default), or "compare" (requires base_ref)
            base_ref: Git ref for comparison (required when scope="compare", e.g. "main")
            expand_impact: Expand indirect impact via dependency graph (default true)
            impact_depth: Depth for impact expansion, 1-5 (default 1)
        """
        proj = project_path or from_project_path
        try:
            params = {
                "project_path": proj,
                "scope": scope,
                "expand_impact": str(expand_impact).lower(),
                "impact_depth": str(impact_depth),
            }
            if base_ref:
                params["base_ref"] = base_ref

            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{url}/api/internal/code-intelligence/detect-changes",
                    params=params,
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json()
                    if data.get("status") == "fresh" and data.get("data"):
                        return _format_detect_changes(data["data"])
                    return data.get("hint", "Detect changes not available.")
                elif response.status_code == 503:
                    return "Code intelligence service is initializing. Try again in a few seconds."
                elif response.status_code == 400:
                    try:
                        return f"Error: {response.json().get('error', 'Bad request')}"
                    except Exception:
                        return f"Error: HTTP {response.status_code}"
                else:
                    return f"Error: HTTP {response.status_code}"
        except Exception as e:
            return f"Detect changes unavailable: {str(e)}. Use git diff and Grep as alternatives."

    async def code_intelligence_callgraph(
        symbol: str,
        project_path: Optional[str] = None,
        direction: str = "both",
        depth: int = 2,
        include_tests: bool = False,
        file: Optional[str] = None,
    ) -> str:
        """
        Build a call graph centered on a symbol: who calls it and what it calls.

        Returns a graph of nodes and edges representing the call chain. Use this to understand execution flow.

        Args:
            symbol: The symbol name to trace calls for
            project_path: Project root path (defaults to caller's project)
            direction: "callers", "callees", or "both" (default)
            depth: Maximum traversal depth, 1-5 (default 2)
            include_tests: Include test files in results (default false)
            file: Relative file path to disambiguate when same-name symbols exist in multiple files
        """
        proj = project_path or from_project_path
        try:
            async with httpx.AsyncClient() as client:
                params: dict = {
                    "project_path": proj,
                    "symbol": symbol,
                    "direction": direction,
                    "depth": str(depth),
                    "include_tests": str(include_tests).lower(),
                }
                if file:
                    params["file"] = file
                response = await client.get(
                    f"{url}/api/internal/code-intelligence/callgraph",
                    params=params,
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json()
                    if data.get("status") == "fresh" and data.get("data"):
                        return _format_callgraph(data["data"])
                    return data.get("hint", "Call graph not available.")
                elif response.status_code == 503:
                    return "Code intelligence service is initializing. Try again in a few seconds."
                else:
                    return f"Error: HTTP {response.status_code}"
        except Exception as e:
            return f"Call graph unavailable: {str(e)}. Use code_refs to find direct callers."

    async def code_intelligence_rename(
        symbol: str,
        new_name: str,
        project_path: Optional[str] = None,
        file: Optional[str] = None,
        dry_run: bool = True,
        include_text_search: bool = True,
    ) -> str:
        """
        Plan or execute a coordinated multi-file rename for a symbol.

        Finds all references (graph-based + text search), detects conflicts, and generates an edit plan.
        Default is dry_run=true (plan only). Set dry_run=false to apply changes.

        Args:
            symbol: Current symbol name to rename
            new_name: Desired new name
            project_path: Project root path (defaults to caller's project)
            file: Relative file path to disambiguate when same-name symbols exist in multiple files
            dry_run: If true (default), return plan only. If false, apply the rename.
            include_text_search: Include ripgrep text search for references not in the index (default true)
        """
        proj = project_path or from_project_path
        try:
            async with httpx.AsyncClient() as client:
                body: dict = {
                    "projectPath": proj,
                    "symbol": symbol,
                    "newName": new_name,
                    "dryRun": dry_run,
                    "includeTextSearch": include_text_search,
                }
                if file:
                    body["file"] = file
                response = await client.post(
                    f"{url}/api/internal/code-intelligence/rename",
                    json=body,
                    headers=headers_fn(),
                    timeout=60.0,
                )
                if response.status_code == 200:
                    data = response.json()
                    if data.get("status") == "fresh" and data.get("data"):
                        return _format_rename(data["data"])
                    return data.get("hint", "Rename not available.")
                elif response.status_code == 503:
                    return "Code intelligence service is initializing. Try again in a few seconds."
                else:
                    return f"Error: HTTP {response.status_code}"
        except Exception as e:
            return f"Rename unavailable: {str(e)}. Use Grep and Edit tools for manual rename."

    # ── Format helpers ───────────────────────────────────────────────────────

    def _format_impact(data: dict) -> str:
        """Format impact result as readable text."""
        target = data.get("target", {})
        lines = [f"Impact analysis for `{target.get('name', '?')}` ({data.get('direction', '?')})", ""]

        by_depth = data.get("byDepth", {})
        for depth_str in sorted(by_depth.keys(), key=int):
            group = by_depth[depth_str]
            lines.append(f"### Depth {depth_str}")
            for sym in group.get("symbols", []):
                conf = f"{sym['confidence']:.0%}"
                lines.append(f"  - `{sym['name']}` ({sym['kind']}) in {sym['file']}:{sym['line']} [{conf} via {sym['via']}]")
            lines.append("")

        lines.append(f"**Total affected:** {data.get('totalAffected', 0)} symbols across {len(data.get('affectedFiles', []))} files")
        if data.get("truncated"):
            lines.append("Results truncated at 200 symbols")
        return "\n".join(lines)

    def _format_detect_changes(data: dict) -> str:
        """Format detect-changes result as readable text."""
        lines = [f"Changes detected ({data.get('scope', '?')})", ""]

        for cf in data.get("changedFiles", []):
            lines.append(f"### {cf['path']}")
            for ds in cf.get("directSymbols", []):
                lines.append(f"  > `{ds['name']}` ({ds['kind']}) — {ds['changeType']}")
            for ids in cf.get("indirectSymbols", []):
                conf = f"{ids['confidence']:.0%}"
                lines.append(f"  ~ `{ids['name']}` ({ids['kind']}) in {ids['file']}:{ids['line']} [{conf} via {ids['via']}]")
            lines.append("")

        summary = data.get("summary", {})
        lines.append(f"**Summary:** {summary.get('filesChanged', 0)} files, {summary.get('directSymbolsAffected', 0)} direct + {summary.get('indirectSymbolsAffected', 0)} indirect symbols")
        return "\n".join(lines)

    def _format_callgraph(data: dict) -> str:
        """Format call graph result as readable text."""
        root = data.get("root", {})
        lines = [f"Call graph for `{root.get('name', '?')}` (depth {data.get('depth', '?')})", ""]

        lines.append(f"**Nodes:** {len(data.get('nodes', []))}")
        for node in data.get("nodes", []):
            lines.append(f"  - `{node['name']}` ({node['kind']}) in {node['file']}:{node['line']}")
        lines.append("")

        lines.append(f"**Edges:** {len(data.get('edges', []))}")
        for edge in data.get("edges", []):
            lines.append(f"  - {edge['from']} -> {edge['to']} (line {edge['line']})")

        if data.get("truncated"):
            lines.append("\nGraph truncated at 100 nodes")
        return "\n".join(lines)

    def _format_rename(data: dict) -> str:
        """Format rename result as readable text."""
        mode = "DRY RUN" if data.get("dryRun") else "APPLIED"
        lines = [f"Rename `{data.get('symbol', '?')}` -> `{data.get('newName', '?')}` [{mode}]", ""]

        defn = data.get("definition", {})
        lines.append(f"**Definition:** {defn.get('file', '?')}:{defn.get('line', '?')} ({defn.get('kind', '?')})")
        lines.append("")

        lines.append(f"**Edits ({len(data.get('edits', []))}):**")
        for edit in data.get("edits", []):
            conf_tag = f" [{edit['confidence']:.0%}]" if edit['confidence'] < 1.0 else ""
            lines.append(f"  {edit['file']}:{edit['line']} — `{edit['oldText']}` -> `{edit['newText']}` ({edit['source']}{conf_tag})")

        if data.get("warnings"):
            lines.append("")
            lines.append(f"**Warnings ({len(data['warnings'])}):**")
            for w in data["warnings"]:
                lines.append(f"  [{w['type']}] {w['message']}")

        lines.append("")
        summary = data.get("summary", {})
        lines.append(f"**Summary:** {summary.get('filesAffected', 0)} files, {summary.get('graphEdits', 0)} graph edits + {summary.get('textSearchEdits', 0)} text search edits, {summary.get('warningCount', 0)} warnings")
        return "\n".join(lines)

    return {
        "code_skeleton": code_intelligence_skeleton,
        "code_outline": code_intelligence_outline,
        "code_refs": code_intelligence_references,
        "code_deps": code_intelligence_dependencies,
        "code_search": code_intelligence_search,
        "code_impact": code_intelligence_impact,
        "code_detect_changes": code_intelligence_detect_changes,
        "code_callgraph": code_intelligence_callgraph,
        "code_rename": code_intelligence_rename,
    }


def register(mcp_instance, url, headers_fn, log_fn):
    """Backward compat: register tools with MCP."""
    log_fn("code_intelligence_tools.py registering code intelligence tools...")
    tools = get_tools(url, headers_fn, log_fn)
    for fn in tools.values():
        mcp_instance.tool()(fn)
    log_fn("code_intelligence_tools.py done — 9 code intelligence tools registered")
