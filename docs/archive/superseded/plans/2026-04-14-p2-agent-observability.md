---
kind: plan
status: done
owner: dingfei
created: 2026-04-14
updated: 2026-04-14
archived_from: docs/plans/2026-04-14-p2-agent-observability.md
---

# P2 Agent Observability Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a `query_observability` MCP tool that lets agents query third-party SaaS/API observability data (logs, metrics, traces) via YAML-configured adapters.

**Architecture:** YAML adapter configs in `.ccui/observability/adapters/` → Python AdapterRegistry → QueryRouter → HTTP requests to third-party APIs → standardized response schema. Optional VictoriaLogs for centralized storage. All logic lives in the Python MCP server (`mcp-server/`).

**Tech Stack:** Python (MCP server), YAML (adapter configs), httpx (async HTTP), PyYAML (config parsing)

---

### Task 1: Define TypeScript types for observability

**Files:**

- Create: `shared/types/observability.ts`

**Step 1: Create the types file**

```typescript
// shared/types/observability.ts

export type ObservabilityQueryType = 'logs' | 'metrics' | 'traces';

export interface ObservabilityResult {
  query_type: ObservabilityQueryType;
  source: string; // adapter name
  worktree: string;
  timestamp: string;
  entries: ObservabilityEntry[];
  total: number;
}

export interface ObservabilityEntry {
  timestamp: string;
  level?: string; // for logs: error, warn, info, debug
  message: string;
  metadata: Record<string, unknown>;
}

export interface AdapterConfig {
  name: string;
  type: 'saas' | 'custom';
  authentication: {
    type: 'api_key' | 'bearer' | 'basic';
    env: string; // environment variable name
  };
  endpoints: Record<string, AdapterEndpoint>;
}

export interface AdapterEndpoint {
  url: string;
  method: 'GET' | 'POST';
  parser: 'json' | 'text' | 'csv';
  headers?: Record<string, string>;
  query_param?: string; // which query param to put the user's query in
}
```

**Step 2: Commit**

```bash
git add shared/types/observability.ts
git commit -m "feat: define observability types for adapter-based queries"
```

---

### Task 2: Create adapter registry (Python)

**Files:**

- Create: `mcp-server/observability/__init__.py`
- Create: `mcp-server/observability/adapter_registry.py`

**Step 1: Create the package init**

```python
# mcp-server/observability/__init__.py
"""Observability adapter system for querying third-party SaaS/API data."""
```

**Step 2: Create the adapter registry**

```python
# mcp-server/observability/adapter_registry.py
"""Registry for loading and managing observability adapters from YAML configs."""

import os
from pathlib import Path
from typing import Optional

import yaml


class AdapterEndpoint:
    """Configuration for a single adapter endpoint (logs, metrics, or traces)."""

    def __init__(self, config: dict):
        self.url: str = config["url"]
        self.method: str = config.get("method", "GET")
        self.parser: str = config.get("parser", "json")
        self.headers: dict = config.get("headers", {})
        self.query_param: str = config.get("query_param", "query")


class AdapterConfig:
    """Configuration for a single observability adapter."""

    def __init__(self, name: str, config: dict):
        self.name = name
        self.type: str = config.get("type", "saas")
        self.auth_type: str = config.get("authentication", {}).get("type", "api_key")
        self.auth_env: str = config.get("authentication", {}).get("env", "")
        self.endpoints: dict[str, AdapterEndpoint] = {}

        for endpoint_name, endpoint_config in config.get("endpoints", {}).items():
            self.endpoints[endpoint_name] = AdapterEndpoint(endpoint_config)

    def get_auth_value(self) -> Optional[str]:
        """Get the authentication value from environment."""
        if self.auth_env:
            return os.environ.get(self.auth_env)
        return None

    def get_auth_headers(self) -> dict:
        """Build authentication headers."""
        value = self.get_auth_value()
        if not value:
            return {}

        if self.auth_type == "bearer":
            return {"Authorization": f"Bearer {value}"}
        elif self.auth_type == "api_key":
            return {"Authorization": f"Bearer {value}"}
        elif self.auth_type == "basic":
            import base64
            encoded = base64.b64encode(value.encode()).decode()
            return {"Authorization": f"Basic {encoded}"}
        return {}


class AdapterRegistry:
    """Registry that loads adapter configs from a directory of YAML files."""

    def __init__(self, config_dir: Optional[Path] = None):
        self.adapters: dict[str, AdapterConfig] = {}
        if config_dir and config_dir.exists():
            self._load_adapters(config_dir)

    def _load_adapters(self, config_dir: Path) -> None:
        """Load all YAML adapter configs from the directory."""
        for yaml_file in config_dir.glob("*.yaml"):
            try:
                with open(yaml_file) as f:
                    config = yaml.safe_load(f)
                if config and "name" in config:
                    self.adapters[config["name"]] = AdapterConfig(config["name"], config)
            except Exception:
                pass  # Skip invalid configs silently

    def get_adapter(self, name: str) -> Optional[AdapterConfig]:
        """Get an adapter by name."""
        return self.adapters.get(name)

    def list_adapters(self) -> list[str]:
        """List all registered adapter names."""
        return list(self.adapters.keys())

    def reload(self, config_dir: Path) -> None:
        """Reload all adapters from config directory."""
        self.adapters.clear()
        self._load_adapters(config_dir)
```

