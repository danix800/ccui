"""
Knowledge Store MCP Tools

Provides tools for querying, saving, linking, and managing knowledge entries
in the shared CCUI knowledge store.

NOTE: This module is imported by server.py at module-level.  To avoid a
circular-import issue we must NOT do ``from server import ...`` at the top
of this file.  Instead we accept the shared objects via ``register()``.
"""

import os
import json
import httpx
from typing import Optional


async def _write_session_refs(url: str, headers_fn, session_id: str, entry_ids: list[str], ref_type: str) -> None:
    """Write session knowledge refs to the backend (best-effort)."""
    if not session_id or not entry_ids:
        return
    try:
        async with httpx.AsyncClient() as client:
            await client.post(
                f"{url}/api/internal/knowledge/session-refs",
                headers=headers_fn(),
                json={
                    "sessionId": session_id,
                    "entryIds": entry_ids,
                    "refType": ref_type,
                },
                timeout=10.0,
            )
    except Exception:
        pass  # Best-effort, don't block tool response


def _fmt_knowledge_entry(e: dict) -> dict:
    """Format a knowledge entry dict for structured JSON tool responses."""
    result = {
        "id": e.get("id", ""),
        "title": e.get("title") or "",
        "content": e.get("content", ""),
        "category": e.get("category", ""),
        "confidence": e.get("confidence", 0),
        "scope": e.get("scope", ""),
        "tags": e.get("tags", []),
        "status": e.get("status", ""),
        "updatedAt": (e.get("updatedAt") or "")[:10],
        "useCount": e.get("useCount", 0),
    }
    # Only include evidence if non-empty
    evidence = e.get("evidence", [])
    if evidence:
        result["evidence"] = evidence
    return result


def _fmt_knowledge_catalog_entry(e: dict) -> dict:
    """Format a knowledge entry as catalog summary (title + ID only, no content)."""
    return {
        "id": e.get("id", "")[:8],
        "title": e.get("title") or "",
        "category": e.get("category", ""),
        "confidence": e.get("confidence", 0),
        "scope": e.get("scope", ""),
        "tags": e.get("tags", []),
        "updatedAt": (e.get("updatedAt") or "")[:10],
    }


