#!/usr/bin/env python3
"""Lint the *prose* that is allowed to remain in the repo.

Code rules are enforced by tests/test_agent_rules.py; this script only checks
that documentation has not regressed into a second source of truth.

Usage: .venv/Scripts/python tools/lint_agent_rules.py
"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MAX_ROOT_BYTES = 2000

CHECKS: list[tuple[str, bool]] = []


def check(name: str, ok: bool) -> None:
    CHECKS.append((name, ok))


def text(name: str) -> str:
    path = ROOT / name
    return path.read_text(encoding="utf-8") if path.is_file() else ""


def main() -> int:
    root = ROOT / "AGENTS.md"
    check("AGENTS.md exists", root.is_file())
    size = root.stat().st_size if root.is_file() else 0
    check(f"AGENTS.md <= {MAX_ROOT_BYTES} bytes (got {size})", size <= MAX_ROOT_BYTES)

    agents = text("AGENTS.md")
    check("root instructions do not claim 'pre-implementation'", "pre-implementation" not in agents)
    check("root instructions do not paste a command cookbook", "Start-Process" not in agents)
    check(
        "root instructions do not point at every markdown doc",
        "RESEARCH.md" not in agents.replace("docs/RESEARCH.md", ""),
    )

    context = text("CONTEXT.md")
    check("CONTEXT.md does not ask to be pasted into every chat", "paste this file" not in context.lower())

    spec = text("SPEC.md")
    check("SPEC.md does not contradict calibrated lambda values", "highway 6" not in spec and "trail 1.5" not in spec)

    check("DOC_AUDIT.md exists (inventory + scorecard)", (ROOT / "DOC_AUDIT.md").is_file())
    check("README.md exists", (ROOT / "README.md").is_file())

    failed = [name for name, ok in CHECKS if not ok]
    for name, ok in CHECKS:
        print(f"{'PASS' if ok else 'FAIL'}: {name}")
    if failed:
        print(f"\n{len(failed)} doc lint failure(s).", file=sys.stderr)
        return 1
    print("\nAll doc lint checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
