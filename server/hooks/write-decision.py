#!/usr/bin/env python3
"""
Permission Decision Writer for AI Master

This script is used by AI Master to write permission decisions.
It can be called directly or through the MCP tool.

Usage:
    python write-decision.py <request_id> <behavior> [message]

Arguments:
    request_id: The unique ID of the permission request
    behavior: 'allow' or 'deny'
    message: (optional) Reason for the decision

Example:
    python write-decision.py abc123def456 allow
    python write-decision.py abc123def456 deny "Command contains dangerous pattern"
"""

import json
import sys
import os
import time
from pathlib import Path


def get_workspace_dir():
    """Get AI Master workspace directory."""
    workspace = os.environ.get('AI_MASTER_WORKSPACE')
    if workspace:
        return Path(workspace)
    return Path('/tmp/claude-code-ui/ai-master')


def write_decision(request_id, behavior, message=None, updated_input=None):
    """Write a permission decision."""
    workspace_dir = get_workspace_dir()
    decisions_dir = workspace_dir / 'permissions' / 'decisions'
    decisions_dir.mkdir(parents=True, exist_ok=True)

    decision_file = decisions_dir / f"{request_id}.json"

    decision = {
        "request_id": request_id,
        "behavior": behavior,
        "timestamp": time.time(),
        "timestamp_iso": time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    }

    if message:
        decision["message"] = message

    if updated_input:
        decision["updated_input"] = updated_input

    with open(decision_file, 'w') as f:
        json.dump(decision, f, indent=2)

    return decision_file


def main():
    if len(sys.argv) < 3:
        print("Usage: write-decision.py <request_id> <behavior> [message]")
        print("  behavior: 'allow' or 'deny'")
        sys.exit(1)

    request_id = sys.argv[1]
    behavior = sys.argv[2].lower()

    if behavior not in ('allow', 'deny'):
        print(f"Error: behavior must be 'allow' or 'deny', got '{behavior}'")
        sys.exit(1)

    message = sys.argv[3] if len(sys.argv) > 3 else None

    decision_file = write_decision(request_id, behavior, message)
    print(f"Decision written to: {decision_file}")


if __name__ == "__main__":
    main()
