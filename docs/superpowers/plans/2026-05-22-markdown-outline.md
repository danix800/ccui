# Markdown Outline Tool Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an `md_outline` MCP tool that extracts heading hierarchy and links from Markdown files, giving AI agents a cheap way to understand document structure before reading full content.

**Architecture:** Pure Python MCP tool in `mcp-server/markdown_tools.py`. Reads files directly (no Node backend). Registered via the standard `get_tools()` pattern in `server.py`.

**Tech Stack:** Python 3, regex, async I/O

**Spec:** `docs/superpowers/specs/2026-05-22-markdown-outline-design.md`

---

### Task 1: Create `markdown_tools.py` with test-first heading extraction

**Files:**

- Create: `mcp-server/markdown_tools.py`
- Create: `mcp-server/test_markdown_tools.py`

- [ ] **Step 1: Write the failing test for heading extraction**

```python
# mcp-server/test_markdown_tools.py
import asyncio
import os
import tempfile
import pytest

from markdown_tools import _parse_markdown


def test_heading_hierarchy():
    """Headings are extracted with correct levels and line numbers."""
    content = """# Title

Some intro text.

## Section One

Content here.

### Subsection A

More content.

### Subsection B

Even more content.

## Section Two

Final content.
"""
    headings, links = _parse_markdown(content)
    assert len(headings) == 5
    assert headings[0] == {"level": 1, "text": "Title", "line": 1}
    assert headings[1] == {"level": 2, "text": "Section One", "line": 5}
    assert headings[2] == {"level": 3, "text": "Subsection A", "line": 9}
    assert headings[3] == {"level": 3, "text": "Subsection B", "line": 13}
    assert headings[4] == {"level": 2, "text": "Section Two", "line": 17}
    assert links == []
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd mcp-server && uv run pytest test_markdown_tools.py::test_heading_hierarchy -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'markdown_tools'`

- [ ] **Step 3: Write minimal `_parse_markdown` implementation**

```python
# mcp-server/markdown_tools.py
"""Markdown outline tool — extracts heading hierarchy and links from .md files."""

import re
from typing import Optional

_HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)(?:\s+#+\s*)?$")
_LINK_RE = re.compile(r"\[([^\]]+)\]\(([^)]+)\)")
_FENCE_RE = re.compile(r"^(`{3,}|~{3,})")


def _parse_markdown(content: str) -> tuple[list[dict], list[dict]]:
    """Parse markdown content, return (headings, links).

    Each heading: {"level": int, "text": str, "line": int}
    Each link:    {"text": str, "url": str, "line": int}
    """
    headings: list[dict] = []
    links: list[dict] = []
    in_fence = False
    fence_marker = ""

    for line_num, line in enumerate(content.splitlines(), start=1):
        fence_match = _FENCE_RE.match(line)
        if fence_match:
            marker = fence_match.group(1)[0]
            if not in_fence:
                in_fence = True
                fence_marker = marker
            elif line.strip().startswith(marker * 3) and marker == fence_marker:
                in_fence = False
                fence_marker = ""
            continue

        if in_fence:
            continue

        heading_match = _HEADING_RE.match(line)
        if heading_match:
            level = len(heading_match.group(1))
            text = heading_match.group(2).strip()
            headings.append({"level": level, "text": text, "line": line_num})

        for link_match in _LINK_RE.finditer(line):
            links.append({
                "text": link_match.group(1),
                "url": link_match.group(2),
                "line": line_num,
            })

    return headings, links
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd mcp-server && uv run pytest test_markdown_tools.py::test_heading_hierarchy -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add mcp-server/markdown_tools.py mcp-server/test_markdown_tools.py
git commit -m "feat(mcp): add markdown_tools with heading extraction and test"
```

---

### Task 2: Add link extraction and fenced code block handling tests

**Files:**

- Modify: `mcp-server/test_markdown_tools.py`

- [ ] **Step 1: Write tests for links, code fences, edge cases**

Append to `mcp-server/test_markdown_tools.py`:

````python
def test_link_extraction():
    """Inline links are extracted with text, URL, and line number."""
    content = """# Docs

See [API reference](./api.md) for details.

Also check [RFC 7231](https://httpwg.org/specs/rfc7231.html) and
[issue #42](https://github.com/org/repo/issues/42).
"""
    headings, links = _parse_markdown(content)
    assert len(headings) == 1
    assert len(links) == 3
    assert links[0] == {"text": "API reference", "url": "./api.md", "line": 3}
    assert links[1] == {"text": "RFC 7231", "url": "https://httpwg.org/specs/rfc7231.html", "line": 5}
    assert links[2] == {"text": "issue #42", "url": "https://github.com/org/repo/issues/42", "line": 6}


def test_headings_inside_code_fence_ignored():
    """Headings inside fenced code blocks are NOT extracted."""
    content = """# Real Title

```markdown
# This is inside a code block
## Also inside
````