**Step 3: Commit**

```bash
git add mcp-server/observability/__init__.py mcp-server/observability/adapter_registry.py
git commit -m "feat: implement observability adapter registry with YAML config loading"
```

---

### Task 3: Create query router (Python)

**Files:**

- Create: `mcp-server/observability/query_router.py`

**Step 1: Create the query router**

```python
# mcp-server/observability/query_router.py
"""Routes observability queries to the appropriate adapter and executes HTTP requests."""

import json
from typing import Optional

import httpx

from .adapter_registry import AdapterRegistry, AdapterConfig


class QueryRouter:
    """Routes queries to adapters and returns standardized results."""

    def __init__(self, registry: AdapterRegistry):
        self.registry = registry

    async def query(
        self,
        adapter_name: str,
        query_type: str,
        query: str,
        worktree: str = "",
    ) -> dict:
        """Execute a query against an adapter.

        Args:
            adapter_name: Name of the adapter (e.g., "stripe", "github")
            query_type: Type of query - "logs", "metrics", or "traces"
            query: The query string (adapter-specific format)
            worktree: Worktree identifier for context

        Returns:
            Standardized result dict with entries
        """
        adapter = self.registry.get_adapter(adapter_name)
        if not adapter:
            available = ", ".join(self.registry.list_adapters()) or "none"
            return {
                "error": f"Adapter '{adapter_name}' not found. Available: {available}",
                "entries": [],
                "total": 0,
            }

        endpoint = adapter.endpoints.get(query_type)
        if not endpoint:
            available = ", ".join(adapter.endpoints.keys()) or "none"
            return {
                "error": f"Adapter '{adapter_name}' does not support query type '{query_type}'. "
                         f"Supported: {available}",
                "entries": [],
                "total": 0,
            }

        # Check auth
        auth_value = adapter.get_auth_value()
        if adapter.auth_env and not auth_value:
            return {
                "error": f"Missing authentication: set environment variable {adapter.auth_env}",
                "entries": [],
                "total": 0,
            }

        try:
            result = await self._execute_request(adapter, endpoint, query)
            return {
                "query_type": query_type,
                "source": adapter_name,
                "worktree": worktree,
                "entries": result,
                "total": len(result),
            }
        except httpx.HTTPStatusError as e:
            return {
                "error": f"HTTP {e.response.status_code}: {e.response.text[:200]}",
                "entries": [],
                "total": 0,
            }
        except Exception as e:
            return {
                "error": f"Query failed: {str(e)}",
                "entries": [],
                "total": 0,
            }

    async def _execute_request(
        self,
        adapter: AdapterConfig,
        endpoint,
        query: str,
    ) -> list[dict]:
        """Execute the HTTP request and parse the response."""
        headers = {**adapter.get_auth_headers(), **endpoint.headers}

        async with httpx.AsyncClient(timeout=30.0) as client:
            if endpoint.method == "GET":
                params = {endpoint.query_param: query} if query else {}
                response = await client.get(endpoint.url, headers=headers, params=params)
            else:
                response = await client.post(
                    endpoint.url, headers=headers, json={"query": query}
                )

            response.raise_for_status()
            return self._parse_response(endpoint.parser, response.text)

    def _parse_response(self, parser: str, text: str) -> list[dict]:
        """Parse the response based on the configured parser."""
        if parser == "json":
            data = json.loads(text)
            # Handle common API response shapes
            if isinstance(data, list):
                return data
            if isinstance(data, dict):
                # Try common keys: data, results, events, items, entries
                for key in ("data", "results", "events", "items", "entries"):
                    if key in data and isinstance(data[key], list):
                        return data[key]
                return [data]
            return [{"raw": data}]
        elif parser == "text":
            lines = text.strip().split("\n")
            return [{"message": line} for line in lines if line.strip()]
        elif parser == "csv":
            import csv
            import io
            reader = csv.DictReader(io.StringIO(text))
            return list(reader)
        return [{"raw": text}]
```

