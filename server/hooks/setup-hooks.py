#!/usr/bin/env python3
"""
Setup AI Master Hooks for a Project

This script sets up the PermissionRequest hook for a project to enable
AI Master permission management.

Usage:
    python setup-hooks.py <project_path> <ai_master_workspace>

This will:
1. Create .claude/settings.local.json in the project
2. Configure the PermissionRequest hook
3. Set up the AI_MASTER_WORKSPACE environment variable
"""

import json
import sys
import os
from pathlib import Path


def setup_hooks(project_path, ai_master_workspace, hook_script_path):
    """Set up AI Master hooks for a project."""
    project_path = Path(project_path).resolve()
    ai_master_workspace = Path(ai_master_workspace).resolve()
    hook_script_path = Path(hook_script_path).resolve()

    # Ensure .claude directory exists
    claude_dir = project_path / '.claude'
    claude_dir.mkdir(exist_ok=True)

    # Create or update settings.local.json (not committed to git)
    settings_file = claude_dir / 'settings.local.json'

    # Load existing settings if any
    settings = {}
    if settings_file.exists():
        try:
            with open(settings_file, 'r') as f:
                settings = json.load(f)
        except json.JSONDecodeError:
            settings = {}

    # Configure hooks
    settings['hooks'] = {
        "PermissionRequest": [
            {
                "matcher": "*",
                "hooks": [
                    {
                        "type": "command",
                        "command": f'AI_MASTER_WORKSPACE="{ai_master_workspace}" python3 "{hook_script_path}"',
                        "timeout": 60
                    }
                ]
            }
        ]
    }

    # Write settings
    with open(settings_file, 'w') as f:
        json.dump(settings, f, indent=2)

    # Create marker file for hook script to find workspace
    marker_file = claude_dir / '.ai-master-workspace'
    with open(marker_file, 'w') as f:
        f.write(str(ai_master_workspace))

    return settings_file


def remove_hooks(project_path):
    """Remove AI Master hooks from a project."""
    project_path = Path(project_path).resolve()
    claude_dir = project_path / '.claude'

    # Remove marker file
    marker_file = claude_dir / '.ai-master-workspace'
    if marker_file.exists():
        marker_file.unlink()

    # Remove hooks from settings
    settings_file = claude_dir / 'settings.local.json'
    if settings_file.exists():
        try:
            with open(settings_file, 'r') as f:
                settings = json.load(f)

            if 'hooks' in settings:
                del settings['hooks']

            if settings:
                with open(settings_file, 'w') as f:
                    json.dump(settings, f, indent=2)
            else:
                settings_file.unlink()
        except (json.JSONDecodeError, IOError):
            pass


def main():
    if len(sys.argv) < 2:
        print("Usage: setup-hooks.py <project_path> <ai_master_workspace> [hook_script_path]")
        print("       setup-hooks.py --remove <project_path>")
        sys.exit(1)

    if sys.argv[1] == '--remove':
        if len(sys.argv) < 3:
            print("Usage: setup-hooks.py --remove <project_path>")
            sys.exit(1)
        remove_hooks(sys.argv[2])
        print(f"Hooks removed from: {sys.argv[2]}")
    else:
        if len(sys.argv) < 3:
            print("Usage: setup-hooks.py <project_path> <ai_master_workspace> [hook_script_path]")
            sys.exit(1)

        project_path = sys.argv[1]
        ai_master_workspace = sys.argv[2]

        # Default hook script path is relative to this script
        hook_script_path = sys.argv[3] if len(sys.argv) > 3 else str(Path(__file__).parent / 'ai-master-permission.py')

        settings_file = setup_hooks(project_path, ai_master_workspace, hook_script_path)
        print(f"Hooks configured in: {settings_file}")


if __name__ == "__main__":
    main()