## Real Section

"""
headings, links = \_parse_markdown(content)
assert len(headings) == 2
assert headings[0]["text"] == "Real Title"
assert headings[1]["text"] == "Real Section"

def test_empty_content():
"""Empty content returns empty lists."""
headings, links = \_parse_markdown("")
assert headings == []
assert links == []

def test_no_headings_only_links():
"""File with no headings but has links."""
content = "Just some text with a [link](https://example.com).\n"
headings, links = \_parse_markdown(content)
assert headings == []
assert len(links) == 1

def test_tilde_code_fence():
"""Tilde fenced code blocks are also handled."""
content = """# Title

```python
# comment not a heading
```

## Section

"""
headings, links = \_parse_markdown(content)
assert len(headings) == 2
assert headings[0]["text"] == "Title"
assert headings[1]["text"] == "Section"

````

- [ ] **Step 2: Run all tests to verify they pass**

Run: `cd mcp-server && uv run pytest test_markdown_tools.py -v`
Expected: All 6 tests PASS (the implementation from Task 1 already handles these cases)

- [ ] **Step 3: Commit**

```bash
git add mcp-server/test_markdown_tools.py
git commit -m "test(mcp): add link extraction and code fence tests for markdown_tools"
````

---

### Task 3: Add formatting function with line ranges and read hints

**Files:**

- Modify: `mcp-server/test_markdown_tools.py`
- Modify: `mcp-server/markdown_tools.py`

- [ ] **Step 1: Write failing tests for output formatting**

Append to `mcp-server/test_markdown_tools.py`:

```python
from markdown_tools import _format_outline


def test_format_outline_full():
    """Formatted output includes headings with line ranges and read hints."""
    content = """# Title

Intro text.

## Section One

Content A.

### Sub A

Detail.

## Section Two

Content B.
"""
    headings, links = _parse_markdown(content)
    total_lines = len(content.splitlines())
    output = _format_outline("doc.md", headings, links, total_lines)

    assert "doc.md (3 headings, 0 links)" in output
    assert "# Title" in output
    assert "## Section One" in output
    assert "### Sub A" in output
    assert "## Section Two" in output
    assert "[read: offset=" in output
    assert "Links:" not in output


def test_format_outline_with_links():
    """Links section appears when links exist."""
    content = """# Doc

