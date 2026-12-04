"""Plain-text / Markdown novel ingestion (Phase 4 prep).

No LLM needed yet: read the text, split it into deterministic chunks on
chapter/paragraph boundaries, and keep line numbers so every extracted fact
can point back to a passage.
"""

import re
from pathlib import Path

CHAPTER_RE = re.compile(r"^\s*(#{1,3}\s*)?(chapter|prologue|epilogue|volume|part)\b", re.I)


def read_novel(path):
    """Read a .txt/.md novel as UTF-8 text."""
    return Path(path).read_text(encoding="utf-8")


def chunk_novel(text, max_chars=6000, overlap=200):
    """Split text into deterministic chunks with line provenance.

    Prefers chapter headings as boundaries, then paragraph/line boundaries.
    Each chunk is {id, start_line, end_line, text}.
    """
    lines = text.splitlines()
    chunks = []
    buf = []
    start = 1
    for lineno, line in enumerate(lines, 1):
        at_heading = bool(CHAPTER_RE.match(line)) and len(buf) > 0
        too_long = len("\n".join(buf)) + len(line) > max_chars and len(buf) > 0
        if at_heading or too_long:
            chunks.append({
                "id": len(chunks), "start_line": start, "end_line": lineno - 1,
                "text": "\n".join(buf),
            })
            tail = "\n".join(buf)[-overlap:] if overlap else ""
            buf = [tail] if tail else []
            start = lineno
        buf.append(line)
    if buf:
        chunks.append({
            "id": len(chunks), "start_line": start, "end_line": len(lines),
            "text": "\n".join(buf),
        })
    return [c for c in chunks if c["text"].strip()]