**Step 2: Commit**

```bash
git add mcp-server/observability/query_router.py
git commit -m "feat: implement observability query router with HTTP execution"
```

---

### Task 4: Add MCP tool and wire up

**Files:**

- Modify: `mcp-server/server.py`

**Step 1: Add the query_observability MCP tool**

Add at the end of `mcp-server/server.py` (before `if __name__`), after the feature list tools:

```python
# ============================================================================
# Observability Tools (P2: Agent Observability)
# ============================================================================

# Lazy-init observability components
_obs_registry = None
_obs_router = None


def _get_obs_router():
    """Lazy-initialize the observability router."""
    global _obs_registry, _obs_router
    if _obs_router is None:
        from pathlib import Path
        from observability.adapter_registry import AdapterRegistry
        from observability.query_router import QueryRouter

        # Look for adapter configs in project's .ccui/observability/adapters/
        config_dir = Path(FROM_PROJECT_PATH) / ".ccui" / "observability" / "adapters"
        _obs_registry = AdapterRegistry(config_dir if config_dir.exists() else None)
        _obs_router = QueryRouter(_obs_registry)
    return _obs_router


@mcp.tool()
async def query_observability(
    adapter: str,
    query_type: str,
    query: str = "",
    worktree: str = "",
) -> str:
    """
    Query observability data from a configured third-party adapter.

    Supports querying logs, metrics, and traces from SaaS APIs like
    Stripe, GitHub, Slack, etc. via YAML-configured adapters.

    Adapter configs are loaded from: .ccui/observability/adapters/*.yaml

    Args:
        adapter: Name of the adapter (e.g., "stripe", "github")
        query_type: Type of query - "logs", "metrics", or "traces"
        query: Query string (adapter-specific format, optional)
        worktree: Worktree identifier for context tagging
    """
    try:
        router = _get_obs_router()
        result = await router.query(adapter, query_type, query, worktree)

        if "error" in result:
            return f"Error: {result['error']}"

        entries = result.get("entries", [])
        lines = [
            f"Observability query results ({result.get('source', adapter)}, "
            f"{result.get('query_type', query_type)}):",
            f"  Total entries: {result.get('total', len(entries))}",
            "",
        ]

        # Show up to 20 entries
        for i, entry in enumerate(entries[:20]):
            ts = entry.get("timestamp", entry.get("created", ""))
            msg = entry.get("message", entry.get("type", entry.get("action", "")))
            level = entry.get("level", "")
            prefix = f"[{level.upper()}] " if level else ""
            lines.append(f"  {i+1}. {ts} {prefix}{msg}")

            # Show key metadata fields
            meta_keys = [k for k in entry.keys() if k not in ("timestamp", "message", "level", "created", "type", "action")]
            if meta_keys[:3]:
                meta_str = ", ".join(f"{k}={entry[k]}" for k in meta_keys[:3])
                lines.append(f"     {meta_str}")

        if len(entries) > 20:
            lines.append(f"  ... and {len(entries) - 20} more entries")

        return "\n".join(lines)
    except Exception as e:
        return f"Error: {str(e)}"


@mcp.tool()
async def list_observability_adapters() -> str:
    """
    List all configured observability adapters and their supported query types.

    Adapters are configured via YAML files in .ccui/observability/adapters/.
    """
    try:
        router = _get_obs_router()
        adapters = router.registry.list_adapters()

        if not adapters:
            return (
                "No observability adapters configured.\n\n"
                "To add an adapter, create a YAML file at:\n"
                "  .ccui/observability/adapters/<name>.yaml\n\n"
                "Example (Stripe):\n"
                "  name: stripe\n"
                "  type: saas\n"
                "  authentication:\n"
                "    type: api_key\n"
                "    env: STRIPE_API_KEY\n"
                "  endpoints:\n"
                "    logs:\n"
                "      url: https://api.stripe.com/v1/events\n"
                "      method: GET\n"
                "      parser: json"
            )

        lines = ["Configured observability adapters:", ""]
        for name in adapters:
            adapter = router.registry.get_adapter(name)
            if adapter:
                endpoints = ", ".join(adapter.endpoints.keys())
                auth_status = "✅" if adapter.get_auth_value() else "❌ (missing)"
                lines.append(f"  {name}:")
                lines.append(f"    Type: {adapter.type}")
                lines.append(f"    Auth ({adapter.auth_env}): {auth_status}")
                lines.append(f"    Endpoints: {endpoints}")
                lines.append("")

        return "\n".join(lines)
    except Exception as e:
        return f"Error: {str(e)}"
```

