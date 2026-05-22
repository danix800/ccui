"""Markdown outline tool — extracts heading hierarchy and links from .md files."""

import os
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
