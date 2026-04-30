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
        return tool_input.get("action")
    else:
        # Pre-facade: tool name IS the action (needs mapping)
        return _OLD_TO_NEW.get(action_part, action_part)


def scan_jsonl_files() -> Counter:
    """Scan all JSONL files and count action usage."""
    claude_projects = Path.home() / ".claude" / "projects"
    if not claude_projects.exists():
        print(f"WARNING: {claude_projects} does not exist")
        return Counter()

    pattern = str(claude_projects / "*" / "*.jsonl")
    files = glob.glob(pattern)
    print(f"Found {len(files)} JSONL files to scan")

    counts: Counter = Counter()
    processed = 0

    for filepath in files:
        try:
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
                    for block in content:
                        if not isinstance(block, dict):
                            continue
                        if block.get("type") != "tool_use":
                            continue
                        tool_name = block.get("name", "")
                        tool_input = block.get("input", {})
                        action = extract_action_from_tool_call(tool_name, tool_input)
                        if action:
                            counts[action] += 1

            processed += 1
            if processed % 50 == 0:
                print(f"  processed {processed}/{len(files)} files...")
        except Exception as e:
            print(f"  ERROR reading {filepath}: {e}")

    print(f"Processed {processed} files, found {sum(counts.values())} total action calls")
    return counts


def post_to_backend(counts: Counter, base_url: str, token: str = "") -> None:
    """POST individual call records to backend in batches."""
    # Expand counts into individual records (no bytes info for historical data)
    all_records = [
        {"action": action, "bytes": 0, "error": False}
        for action, count in counts.most_common()
        for _ in range(count)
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

    print(f"\nTop 20 actions by usage:")
    for action, count in counts.most_common(20):
        print(f"  {action:30s} {count:6d}")
    print(f"\n  ... ({len(counts)} unique actions, {sum(counts.values())} total calls)")

    if dry_run:
        print("\n[DRY RUN] Would post to backend. Re-run without --dry-run to execute.")
    else:
        print("\nPosting to backend...")
        post_to_backend(counts, base_url, token)
        print("Done!")


if __name__ == "__main__":
    main()
