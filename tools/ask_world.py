"""Ask a local tool-using model about FMG's economy; run bounded tools safely.

Usage:
    .venv/Scripts/python tools/ask_world.py "Show the 5 richest states"
    .venv/Scripts/python tools/ask_world.py --list-tools
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from stw.tools.registry import TOOLS, run_tool, tool_schemas

DEFAULT_MODEL = "lfm3-vl:latest"
OLLAMA = "http://localhost:11434/api/chat"


def main():
    ap = argparse.ArgumentParser(description="LLM tools for FMG + Watabou")
    ap.add_argument("question", nargs="?", default="Show the 5 richest states")
    ap.add_argument("--model", default=DEFAULT_MODEL)
    ap.add_argument("--list-tools", action="store_true")
    args = ap.parse_args()

    if args.list_tools:
        for tool in TOOLS:
            print(f"- {tool['name']}: {tool['description']}")
        return

    import urllib.request

    messages = [
        {"role": "system", "content": (
            "You are a world assistant for a local Fantasy Map Generator map. "
            "Use the tools to read the map; never invent numbers. Call show_chart with numbers "
            "you obtained from a tool. Max 6 tool calls. If a tool fails, report the error. "
            "Answer briefly with grounded facts; do not output coordinates or file paths. "
            "Link charts as [title](url), not as images."
        )},
        {"role": "user", "content": args.question},
    ]
    for step in range(7):
        payload = {"model": args.model, "messages": messages, "stream": False,
                   "think": False, "tools": tool_schemas()}
        req = urllib.request.Request(OLLAMA, data=json.dumps(payload).encode("utf-8"),
                                     headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=300) as resp:
            data = json.load(resp)
        msg = data["message"]
        calls = msg.get("tool_calls") or []
        if not calls or step == 6:
            print(msg.get("content") or "(no answer)")
            return
        messages.append(msg)
        for call in calls:
            fn = call.get("function", {})
            result = run_tool(fn.get("name", ""), fn.get("arguments") or {})
            print(f"[tool] {fn.get('name')} → {json.dumps(result, ensure_ascii=False)[:400]}")
            messages.append({"role": "tool", "content": json.dumps(result, ensure_ascii=False)})


if __name__ == "__main__":
    main()
