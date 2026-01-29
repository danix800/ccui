#!/usr/bin/env python3
"""
AI Master Permission Hook for Claude Code

This hook intercepts PermissionRequest events and allows AI Master to
approve or deny permissions for managed sessions.

Flow:
1. Claude Code triggers PermissionRequest hook
2. This script writes the request to a pending file
3. AI Master (or user via UI) reads the pending file and makes a decision
4. Decision is written to a decision file
5. This script reads the decision and returns it to Claude Code

Environment Variables:
- AI_MASTER_WORKSPACE: Path to the AI Master workspace directory
- PERMISSION_TIMEOUT: Timeout in seconds (default: 55)
"""

import json
import sys
import os
import time
import hashlib
from pathlib import Path

# Configuration
DEFAULT_TIMEOUT = 55  # Hook default is 60s, leave margin
POLL_INTERVAL = 0.5   # Check for decision every 0.5 seconds

def get_workspace_dir():
    """Get AI Master workspace directory from environment or derive from project."""
    # First try environment variable
    workspace = os.environ.get('AI_MASTER_WORKSPACE')
    if workspace:
        return Path(workspace)

    # Try to derive from CLAUDE_PROJECT_DIR
    project_dir = os.environ.get('CLAUDE_PROJECT_DIR')
    if project_dir:
        # Check if there's a .ai-master-workspace file pointing to the workspace
        marker_file = Path(project_dir) / '.claude' / '.ai-master-workspace'
        if marker_file.exists():
            return Path(marker_file.read_text().strip())

    # Fallback: use /tmp for testing
    return Path('/tmp/claude-code-ui/ai-master')


def generate_request_id(input_data):
    """Generate a unique request ID based on session and tool use."""
    session_id = input_data.get('session_id', 'unknown')
    tool_use_id = input_data.get('tool_use_id', str(time.time()))
    combined = f"{session_id}_{tool_use_id}"
    return hashlib.sha256(combined.encode()).hexdigest()[:16]


def write_pending_request(workspace_dir, request_id, input_data):
    """Write the permission request to the pending directory."""
    permissions_dir = workspace_dir / 'permissions' / 'pending'
    permissions_dir.mkdir(parents=True, exist_ok=True)

    pending_file = permissions_dir / f"{request_id}.json"

    request_data = {
        "request_id": request_id,
        "session_id": input_data.get('session_id'),
        "tool_name": input_data.get('tool_name'),
        "tool_input": input_data.get('tool_input', {}),
        "cwd": input_data.get('cwd'),
        "permission_mode": input_data.get('permission_mode'),
        "timestamp": time.time(),
        "timestamp_iso": time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    }

    with open(pending_file, 'w') as f:
        json.dump(request_data, f, indent=2)

    # Also write to a "latest" file for easy monitoring
    latest_file = workspace_dir / 'permissions' / 'latest-pending.json'
    with open(latest_file, 'w') as f:
        json.dump(request_data, f, indent=2)

    return pending_file


def wait_for_decision(workspace_dir, request_id, timeout):
    """Wait for AI Master to make a decision."""
    decisions_dir = workspace_dir / 'permissions' / 'decisions'
    decisions_dir.mkdir(parents=True, exist_ok=True)

    decision_file = decisions_dir / f"{request_id}.json"
    start_time = time.time()

    while time.time() - start_time < timeout:
        if decision_file.exists():
            try:
                with open(decision_file, 'r') as f:
                    decision = json.load(f)

                # Clean up files
                decision_file.unlink(missing_ok=True)
                pending_file = workspace_dir / 'permissions' / 'pending' / f"{request_id}.json"
                pending_file.unlink(missing_ok=True)

                return decision
            except (json.JSONDecodeError, IOError):
                pass  # File might be being written, retry

        time.sleep(POLL_INTERVAL)

    return None  # Timeout


def cleanup_pending(workspace_dir, request_id):
    """Clean up pending request file on timeout."""
    pending_file = workspace_dir / 'permissions' / 'pending' / f"{request_id}.json"
    pending_file.unlink(missing_ok=True)


def create_hook_output(behavior, message=None, updated_input=None, interrupt=False):
    """Create the JSON output for Claude Code hook."""
    decision = {"behavior": behavior}

    if behavior == "allow" and updated_input:
        decision["updatedInput"] = updated_input
    elif behavior == "deny":
        if message:
            decision["message"] = message
        decision["interrupt"] = interrupt

    return {
        "hookSpecificOutput": {
            "hookEventName": "PermissionRequest",
            "decision": decision
        }
    }


def main():
    # Read hook input from stdin
    try:
        input_data = json.load(sys.stdin)
    except json.JSONDecodeError as e:
        print(f"Error: Invalid JSON input: {e}", file=sys.stderr)
        sys.exit(1)

    # Check if this is a PermissionRequest event
    hook_event = input_data.get('hook_event_name', '')
    if hook_event != 'PermissionRequest':
        # Not our event, exit silently to let normal flow continue
        sys.exit(0)

    # Get configuration
    workspace_dir = get_workspace_dir()
    timeout = int(os.environ.get('PERMISSION_TIMEOUT', DEFAULT_TIMEOUT))

    # Generate request ID
    request_id = generate_request_id(input_data)

    # Write pending request
    try:
        write_pending_request(workspace_dir, request_id, input_data)
    except IOError as e:
        print(f"Error writing pending request: {e}", file=sys.stderr)
        sys.exit(0)  # Exit 0 to let normal permission flow continue

    # Wait for decision from AI Master
    decision = wait_for_decision(workspace_dir, request_id, timeout)

    if decision is None:
        # Timeout - clean up and let normal permission flow handle it
        cleanup_pending(workspace_dir, request_id)
        sys.exit(0)

    # Process the decision
    behavior = decision.get('behavior', 'deny')
    message = decision.get('message', decision.get('reason', ''))
    updated_input = decision.get('updated_input')
    interrupt = decision.get('interrupt', False)

    # Output the decision
    output = create_hook_output(behavior, message, updated_input, interrupt)
    print(json.dumps(output))
    sys.exit(0)


if __name__ == "__main__":
    main()
