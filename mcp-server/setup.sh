#!/bin/bash
# Setup script for Claude Code UI MCP Server
# This script creates a Python virtual environment and installs dependencies

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "Setting up MCP Server..."

# Check if .venv already exists
if [ -d ".venv" ]; then
    echo "Virtual environment already exists, skipping creation"
else
    # Try uv first, fallback to python3 -m venv
    if command -v uv &> /dev/null; then
        echo "Creating virtual environment with uv..."
        uv venv
        echo "Installing dependencies with uv..."
        uv pip install mcp httpx
    elif command -v python3 &> /dev/null; then
        echo "Creating virtual environment with python3..."
        python3 -m venv .venv
        echo "Installing dependencies with pip..."
        .venv/bin/pip install --upgrade pip
        .venv/bin/pip install mcp httpx
    else
        echo "Error: Neither uv nor python3 found. Please install Python 3.10+ first."
        exit 1
    fi
fi

echo "MCP Server setup complete!"