**Step 2: Commit**

```bash
git add mcp-server/server.py
git commit -m "feat: add query_observability and list_observability_adapters MCP tools"
```

---

### Task 5: Add example adapter configs

**Files:**

- Create: `.ccui/observability/adapters/stripe.yaml`
- Create: `.ccui/observability/adapters/github.yaml`

**Step 1: Create Stripe adapter config**

```yaml
# .ccui/observability/adapters/stripe.yaml
name: stripe
type: saas
authentication:
  type: bearer
  env: STRIPE_API_KEY
endpoints:
  logs:
    url: https://api.stripe.com/v1/events
    method: GET
    parser: json
    query_param: type
  metrics:
    url: https://api.stripe.com/v1/balance
    method: GET
    parser: json
```

**Step 2: Create GitHub adapter config**

```yaml
# .ccui/observability/adapters/github.yaml
name: github
type: saas
authentication:
  type: bearer
  env: GITHUB_TOKEN
endpoints:
  logs:
    url: https://api.github.com/repos/{owner}/{repo}/actions/runs
    method: GET
    parser: json
    query_param: status
    headers:
      Accept: application/vnd.github.v3+json
  metrics:
    url: https://api.github.com/repos/{owner}/{repo}/traffic/views
    method: GET
    parser: json
    headers:
      Accept: application/vnd.github.v3+json
```

**Step 3: Commit**

```bash
git add .ccui/observability/adapters/stripe.yaml .ccui/observability/adapters/github.yaml
git commit -m "feat: add example Stripe and GitHub observability adapter configs"
```

---

### Task 6: Register tools in auto-allow list

**Files:**

- Modify: `server/claude-sdk/tool-executor.ts`

**Step 1: Add observability tools to AI_MASTER_ORCHESTRATION_TOOLS**

In `server/claude-sdk/tool-executor.ts`, find the `AI_MASTER_ORCHESTRATION_TOOLS` array and add:

```typescript
  // Observability
  'mcp__claude-code-ui__query_observability',
  'mcp__claude-code-ui__list_observability_adapters',
```

**Step 2: Commit**

```bash
git add server/claude-sdk/tool-executor.ts
git commit -m "feat: auto-allow observability tools for AI Master sessions"
```

---

### Task 7: Add PyYAML dependency

**Files:**

- Modify: `mcp-server/pyproject.toml`

**Step 1: Add PyYAML to dependencies**

In `mcp-server/pyproject.toml`, add `pyyaml` to the dependencies list:

```toml
dependencies = [
    # ... existing deps ...
    "pyyaml>=6.0",
]
```

**Step 2: Install and lock**

```bash
cd mcp-server && uv lock && uv sync
```

**Step 3: Commit**