def get_tools(url, headers_fn, log_fn) -> dict:
    """Return {name: async_fn} without MCP registration."""

    async def save_knowledge(
        title: str,
        content: str,
        category: str,
        scope: str,
        tags: list[str] = [],
        confidence: float = 0.7,
        evidence: list[str] = [],
        supersedes: list[str] = [],
        project_id: Optional[str] = None,
        project_path: Optional[str] = None,
        branch: Optional[str] = None,
        source_type: str = "session",
        source_tool: Optional[str] = None,
        source_id: Optional[str] = None,
    ) -> str:
        """
        Save a knowledge entry to the shared CCUI knowledge store.

        Categories (choose carefully):
          - pattern: Recurring code/architecture conventions observed in code
          - decision: Architecture/design choices WITH rationale (why, not just what)
          - gotcha: Non-obvious pitfalls or footguns that caused/could cause bugs
          - preference: Explicit user/team preferences for tools, style, conventions
          - fact: Objective project facts (URLs, ports, credentials, limits)

        Returns warnings if similar entries exist. Use link_knowledge(action='supersede')
        to replace older entries when appropriate.

        Args:
            title: Concise summary (10-50 chars). Shown as catalog index line.
                Don't repeat category in title.
            content: Full entry (200-800 chars). Self-contained, no session context.
            category: pattern | decision | gotcha | preference | fact
            scope: 'global', 'project:<project_id>', 'branch:<branch_name>', or 'session:<app-session-id>'.
                Most knowledge is project-specific. Set project_id when using 'project:...'.
                Use 'session:...' for per-session context that survives compaction.
            tags: Optional filtering tags (e.g. ["websocket", "auth"])
            confidence: 0.0-1.0 (default 0.7)
            evidence: File:line references (e.g. ["src/ws.ts:42"])
            supersedes: Entry IDs this replaces
            project_id: Normalized git remote (e.g. "github.com/user/repo").
                Required when scope is 'project:...' (unless project_path is provided).
            project_path: Absolute path to the project directory (e.g. "/Users/me/Sources/my-project").
                The backend will auto-resolve this to a canonical project_id via git remote.
                Use this when you don't know the project_id but have the project path.
            branch: Branch name (for scope 'branch:...')
            source_type: 'session' (default) | 'extraction' | 'human'
            source_tool: 'claude-code' | 'codex' | 'opencode' | 'manual'
            source_id: Session ID of the saving session
        """
        try:
            async with httpx.AsyncClient() as client:
                payload = {
                    "title": title,
                    "content": content,
                    "category": category,
                    "scope": scope,
                    "tags": tags,
                    "confidence": confidence,
                    "evidence": evidence,
                    "supersedes": supersedes,
                    "sourceType": source_type,
                }
                if project_id:
                    payload["projectId"] = project_id
                if project_path:
                    payload["projectPath"] = project_path
                if branch:
                    payload["branch"] = branch
                if source_tool:
                    payload["sourceTool"] = source_tool
                if source_id:
                    payload["sourceId"] = source_id

                response = await client.post(
                    f"{url}/api/internal/knowledge",
                    headers=headers_fn(),
                    json=payload,
                    timeout=30.0,
                )

                if response.status_code in (200, 201):
                    data = response.json()
                    entry = data.get("entry", {})
                    result: dict = {"id": entry.get("id")}
                    similar = data.get("similarEntries", [])
                    if similar:
                        lines = []
                        for s in similar:
                            e = s.get("entry", {})
                            sim = s.get("similarity", 0)
                            matched = s.get("matchedBy", "content")
                            sim_pct = f"{sim * 100:.0f}%"
                            lines.append(
                                f'- [{e.get("id","")[:8]}] [{e.get("category","")}] '
                                f'"{e.get("title","")}" (similarity: {sim_pct}, matched by: {matched})'
                            )
                        result["similar_entries_warning"] = (
                            "Similar entries already exist in the knowledge store:\n"
                            + "\n".join(lines)
                            + "\nReview with query_knowledge(entry_ids=[...]) and use "
                            "link_knowledge(action='supersede') to replace if appropriate."
                        )
                    return json.dumps(result)
                else:
                    return f"Error saving knowledge: HTTP {response.status_code} — {response.text[:200]}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def query_knowledge(
        query: str = "",
        scope: Optional[str] = None,
        project_id: Optional[str] = None,
        category: Optional[str] = None,
        tags: list[str] = [],
        min_confidence: float = 0.3,
        limit: int = 20,
        include_deprecated: bool = False,
    ) -> str:
        """
        Query the knowledge store. Returns catalog summaries (title, category, tags), NOT full content.

        Use get_knowledge(entry_ids=[...]) for full details.

        Args:
            query: Full-text search query (empty = list all matching filters)
            scope: 'global', 'project:<id>', 'branch:<name>', or 'session:<app-session-id>'
            project_id: Filter by project (e.g. "github.com/user/repo")
            category: pattern | decision | gotcha | preference | fact
            tags: Filter entries having any of these tags
            min_confidence: Minimum confidence (default 0.3)
            limit: Max entries to return (default 20)
            include_deprecated: Include deprecated entries (default False)
        """
        try:
            async with httpx.AsyncClient() as client:
                params: dict = {
                    "minConfidence": str(min_confidence),
                    "limit": str(limit),
                }
                if query:
                    params["q"] = query
                if scope:
                    params["scope"] = scope
                if project_id:
                    params["projectId"] = project_id
                if category:
                    params["category"] = category
                if tags:
                    params["tags"] = ",".join(tags)
                if include_deprecated:
                    params["includeDeprecated"] = "true"

                response = await client.get(
                    f"{url}/api/internal/knowledge",
                    headers=headers_fn(),
                    params=params,
                    timeout=30.0,
                )

                if response.status_code == 200:
                    data = response.json()
                    entries = data.get("entries", [])
                    if not entries:
                        return json.dumps({"count": 0, "entries": []})

                    # Track refs (best-effort)
                    entry_ids = [e.get("id") for e in entries if e.get("id")]
                    if entry_ids:
                        session_id = os.environ.get("APP_SESSION_ID", "")
                        await _write_session_refs(url, headers_fn, session_id, entry_ids, "tool_query")

                    return json.dumps({
                        "count": len(entries),
                        "entries": [_fmt_knowledge_catalog_entry(e) for e in entries],
                        "hint": "Use get_knowledge(entry_ids=[...]) to read full content of entries above.",
                    })
                else:
                    return f"Error querying knowledge: HTTP {response.status_code} — {response.text[:200]}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def get_knowledge(
        entry_ids: list[str],
    ) -> str:
        """
        Get full content of specific knowledge entries by ID.

        Use this after reviewing the knowledge catalog injected in your context.
        Pass the 8-character ID prefixes shown in the catalog to read full details.

        Args:
            entry_ids: List of entry IDs or ID prefixes (e.g. ["3530c40b", "a1b2c3d4"])
        """
        if not entry_ids:
            return "Error: entry_ids must be a non-empty list."

        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{url}/api/internal/knowledge/batch-get",
                    headers=headers_fn(),
                    json={"ids": entry_ids},
                    timeout=30.0,
                )
                if response.status_code != 200:
                    return f"Error: batch-get returned {response.status_code}: {response.text}"
                data = response.json()
                entries = data.get("entries", [])

            if not entries:
                return json.dumps({"count": 0, "entries": []})

            # Track refs (best-effort)
            found_ids = [e.get("id") for e in entries if e.get("id")]
            if found_ids:
                session_id = os.environ.get("APP_SESSION_ID", "")
                await _write_session_refs(url, headers_fn, session_id, found_ids, "tool_query")

            return json.dumps({"count": len(entries), "entries": [_fmt_knowledge_entry(e) for e in entries]})
        except Exception as e:
            return f"Error: {str(e)}"

    async def list_knowledge(
        scope: Optional[str] = None,
        category: Optional[str] = None,
        sort_by: str = "updated_at",
        limit: int = 20,
        offset: int = 0,
    ) -> str:
        """
        Browse knowledge entries with pagination (no text search).

        Args:
            scope: 'global', 'project:<id>', 'branch:<name>', or 'session:<app-session-id>'
            category: pattern | decision | gotcha | preference | fact
            sort_by: updated_at (default) | confidence | use_count
            limit: Entries per page (default 20)
            offset: Pagination offset (default 0)
        """
        try:
            async with httpx.AsyncClient() as client:
                params: dict = {
                    "limit": str(limit),
                    "offset": str(offset),
                    "sortBy": sort_by,
                }
                if scope:
                    params["scope"] = scope
                if category:
                    params["category"] = category

                response = await client.get(
                    f"{url}/api/internal/knowledge",
                    headers=headers_fn(),
                    params=params,
                    timeout=30.0,
                )

                if response.status_code == 200:
                    data = response.json()
                    entries = data.get("entries", [])
                    total = data.get("totalCount", len(entries))
                    if not entries:
                        return json.dumps({"count": 0, "total": total, "entries": []})
                    return json.dumps({
                        "count": len(entries),
                        "total": total,
                        "offset": offset,
                        "entries": [_fmt_knowledge_catalog_entry(e) for e in entries],
                        "hint": "Use get_knowledge(entry_ids=[...]) to read full content.",
                    })
                else:
                    return f"Error listing knowledge: HTTP {response.status_code} — {response.text[:200]}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def link_knowledge(
        entry_id: str,
        action: str,
        target_id: Optional[str] = None,
        reason: str = "",
    ) -> str:
        """
        Manage knowledge entry lifecycle.

        Actions:
          - 'supersede': entry_id replaces target_id (target deprecated)
          - 'deprecate': mark entry as no longer accurate (deprecates target_id if given, else entry_id)
          - 'contest': mark target_id as contested by entry_id

        Args:
            entry_id: The acting knowledge entry ID
            action: 'supersede' | 'deprecate' | 'contest'
            target_id: The entry being acted upon
            reason: Explanation for audit trail
        """
        try:
            async with httpx.AsyncClient() as client:
                payload = {
                    "action": action,
                    "reason": reason,
                }
                if target_id:
                    payload["targetId"] = target_id

                response = await client.post(
                    f"{url}/api/internal/knowledge/{entry_id}/link",
                    headers=headers_fn(),
                    json=payload,
                    timeout=30.0,
                )

                if response.status_code == 200:
                    data = response.json()
                    entry = data.get("entry", {})
                    target = data.get("target", {})

                    lines = [f"Knowledge link action '{action}' completed:"]
                    if entry:
                        lines.append(
                            f"  Entry [{entry.get('id', '')[:8]}]: "
                            f"status={entry.get('status')} — {entry.get('content', '')[:80]}"
                        )
                    if target:
                        lines.append(
                            f"  Target [{target.get('id', '')[:8]}]: "
                            f"status={target.get('status')} — {target.get('content', '')[:80]}"
                        )
                    if reason:
                        lines.append(f"  Reason: {reason}")
                    return "\n".join(lines)
                elif response.status_code == 404:
                    return f"Error: Knowledge entry '{entry_id}' not found."
                elif response.status_code == 400:
                    return f"Error: {response.json().get('error', 'Bad request')}"
                else:
                    return f"Error: HTTP {response.status_code} — {response.text[:200]}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def link_sessions(
        source_session_id: str,
        target_session_id: str,
        bidirectional: bool = True,
    ) -> str:
        """
        Create a session link for cross-session knowledge sharing.

        Linked sessions can access each other's session-scoped knowledge entries.

        Args:
            source_session_id: The session whose knowledge will be shared (knowledge source)
            target_session_id: The session that will receive the knowledge (knowledge consumer)
            bidirectional: If True (default), create links in both directions
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{url}/api/internal/knowledge/session-links",
                    headers=headers_fn(),
                    json={
                        "sourceSessionId": source_session_id,
                        "targetSessionId": target_session_id,
                        "bidirectional": bidirectional,
                    },
                    timeout=30.0,
                )

                if response.status_code == 200:
                    direction = "bidirectional" if bidirectional else "unidirectional"
                    return (
                        f"Session link created ({direction}):\n"
                        f"  Source: {source_session_id}\n"
                        f"  Target: {target_session_id}\n"
                        f"Knowledge from the source session will now be visible to the target session."
                    )
                elif response.status_code == 400:
                    return f"Error: {response.json().get('error', 'Bad request')}"
                else:
                    return f"Error: HTTP {response.status_code} — {response.text[:200]}"
        except Exception as e:
            return f"Error: {str(e)}"

    async def reinforce_knowledge(
        entry_id: str,
        confidence: Optional[float] = None,
    ) -> str:
        """
        Reinforce a knowledge entry's confidence.

        Call when verifying accuracy or citing knowledge in your work.

        Args:
            entry_id: The knowledge entry ID
            confidence: Absolute confidence 0-1 (e.g. 0.95). If omitted, bumps +0.05.
        """
        try:
            async with httpx.AsyncClient() as client:
                payload: dict = {}
                if confidence is not None:
                    payload["confidence"] = confidence
                response = await client.post(
                    f"{url}/api/internal/knowledge/{entry_id}/reinforce",
                    headers=headers_fn(),
                    json=payload,
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json()
                    # Track ref (best-effort)
                    session_id = os.environ.get("APP_SESSION_ID", "")
                    await _write_session_refs(url, headers_fn, session_id, [entry_id], "tool_reinforce")
                    return f"Reinforced entry {entry_id}. New confidence: {data.get('confidence', 'unknown')}"
                elif response.status_code == 404:
                    return f"Entry {entry_id} not found."
                else:
                    return f"Error: HTTP {response.status_code} — {response.text}"
        except Exception as e:
            return f"Error reinforcing knowledge: {str(e)}"

    async def cleanup_knowledge() -> str:
        """
        Run knowledge store cleanup (safe, idempotent).

        1. Decay: not used in 24h -> -0.01 confidence/day (floor 0.1)
        2. Deprecate: confidence < 0.3 -> auto-deprecated
        3. Resolve: contested entries with gap > 0.3 after 7+ days
        4. Purge: deprecated 90+ days -> permanently deleted
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{url}/api/internal/knowledge/cleanup",
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    data = response.json()
                    return (
                        f"Knowledge cleanup complete:\n"
                        f"  - Decayed: {data.get('decayed', 0)} entries (confidence reduced)\n"
                        f"  - Deprecated: {data.get('deprecated', 0)} entries (marked deprecated)\n"
                        f"  - Resolved: {data.get('resolved', 0)} contested entries (winner kept)\n"
                        f"  - Deleted: {data.get('deleted', 0)} entries (permanently removed)"
                    )
                else:
                    return f"Error: HTTP {response.status_code} — {response.text}"
        except Exception as e:
            return f"Error running cleanup: {str(e)}"

    async def delete_knowledge(entry_id: str) -> str:
        """
        Delete a knowledge entry.

        No longer appears in queries. Hard-deleted after 30 days.
        Use link_knowledge(action='deprecate') if the entry is
        outdated but still has reference value.

        Args:
            entry_id: The knowledge entry ID to delete
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.delete(
                    f"{url}/api/internal/knowledge/{entry_id}",
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    return f"Knowledge entry {entry_id} marked as deleted (soft-delete). It will be permanently removed after 30 days."
                elif response.status_code == 404:
                    return f"Entry {entry_id} not found."
                else:
                    return f"Error: HTTP {response.status_code} — {response.text}"
        except Exception as e:
            return f"Error deleting knowledge entry: {str(e)}"

    async def consolidate_knowledge(
        scope: str = "global",
        category: Optional[str] = None,
        min_entries: int = 5,
        dry_run: bool = False,
    ) -> str:
        """
        Consolidate knowledge entries: cluster by shared tags and extract higher-order patterns using LLM.
        Creates new 'pattern' entries from groups of related facts/decisions.

        Entries with sourceType 'consolidation' are excluded from re-consolidation to avoid recursion.
        Each cluster needs >= 3 entries sharing >= 2 tags. Max 50 source entries per run.

        Args:
            scope: Scope to consolidate (default 'global')
            category: Optional category filter (pattern | decision | gotcha | preference | fact)
            min_entries: Minimum entries required to attempt consolidation (default 5)
            dry_run: If true, preview clusters and potential patterns without saving (default false)
        """
        try:
            async with httpx.AsyncClient() as client:
                payload = {"scope": scope, "minEntries": min_entries, "dryRun": dry_run}
                if category:
                    payload["category"] = category

                response = await client.post(
                    f"{url}/api/internal/knowledge/consolidate",
                    headers=headers_fn(),
                    json=payload,
                    timeout=60.0,
                )
                if response.status_code == 200:
                    data = response.json()
                    clusters = data.get("clustersFound", 0)
                    created = data.get("patternsCreated", 0)
                    patterns = data.get("patterns", [])

                    mode = "DRY RUN" if dry_run else "LIVE"
                    lines = [f"# Knowledge Consolidation ({mode})\n"]
                    lines.append(f"Clusters found: {clusters}")
                    lines.append(f"Patterns {'identified' if dry_run else 'created'}: {created}\n")

                    for i, p in enumerate(patterns, 1):
                        cluster = p.get("cluster", {})
                        lines.append(f"## Pattern {i}: {p.get('title', 'Untitled')}")
                        lines.append(f"  Tags: {', '.join(cluster.get('sharedTags', []))}")
                        lines.append(f"  Source entries: {cluster.get('entryCount', 0)}")
                        lines.append(f"  Content: {p.get('content', '')}\n")

                    if not patterns:
                        lines.append("No patterns extracted (LLM found no consolidatable patterns).")

                    return "\n".join(lines)
                else:
                    return f"Error: HTTP {response.status_code} — {response.text[:200]}"
        except Exception as e:
            return f"Error consolidating knowledge: {str(e)}"

    async def knowledge_metrics(days: int = 7) -> str:
        """
        Get knowledge store metrics: inventory, activity, and lifecycle stats.

        Args:
            days: Time window for activity metrics (default 7)
        """
        try:
            async with httpx.AsyncClient() as client:
                response = await client.get(
                    f"{url}/api/internal/knowledge/metrics",
                    params={"days": str(days)},
                    headers=headers_fn(),
                    timeout=30.0,
                )
                if response.status_code == 200:
                    d = response.json()
                    inv = d.get("inventory", {})
                    act = d.get("activity", {})
                    lc = d.get("lifecycle", {})

                    lines = [f"# Knowledge Store Metrics (last {days} days)\n"]

                    # Inventory
                    lines.append(f"## Inventory: {inv.get('total', 0)} total entries")
                    lines.append(f"  Status: {inv.get('byStatus', {})}")
                    lines.append(f"  Categories: {inv.get('byCategory', {})}")
                    lines.append(f"  Sources: {inv.get('bySourceType', {})}")
                    conf = inv.get("confidenceHistogram", {})
                    if conf:
                        bars = " | ".join(f"{k}: {v}" for k, v in sorted(conf.items()))
                        lines.append(f"  Confidence: {bars}")

                    # Activity
                    lines.append(f"\n## Activity (last {days} days)")
                    lines.append(f"  Created: {act.get('recentCreated', 0)}")
                    lines.append(f"  Updated: {act.get('recentUpdated', 0)}")
                    lines.append(f"  Used: {act.get('recentUsed', 0)}")
                    lines.append(f"  Stale (>30d unused): {act.get('staleCount', 0)}")
                    top = act.get("topEntries", [])
                    if top:
                        lines.append(f"\n  Top {len(top)} most-used:")
                        for e in top:
                            lines.append(
                                f"    [{e['id'][:8]}] used={e['useCount']}x "
                                f"conf={e['confidence']:.2f} — {e['content'][:80]}"
                            )

                    # Lifecycle
                    lines.append(f"\n## Lifecycle")
                    lines.append(f"  Avg confidence (active): {lc.get('avgConfidence', 0):.3f}")
                    lines.append(f"  Contested: {lc.get('contestedCount', 0)}")
                    lines.append(f"  Auto-extracted: {lc.get('autoExtractedCount', 0)}")
                    lines.append(f"  Manual saves: {lc.get('manualCount', 0)}")

                    # Hygiene
                    hy = d.get("hygiene", {})
                    if hy:
                        lines.append(f"\n## Hygiene")
                        lines.append(f"  Consolidation entries: {hy.get('consolidationCount', 0)}")
                        lines.append(f"  Merges (24h): {hy.get('mergesLast24h', 0)}")
                        lines.append(f"  Conflicts (24h): {hy.get('conflictsLast24h', 0)}")
                        lines.append(f"  Normalizations (24h): {hy.get('normalizationsLast24h', 0)}")

                    return "\n".join(lines)
                else:
                    return f"Error: HTTP {response.status_code} — {response.text[:200]}"
        except Exception as e:
            return f"Error fetching metrics: {str(e)}"

    return {
        "mem_save": save_knowledge,
        "mem_query": query_knowledge,
        "mem_get": get_knowledge,
        "mem_list": list_knowledge,
        "mem_link": link_knowledge,
        "mem_link_sessions": link_sessions,
        "mem_reinforce": reinforce_knowledge,
        "mem_cleanup": cleanup_knowledge,
        "mem_delete": delete_knowledge,
        "mem_consolidate": consolidate_knowledge,
        "mem_metrics": knowledge_metrics,
    }


def register(mcp_instance, url, headers_fn, log_fn):
    """Backward compat: register tools with MCP."""
    log_fn("knowledge_tools.py registering knowledge store tools...")
    tools = get_tools(url, headers_fn, log_fn)
    for fn in tools.values():
        mcp_instance.tool()(fn)
