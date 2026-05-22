# Markdown Outline Tool — Design Spec

## Overview

A lightweight MCP tool (`md_outline`) that extracts structural outlines from Markdown files — headings with line ranges and links with line numbers. Designed for AI Agent consumption to quickly understand document structure before reading full content, saving context budget.

Parallel to `code_outline` for code files, but for Markdown documents.

## Motivation

- The project has 50+ Markdown files; plan/spec documents often exceed 1000 lines
- Agents currently must `Read` entire documents or guess at structure
- `code_outline` proves the pattern works — documents deserve the same treatment

## Scope

### In Scope

- Extract heading hierarchy (H1–H6) with line numbers and line ranges
- Extract inline links `[text](url)` with line numbers
- Output formatted text with `read: offset=N, limit=M` hints for targeted reading
- Handle fenced code blocks (skip `#` inside ` ``` ` fences)

### Out of Scope

- Front matter parsing (agent can `Read` first few lines cheaply)
- Code block content extraction
- Markdown rendering or validation
- UI display (this is an AI-agent-only tool)
- Indexing or caching (files are parsed on each call)

## Interface

### MCP Action

```
ccui_action(action="md_outline", params={
    "path": "docs/plans/some-plan.md",       # required
    "project_path": "/path/to/project"       # optional, defaults to caller's project
})
```

### Parameters

| Parameter      | Type  | Required | Description                                      |
| -------------- | ----- | -------- | ------------------------------------------------ |
| `path`         | `str` | Yes      | File path (absolute or relative to project root) |
| `project_path` | `str` | No       | Project root path (defaults to caller's project) |

### Output Format

```
document.md (5 headings, 4 links)

# Document Title                          L1-L80
## Section One                            L5-L30  [read: offset=5, limit=26]
### Subsection A                          L7-L15  [read: offset=7, limit=9]
### Subsection B                          L16-L29 [read: offset=16, limit=14]
## Section Two                            L31-L80 [read: offset=31, limit=50]

Links:
  [API docs](./api.md)                    L12
  [RFC 7231](https://...)                 L25
  [@server/utils](../server/utils/)       L42
  [issue #123](https://github.com/...)    L67
```

- Each heading shows its level via `#` prefix, aligned line range, and a `[read: ...]` hint
- Line range = from heading line to line before the next same-or-higher-level heading (or EOF)
- Links section lists all inline links with their display text, URL, and line number
- Summary line at top shows count of headings and links

## Implementation

### Architecture

Pure MCP Python implementation. No Node.js backend involvement.

```
mcp-server/markdown_tools.py   ← new file, ~80 lines
mcp-server/server.py           ← add import + registration block
```

### Core Algorithm

```python
async def md_outline(path: str, project_path: Optional[str] = None) -> str:
```

1. **Resolve path**: join `project_path` + `path` if relative
2. **Read file**: open and read all lines
3. **Parse headings**: scan each line for `^(#{1,6})\s+(.+)`, tracking fenced code block state (toggle on `^````)
4. **Compute line ranges**: for each heading, range extends to the line before the next heading of same or higher level, or EOF
5. **Parse links**: scan each line (outside code fences) for `\[([^\]]+)\]\(([^)]+)\)`
6. **Format output**: aligned columns with read hints

### Registration in server.py

Follow existing pattern. `get_tools()` accepts the standard `(url, headers_fn, log_fn)` signature for interface consistency, even though `md_outline` reads files directly and does not call the Node backend.

```python
try:
    import markdown_tools
    _ACTIONS.update(markdown_tools.get_tools(CLAUDE_CODE_UI_URL, get_headers, _log))
    _log(f"  +markdown_tools: {len(_ACTIONS)} total")
except Exception as _e:
    _log(f"FAILED to load markdown_tools: {_e}")
```

### Edge Cases

| Case                         | Behavior                                          |
| ---------------------------- | ------------------------------------------------- |
| Non-`.md` file               | Return error: "Not a Markdown file: {path}"       |
| File not found               | Return error: "File not found: {path}"            |
| Empty file                   | Return: "{filename} (0 headings, 0 links)"        |
| `#` inside fenced code block | Skip — track ` ``` ` open/close state             |
| No headings                  | Show only links section (or "no structure found") |
| No links                     | Omit links section entirely                       |
| Very long link URLs          | Truncate URL display at 60 chars with `...`       |

## File Changes

| File                           | Change           | Lines |
| ------------------------------ | ---------------- | ----- |
| `mcp-server/markdown_tools.py` | New file         | ~80   |
| `mcp-server/server.py`         | Add import block | ~6    |

## Testing

- Unit test with sample markdown content covering: nested headings, fenced code blocks with `#`, inline links, empty file, no-heading file
- Integration test via MCP action dispatcher