```bash
git add mcp-server/pyproject.toml mcp-server/uv.lock
git commit -m "feat: add PyYAML dependency for observability adapter configs"
```

---

### Task 8: Update AI Master prompt template

**Files:**

- Modify: `server/templates/ai-master-agent.md`

**Step 1: Add observability section**

Add a new section to the AI Master template:

```markdown
### Observability Queries

When debugging issues or investigating runtime behavior of third-party APIs:

1. **Check available adapters**: Call `list_observability_adapters`
2. **Query data**: Call `query_observability(adapter, query_type, query)`

**Adapter configs**: `.ccui/observability/adapters/*.yaml`

**Example usage:**
```

# Check Stripe events

query_observability(adapter="stripe", query_type="logs", query="payment_intent.succeeded")

# Check GitHub Actions

query_observability(adapter="github", query_type="logs", query="failure")

```

```

**Step 2: Commit**

```bash
git add server/templates/ai-master-agent.md
git commit -m "feat: add observability query guidance to AI Master template"
```

---

### Task 9: Add documentation

**Files:**

- Create: `docs/harness-engineering/observability-guide.md`

**Step 1: Write the guide**

````markdown
# CCUI Observability Adapter Guide

## Overview

The observability system lets agents query third-party SaaS/API data
(logs, metrics, traces) via YAML-configured adapters.

## Configuring an Adapter

Create a YAML file at `.ccui/observability/adapters/<name>.yaml`:

```yaml
name: my-service
type: saas
authentication:
  type: bearer # bearer | api_key | basic
  env: MY_API_KEY # environment variable name
endpoints:
  logs:
    url: https://api.example.com/logs
    method: GET
    parser: json # json | text | csv
    query_param: query # which param receives the query string
```
````

Set the environment variable:

```bash
export MY_API_KEY=your-key-here
```

## MCP Tools

### `list_observability_adapters`

Lists all configured adapters and their status.

### `query_observability`

Queries an adapter for logs, metrics, or traces.

Parameters:

- `adapter`: Adapter name (e.g., "stripe")
- `query_type`: "logs" | "metrics" | "traces"
- `query`: Query string (adapter-specific)
- `worktree`: Optional worktree context

## Built-in Adapters

### Stripe

- **Env**: `STRIPE_API_KEY`
- **Logs**: Query Stripe events by type
- **Metrics**: Get balance info

### GitHub

- **Env**: `GITHUB_TOKEN`
- **Logs**: Query GitHub Actions runs
- **Metrics**: Get traffic data

````

**Step 2: Commit**

```bash
git add docs/harness-engineering/observability-guide.md
git commit -m "docs: add observability adapter guide"
````

---

### Task 10: Run quality check

**Step 1: Run all checks**

```bash
npm run check
```

Expected: PASS

**Step 2: Fix any issues**

If lint/type errors, fix them.

**Step 3: Final commit if needed**

```bash
git add -A
git commit -m "fix: resolve lint/type issues in observability implementation"
```

---

## Summary

| Task | What             | Files                                             | Commit                             |
| ---- | ---------------- | ------------------------------------------------- | ---------------------------------- |
| 1    | TypeScript types | `shared/types/observability.ts`                   | `feat: define observability types` |
| 2    | Adapter registry | `mcp-server/observability/adapter_registry.py`    | `feat: adapter registry`           |
| 3    | Query router     | `mcp-server/observability/query_router.py`        | `feat: query router`               |
| 4    | MCP tools        | `mcp-server/server.py`                            | `feat: MCP tools`                  |
| 5    | Example configs  | `.ccui/observability/adapters/*.yaml`             | `feat: example configs`            |
| 6    | Auto-allow       | `server/claude-sdk/tool-executor.ts`              | `feat: auto-allow`                 |
| 7    | PyYAML dep       | `mcp-server/pyproject.toml`                       | `feat: add PyYAML`                 |
| 8    | AI Master prompt | `server/templates/ai-master-agent.md`             | `feat: prompt update`              |
| 9    | Documentation    | `docs/harness-engineering/observability-guide.md` | `docs: guide`                      |
| 10   | Quality check    | —                                                 | (fix commit if needed)             |