See [API](./api.md) here.
"""
    headings, links = _parse_markdown(content)
    total_lines = len(content.splitlines())
    output = _format_outline("readme.md", headings, links, total_lines)

    assert "readme.md (1 heading, 1 link)" in output
    assert "Links:" in output
    assert "[API](./api.md)" in output


def test_format_outline_empty():
    """Empty file produces minimal output."""
    output = _format_outline("empty.md", [], [], 0)
    assert "empty.md (0 headings, 0 links)" in output


def test_format_long_url_truncated():
    """URLs longer than 60 chars are truncated in display."""
    content = "See [docs](https://example.com/very/long/path/that/exceeds/sixty/characters/in/total/length).\n"
    headings, links = _parse_markdown(content)
    total_lines = 1
    output = _format_outline("test.md", headings, links, total_lines)

    assert "..." in output
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd mcp-server && uv run pytest test_markdown_tools.py::test_format_outline_full -v`
Expected: FAIL with `ImportError: cannot import name '_format_outline'`

- [ ] **Step 3: Implement `_compute_line_ranges` and `_format_outline`**

Add to `mcp-server/markdown_tools.py` after `_parse_markdown`:

```python
def _compute_line_ranges(
    headings: list[dict], total_lines: int
) -> list[tuple[int, int]]:
    """Compute (start, end) line range for each heading.

    Range extends from the heading line to the line before the next
    heading of the same or higher level, or EOF.
    """
    ranges: list[tuple[int, int]] = []
    for i, h in enumerate(headings):
        start = h["line"]
        end = total_lines
        for j in range(i + 1, len(headings)):
            if headings[j]["level"] <= h["level"]:
                end = headings[j]["line"] - 1
                break
        ranges.append((start, end))
    return ranges


def _format_outline(
    filename: str,
    headings: list[dict],
    links: list[dict],
    total_lines: int,
) -> str:
    """Format headings and links into a readable outline string."""
    h_label = "heading" if len(headings) == 1 else "headings"
    l_label = "link" if len(links) == 1 else "links"
    lines = [f"{filename} ({len(headings)} {h_label}, {len(links)} {l_label})", ""]

    if headings:
        ranges = _compute_line_ranges(headings, total_lines)
        for h, (start, end) in zip(headings, ranges):
            prefix = "#" * h["level"] + " " + h["text"]
            range_str = f"L{start}" if start == end else f"L{start}-L{end}"
            read_hint = f"  [read: offset={start}, limit={end - start + 1}]"
            lines.append(f"{prefix:<50} {range_str}{read_hint}")

    if links:
        lines.append("")
        lines.append("Links:")
        max_url_len = 60
        for lnk in links:
            url_display = lnk["url"]
            if len(url_display) > max_url_len:
                url_display = url_display[: max_url_len - 3] + "..."
            link_str = f"[{lnk['text']}]({url_display})"
            lines.append(f"  {link_str:<50} L{lnk['line']}")

    return "\n".join(lines)
```

- [ ] **Step 4: Run all tests**

Run: `cd mcp-server && uv run pytest test_markdown_tools.py -v`
Expected: All 10 tests PASS

- [ ] **Step 5: Commit**

```bash
git add mcp-server/markdown_tools.py mcp-server/test_markdown_tools.py
git commit -m "feat(mcp): add outline formatting with line ranges and read hints"
```

---

### Task 4: Add `md_outline` async tool function and `get_tools` export

**Files:**

- Modify: `mcp-server/test_markdown_tools.py`
- Modify: `mcp-server/markdown_tools.py`

- [ ] **Step 1: Write failing tests for `md_outline` tool function**

Append to `mcp-server/test_markdown_tools.py`:

```python
from markdown_tools import get_tools


@pytest.fixture
def sample_md_file():
    """Create a temp .md file for integration testing."""
    content = """# Project README

## Installation

Run `npm install`.

## Usage

See [API docs](./docs/api.md) for details.

### CLI

Use `npx myapp`.

### Library

Import and use.

## License

