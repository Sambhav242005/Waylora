"""Tool registry: readable FMG data + bounded map edits + Watabou city links.

Tool calls come from an LLM and are untrusted: args are clamped, names are
escaped and all generated files stay under runs/. The model never sees or
writes coordinates or file paths.
"""

import html
import json
from pathlib import Path

from stw.city.styles import STYLES, city_seed, city_url
from stw.fmg import economy

DEFAULT_MAP = economy.DEFAULT_MAP


def _rows_arg(args, key="rows"):
    rows = args.get(key, [])
    if not isinstance(rows, list):
        return []
    out = []
    for row in rows[:30]:
        if not isinstance(row, dict):
            continue
        try:
            value = max(0.0, float(row.get("value", 0)))
        except (TypeError, ValueError):
            continue
        out.append({"label": str(row.get("label", ""))[:60], "value": value})
    return out


def _chart(args):
    rows = _rows_arg(args)
    if not rows:
        return {"error": "chart needs at least one row with label and value"}
    title = str(args.get("title", "Chart"))[:80]
    unit = str(args.get("unit", ""))[:20]
    name = "".join(c if c.isalnum() or c in "-_" else "_" for c in title)[:40] or "chart"
    maximum = max(r["value"] for r in rows) or 1.0
    bars = "\n".join(
        f'<div class="row"><span class="label">{html.escape(r["label"])}</span>'
        f'<div class="bar" style="width:{max(1, r["value"] / maximum * 100):.1f}%"></div>'
        f'<span class="value">{r["value"]:g}</span></div>'
        for r in rows
    )
    page = (
        "<!doctype html><meta charset='utf-8'><title>" + html.escape(title) + "</title>"
        "<style>body{font:14px system-ui,sans-serif;margin:30px;color:#222}"
        ".row{display:flex;align-items:center;gap:10px;margin:6px 0;max-width:760px}"
        ".label{width:180px;flex:none}.bar{background:#4a7fb5;height:18px;border-radius:3px}"
        ".value{min-width:60px}</style>"
        f"<h1>{html.escape(title)}</h1><p>{html.escape(unit)}</p>{bars}"
    )
    out = Path("runs/cities/charts")
    out.mkdir(parents=True, exist_ok=True)
    (out / f"{name}.html").write_text(page, encoding="utf-8")
    return {"chart": f"http://127.0.0.1:8126/charts/{name}.html", "rows": len(rows)}


def _watabou(args):
    name = str(args.get("name", "")).strip()[:40] or "Ashford"
    style = str(args.get("style", "detailed"))
    if style not in STYLES:
        return {"error": f"unknown style {style}", "styles": list(STYLES)}
    size = max(8, min(60, int(args.get("size", 25) or 25)))
    seed = city_seed(economy.master_seed(), style, name)
    url = city_url(style, name, seed, size)
    return {"name": name, "style": style, "seed": seed, "size": size, "url": url, "label": STYLES[style].label}


TOOLS = [
    {"name": "fmg_summary", "description": "Counts and a short economy summary of the open FMG world: states, burgs, markets, goods, deals, total trade and richest states.",
     "parameters": {"type": "object", "properties": {}}},
    {"name": "fmg_top_states", "description": "Rank states by treasury, population, sales tax or poll tax (FMG's real economy data).",
     "parameters": {"type": "object", "properties": {"metric": {"type": "string", "enum": ["treasury", "population", "salesTax", "pollTax"]}, "limit": {"type": "integer"}}}},
    {"name": "fmg_top_burgs", "description": "Rank towns by population with their state id.",
     "parameters": {"type": "object", "properties": {"limit": {"type": "integer"}}}},
    {"name": "fmg_top_goods", "description": "Rank traded goods by units moved in FMG's deals.",
     "parameters": {"type": "object", "properties": {"limit": {"type": "integer"}}}},
    {"name": "fmg_markets", "description": "List the largest markets by stock and their top goods.",
     "parameters": {"type": "object", "properties": {"limit": {"type": "integer"}}}},
    {"name": "fmg_trade_partners", "description": "Find a state's biggest trade partners by name or numeric id.",
     "parameters": {"type": "object", "properties": {"state": {"type": "string"}, "limit": {"type": "integer"}}}},
    {"name": "fmg_set_tax", "description": "Create a NEW .map with bounded sales/poll tax changes for a state, then attach it to the local FMG app. Never edits the source map.",
     "parameters": {"type": "object", "properties": {"state": {"type": "string"}, "sales_tax": {"type": "number"}, "poll_tax": {"type": "number"}, "output": {"type": "string"}}, "required": ["state"]}},
    {"name": "watabou_city", "description": "Open a deterministic city map in the local Watabou generator (detailed, medieval or modern style).",
     "parameters": {"type": "object", "properties": {"name": {"type": "string"}, "style": {"type": "string", "enum": list(STYLES)}, "size": {"type": "integer"}}, "required": ["name"]}},
    {"name": "show_chart", "description": "Show a bar chart of numbers you obtained from an FMG tool. Use unit 'money' for prices, treasuries and taxes.",
     "parameters": {"type": "object", "properties": {"title": {"type": "string"}, "unit": {"type": "string"}, "rows": {"type": "array", "items": {"type": "object", "properties": {"label": {"type": "string"}, "value": {"type": "number"}}}}}, "required": ["title", "rows"]}},
]


def run_tool(name, args=None):
    """Dispatch one tool call. Args are untrusted JSON from the model."""
    args = args if isinstance(args, dict) else {}
    try:
        if name == "fmg_summary":
            return economy.summary()
        if name == "fmg_top_states":
            return economy.top_states(metric=args.get("metric", "treasury"), limit=args.get("limit", 5))
        if name == "fmg_top_burgs":
            return economy.top_burgs(limit=args.get("limit", 5))
        if name == "fmg_top_goods":
            return economy.top_goods(limit=args.get("limit", 5))
        if name == "fmg_markets":
            return economy.market_details(limit=args.get("limit", 5))
        if name == "fmg_trade_partners":
            return economy.trade_partners(state=args.get("state", ""), limit=args.get("limit", 5))
        if name == "fmg_set_tax":
            return economy.set_state_tax(state=args.get("state", ""), sales_tax=args.get("sales_tax"),
                                         poll_tax=args.get("poll_tax"), output=args.get("output"))
        if name == "watabou_city":
            return _watabou(args)
        if name == "show_chart":
            return _chart(args)
        return {"error": f"unknown tool: {name}", "tools": [t["name"] for t in TOOLS]}
    except Exception as exc:  # model-facing errors must not crash the caller
        return {"error": f"{type(exc).__name__}: {exc}"}


def tool_schemas():
    return [{"type": "function", "function": {"name": t["name"], "description": t["description"],
                                              "parameters": t["parameters"]}} for t in TOOLS]
