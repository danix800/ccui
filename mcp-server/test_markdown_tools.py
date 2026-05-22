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
```

## Real Section
"""
    headings, links = _parse_markdown(content)
    assert len(headings) == 2
    assert headings[0]["text"] == "Real Title"
    assert headings[1]["text"] == "Real Section"


def test_empty_content():
    """Empty content returns empty lists."""
    headings, links = _parse_markdown("")
    assert headings == []
    assert links == []


def test_no_headings_only_links():
    """File with no headings but has links."""
    content = "Just some text with a [link](https://example.com).\n"
    headings, links = _parse_markdown(content)
    assert headings == []
    assert len(links) == 1


def test_tilde_code_fence():
    """Tilde fenced code blocks are also handled."""
    content = """# Title

~~~python
# comment not a heading
~~~

## Section
"""
    headings, links = _parse_markdown(content)
    assert len(headings) == 2
    assert headings[0]["text"] == "Title"
    assert headings[1]["text"] == "Section"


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

    assert "doc.md (4 headings, 0 links)" in output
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

    assert "6 headings, 1 link" in result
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