MIT.
"""
    with tempfile.NamedTemporaryFile(
        mode="w", suffix=".md", delete=False, dir=tempfile.gettempdir()
    ) as f:
        f.write(content)
        path = f.name
    yield path
    os.unlink(path)


@pytest.mark.asyncio
async def test_md_outline_full_flow(sample_md_file):
    """md_outline reads a file and returns formatted outline."""
    tools = get_tools("http://unused", lambda: {}, lambda msg: None)
    md_outline_fn = tools["md_outline"]
    result = await md_outline_fn(path=sample_md_file)

    assert "5 headings, 1 link" in result
    assert "# Project README" in result
    assert "## Installation" in result
    assert "### CLI" in result
    assert "[API docs](./docs/api.md)" in result
    assert "[read: offset=" in result


@pytest.mark.asyncio
async def test_md_outline_file_not_found():
    """md_outline returns error for missing file."""
    tools = get_tools("http://unused", lambda: {}, lambda msg: None)
    md_outline_fn = tools["md_outline"]
    result = await md_outline_fn(path="/nonexistent/file.md")
    assert "File not found" in result


@pytest.mark.asyncio
async def test_md_outline_not_markdown():
    """md_outline returns error for non-.md file."""
    with tempfile.NamedTemporaryFile(suffix=".py", delete=False) as f:
        f.write(b"print('hello')")
        path = f.name
    try:
        tools = get_tools("http://unused", lambda: {}, lambda msg: None)
        md_outline_fn = tools["md_outline"]
        result = await md_outline_fn(path=path)
        assert "Not a Markdown file" in result
    finally:
        os.unlink(path)
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd mcp-server && uv run pytest test_markdown_tools.py::test_md_outline_full_flow -v`
Expected: FAIL with `ImportError: cannot import name 'get_tools'`

- [ ] **Step 3: Implement `md_outline` and `get_tools`**

Add to the end of `mcp-server/markdown_tools.py`:

```python
import os


def get_tools(url, headers_fn, log_fn) -> dict:
    """Return {name: async_fn} for MCP registration."""

    from_project_path = os.getcwd()

    async def md_outline(path: str, project_path: Optional[str] = None) -> str:
        """Get the structural outline of a Markdown file: heading hierarchy with line ranges and links.

        Much cheaper than reading the full file. Use this to understand document structure before deciding which sections to read.

        Args:
            path: File path (absolute, or relative to project root)
            project_path: Project root path (defaults to caller's project)
        """
        proj = project_path or from_project_path

        file_path = path if os.path.isabs(path) else os.path.join(proj, path)

        if not file_path.lower().endswith((".md", ".markdown", ".mdx")):
            return f"Not a Markdown file: {path}"

        try:
            with open(file_path, "r", encoding="utf-8") as f:
                content = f.read()
        except FileNotFoundError:
            return f"File not found: {path}"
        except Exception as e:
            return f"Error reading file: {e}"

        if not content.strip():
            filename = os.path.basename(file_path)
            return f"{filename} (0 headings, 0 links)"

        headings, links = _parse_markdown(content)
        total_lines = len(content.splitlines())
        filename = os.path.basename(file_path)

        return _format_outline(filename, headings, links, total_lines)

    return {"md_outline": md_outline}
```

- [ ] **Step 4: Run all tests**

Run: `cd mcp-server && uv run pytest test_markdown_tools.py -v`
Expected: All 13 tests PASS

- [ ] **Step 5: Commit**

```bash
git add mcp-server/markdown_tools.py mcp-server/test_markdown_tools.py
git commit -m "feat(mcp): add md_outline tool function with file I/O and validation"
```

---

### Task 5: Register in `server.py`

**Files:**

- Modify: `mcp-server/server.py` (around line 148, after the `media` import block)

- [ ] **Step 1: Add `markdown_tools` import block to `server.py`**

Add after the `media` import block (around line 148):

```python
try:
    import markdown_tools  # noqa: E402
    _ACTIONS.update(markdown_tools.get_tools(CLAUDE_CODE_UI_URL, get_headers, _log))
    _log(f"  +markdown_tools: {len(_ACTIONS)} total")
except Exception as _e:
    _log(f"FAILED to load markdown_tools: {_e}")
```

- [ ] **Step 2: Add `md_outline` to the Code Intelligence top actions group in `_build_docstring()`**

Read `mcp-server/server.py` around lines 330-410 to find `_build_docstring()`. Find the Code Intelligence section and add `"md_outline"` to the list of top actions that get full signatures displayed.

- [ ] **Step 3: Commit**

```bash
git add mcp-server/server.py
git commit -m "feat(mcp): register md_outline in server.py action dispatcher"
```

---

### Task 6: Final verification

**Files:**

- All files from previous tasks

- [ ] **Step 1: Run full test suite**

Run: `cd mcp-server && uv run pytest test_markdown_tools.py -v`
Expected: All tests PASS

- [ ] **Step 2: Test with a real project Markdown file**

Run: `cd mcp-server && uv run python -c "
import asyncio
from markdown_tools import get_tools

async def main():
tools = get_tools('http://unused', lambda: {}, lambda msg: None)
result = await tools['md_outline'](path='../AGENT.md')
print(result)

asyncio.run(main())
"`
Expected: Formatted outline of AGENT.md showing heading hierarchy and links

- [ ] **Step 3: Verify module loads in server**

Run: `cd mcp-server && uv run python -c "import markdown_tools; print('OK:', list(markdown_tools.get_tools('x', lambda:{}, lambda m:None).keys()))"`
Expected: `OK: ['md_outline']`

- [ ] **Step 4: Commit spec and plan docs**

```bash
git add docs/superpowers/specs/2026-05-22-markdown-outline-design.md docs/superpowers/plans/2026-05-22-markdown-outline.md
git commit -m "docs: add markdown outline design spec and implementation plan"
```
