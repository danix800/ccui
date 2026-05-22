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
