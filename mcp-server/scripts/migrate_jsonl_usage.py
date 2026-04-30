#!/usr/bin/env python3
"""
One-time migration: scan JSONL session transcripts for MCP tool calls,
extract action names, map old long names -> new short names, and POST
individual call records to the action_call_log backend endpoint.

Usage:
    CLAUDE_CODE_UI_URL=http://localhost:3001 python migrate_jsonl_usage.py [--dry-run]

Scans: ~/.claude/projects/*/*.jsonl
"""

import json
import os
import sys
import glob
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from collections import Counter

# Old long name -> new short name mapping (for pre-facade historical data)
_OLD_TO_NEW: dict[str, str] = {
    "list_projects": "list_projs",
    "list_sessions": "sessions",
    "get_active_sessions": "active_sessions",
    "create_session": "new_session",
    "get_session_by_request": "session_by_req",
    "send_message": "send_msg",
    "abort_session": "abort",
    "get_session_messages": "session_msgs",
    "delete_session": "del_session",
    "delete_project": "del_proj",
    "add_project": "add_proj",
    "save_knowledge": "mem_save",
    "query_knowledge": "mem_query",
    "get_knowledge": "mem_get",
    "list_knowledge": "mem_list",
    "link_knowledge": "mem_link",
    "link_sessions": "mem_link_sessions",
    "reinforce_knowledge": "mem_reinforce",
    "cleanup_knowledge": "mem_cleanup",
    "delete_knowledge": "mem_delete",
    "knowledge_metrics": "mem_metrics",
    "archaeology_get_pending_sessions": "arch_pending",
    "archaeology_get_unprocessed_messages": "arch_msgs",
    "archaeology_mark_processed": "arch_mark",
    "code_intelligence_skeleton": "code_skeleton",
    "code_intelligence_outline": "code_outline",
    "code_intelligence_references": "code_refs",
    "code_intelligence_dependencies": "code_deps",
    "code_intelligence_search": "code_search",
    "create_feature_list": "fl_create",
    "update_feature": "fl_update",
    "get_feature_list": "fl_get",
    "get_feature_stats": "fl_stats",
    "submit_completion": "report_gen",
    "submit_evaluation": "report_eval",
    "get_report": "get_report",
    "query_observability": "obs_query",
    "get_harness_timeline": "fl_timeline",
    "delete_feature_list": "fl_delete",
    "delete_harness_report": "del_report",
    "delete_harness_session": "del_harness_session",
    "estimate_scope": "estimate_scope",
    "set_budget_class": "set_budget",
    "add_dependency": "add_dep",
    "get_dependencies": "get_deps",
    "validate_decomposition": "validate_decomp",
    "create_generator": "new_generator",
    "create_evaluator": "new_evaluator",
    "get_pge_summary": "pge_summary",
    "list_notebooks": "list_notes",
    "get_notebook": "get_note",
    "create_notebook": "new_note",
    "update_notebook": "update_note",
    "delete_notebook": "del_note",
    "generate_image": "gen_img",
    "generate_video": "gen_vid",
    # Facade meta-action aliases
    "list_actions": "help",
}

# Tools that existed historically but have been removed from the codebase.
# These are skipped during migration to keep stats clean.
_DELETED_ACTIONS: set[str] = {
    "open_preview",
    "close_preview",
    "get_archived_session",
    "list_archived_sessions",
    "search_archives",
    "get_message_stats",
    "get_orchestration_stats",
    "list_orchestration_tasks",
    "get_pending_permissions",
    "list_organizations",
    "list_tools",
}

# MCP tool name prefix used by Claude Code UI
MCP_PREFIX = "mcp__claude-code-ui__"

BATCH_SIZE = 500


def extract_action_from_tool_call(tool_name: str, tool_input: dict) -> str | None:
    """Extract the action name from a tool call.

    Handles both:
    1. Old style: mcp__claude-code-ui__<action_name> (pre-facade)
    2. New style: mcp__claude-code-ui__ccui_action with input.action (facade)
    """
    if not tool_name.startswith(MCP_PREFIX):
        return None

    action_part = tool_name[len(MCP_PREFIX):]

    if action_part == "ccui_action":
        # Facade style: action is in input params
        action = tool_input.get("action")
        if not action:
            return None
        # Apply same mapping and filtering to facade calls
        action = _OLD_TO_NEW.get(action, action)
        if action in _DELETED_ACTIONS:
            return None
        return action
    else:
        # Pre-facade: tool name IS the action (needs mapping)
        mapped = _OLD_TO_NEW.get(action_part, action_part)
        if mapped in _DELETED_ACTIONS:
            return None
        return mapped


@dataclass
class CallRecord:
    """A single MCP tool call with response size."""

    action: str
    response_bytes: int = 0
    is_error: bool = False
    created_at: str | None = None  # ISO timestamp from JSONL


