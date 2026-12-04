#!/usr/bin/env python3
"""One entry point for the commands that used to be pasted into AGENTS.md.

Usage:
  .venv/Scripts/python tools/waylore.py setup
  .venv/Scripts/python tools/waylore.py test
  .venv/Scripts/python tools/waylore.py check      # doc lint + rule tests
  .venv/Scripts/python tools/waylore.py audit RUN  # print a run's audit files
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PY = ROOT / ".venv/Scripts/python.exe"


def run(args: list[str]) -> int:
    python = str(PY) if PY.is_file() else sys.executable
    return subprocess.call([python, *args], cwd=ROOT)


def cmd_setup(_: argparse.Namespace) -> int:
    return subprocess.call([sys.executable, "-m", "venv", str(ROOT / ".venv")], cwd=ROOT) or run(
        ["-m", "pip", "install", "-r", "requirements.txt"]
    )


def cmd_test(_: argparse.Namespace) -> int:
    return run(["-m", "pytest", "tests", "-q"])


def cmd_check(_: argparse.Namespace) -> int:
    rc = run(["tools/lint_agent_rules.py"])
    return rc or run(["-m", "pytest", "tests/test_agent_rules.py", "-q"])


def cmd_audit(ns: argparse.Namespace) -> int:
    base = ROOT / "runs" / ns.run
    if not base.is_dir():
        print(f"no such run: {base}", file=sys.stderr)
        return 1
    for stage in sorted(p for p in base.iterdir() if p.is_dir()):
        print(f"\n[{stage.name}]")
        for name in ("params.json", "decisions.jsonl", "hashes.json"):
            path = stage / name
            if path.is_file():
                print(f"  {name}: {path.stat().st_size} bytes")
                if name == "decisions.jsonl":
                    for line in path.read_text(encoding="utf-8").splitlines():
                        obj = json.loads(line)
                        print(f"    reason: {obj.get('reason')}")
                        print(f"    rejected: {obj.get('alternatives_rejected')}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("setup").set_defaults(func=cmd_setup)
    sub.add_parser("test").set_defaults(func=cmd_test)
    sub.add_parser("check").set_defaults(func=cmd_check)
    p = sub.add_parser("audit")
    p.add_argument("run")
    p.set_defaults(func=cmd_audit)
    ns = parser.parse_args()
    return ns.func(ns)


if __name__ == "__main__":
    raise SystemExit(main())
