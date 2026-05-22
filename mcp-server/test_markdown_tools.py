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