def scan_jsonl_files() -> list[CallRecord]:
    """Scan all JSONL files and extract action calls with response bytes."""
    claude_projects = Path.home() / ".claude" / "projects"
    if not claude_projects.exists():
        print(f"WARNING: {claude_projects} does not exist")
        return []

    pattern = str(claude_projects / "*" / "*.jsonl")
    files = glob.glob(pattern)
    print(f"Found {len(files)} JSONL files to scan")

    all_records: list[CallRecord] = []
    processed = 0

    for filepath in files:
        try:
            # Two-pass per file: collect tool_use ids, then match tool_results
            tool_uses: dict[str, str] = {}  # tool_use_id -> action_name
            tool_results: dict[str, int] = {}  # tool_use_id -> response_bytes
            error_results: set[str] = set()  # tool_use_ids with errors
            tool_timestamps: dict[str, str] = {}  # tool_use_id -> ISO timestamp

            with open(filepath, "r", encoding="utf-8", errors="replace") as f:
                for line in f:
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        msg = json.loads(line)
                    except json.JSONDecodeError:
                        continue

                    # JSONL format: {"message": {"content": [...]}} or {"content": [...]}
                    inner = msg.get("message", msg)
                    content = inner.get("content", [])
                    if not isinstance(content, list):
                        continue
                    # Extract line-level timestamp for tool_use id assignment
                    line_timestamp = msg.get("timestamp") or inner.get("timestamp")
                    for block in content:
                        if not isinstance(block, dict):
                            continue

                        block_type = block.get("type")

                        if block_type == "tool_use":
                            tool_name = block.get("name", "")
                            tool_input = block.get("input", {})
                            action = extract_action_from_tool_call(tool_name, tool_input)
                            if action:
                                tool_use_id = block.get("id", "")
                                if tool_use_id:
                                    tool_uses[tool_use_id] = action
                                    if line_timestamp:
                                        tool_timestamps[tool_use_id] = line_timestamp

                        elif block_type == "tool_result":
                            tool_use_id = block.get("tool_use_id", "")
                            if tool_use_id and tool_use_id in tool_uses:
                                result_content = block.get("content", "")
                                if isinstance(result_content, str):
                                    response_bytes = len(result_content.encode("utf-8"))
                                elif isinstance(result_content, list):
                                    # content can be list of {type, text} blocks
                                    text_parts = []
                                    for part in result_content:
                                        if isinstance(part, dict):
                                            text_parts.append(part.get("text", ""))
                                    response_bytes = len("".join(text_parts).encode("utf-8"))
                                else:
                                    response_bytes = 0
                                tool_results[tool_use_id] = response_bytes
                                if block.get("is_error"):
                                    error_results.add(tool_use_id)

            # Build records from collected data
            for tool_use_id, action in tool_uses.items():
                response_bytes = tool_results.get(tool_use_id, 0)
                is_error = tool_use_id in error_results
                created_at = tool_timestamps.get(tool_use_id)
                all_records.append(CallRecord(action, response_bytes, is_error, created_at))

            processed += 1
            if processed % 50 == 0:
                print(f"  processed {processed}/{len(files)} files...")
        except Exception as e:
            print(f"  ERROR reading {filepath}: {e}")

    print(f"Processed {processed} files, found {len(all_records)} total action calls")
    return all_records


def post_to_backend(records: list[CallRecord], base_url: str, token: str = "") -> None:
    """POST individual call records to backend in batches."""
    all_records = [
        {"action": r.action, "bytes": r.response_bytes, "error": r.is_error, "created_at": r.created_at}
        for r in records
    ]

    if not all_records:
        print("Nothing to post.")
        return

    total = len(all_records)
    print(f"Posting {total} records in batches of {BATCH_SIZE}...")

    url = f"{base_url}/api/internal/action-usage/record"
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    posted = 0
    for i in range(0, total, BATCH_SIZE):
        batch = all_records[i : i + BATCH_SIZE]
        body = json.dumps({"batch": batch}).encode("utf-8")

        req = urllib.request.Request(url, data=body, method="POST", headers=headers)
        with urllib.request.urlopen(req, timeout=30) as resp:
            result = json.loads(resp.read().decode())
            posted += len(batch)
            print(f"  batch {i // BATCH_SIZE + 1}: posted {len(batch)} records ({posted}/{total}) — {result}")

    print(f"Done! Posted {posted} total records.")


def main():
    dry_run = "--dry-run" in sys.argv
    base_url = os.environ.get("CLAUDE_CODE_UI_URL", "http://localhost:3001")
    token = os.environ.get("CLAUDE_CODE_UI_TOKEN", "")

    print(f"Backend URL: {base_url}")
    print(f"Dry run: {dry_run}")
    print()

    counts = scan_jsonl_files()
    if not counts:
        print("No action calls found. Nothing to do.")
        return

    # Aggregate for display
    action_counts: Counter = Counter()
    action_bytes: dict[str, int] = {}
    action_errors: dict[str, int] = {}
    for r in counts:
        action_counts[r.action] += 1
        action_bytes[r.action] = action_bytes.get(r.action, 0) + r.response_bytes
        if r.is_error:
            action_errors[r.action] = action_errors.get(r.action, 0) + 1

    print(f"\nTop 20 actions by usage:")
    for action, count in action_counts.most_common(20):
        avg_bytes = action_bytes.get(action, 0) // max(count, 1)
        errors = action_errors.get(action, 0)
        err_str = f" err={errors}" if errors else ""
        print(f"  {action:30s} {count:6d}  avg={avg_bytes:>6d}B{err_str}")
    print(f"\n  ... ({len(action_counts)} unique actions, {len(counts)} total calls)")

    if dry_run:
        print("\n[DRY RUN] Would post to backend. Re-run without --dry-run to execute.")
    else:
        print("\nPosting to backend...")
        post_to_backend(counts, base_url, token)
        print("Done!")


if __name__ == "__main__":
    main()
