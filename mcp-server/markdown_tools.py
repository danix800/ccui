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
