"""Read and safely edit the economy arrays inside an FMG .map file.

FMG stores states, markets, goods and deals as JSON array lines in its plain
text .map format. We expose only summaries and bounded edits to the LLM: no
coordinates, no arbitrary writes, no file paths from model output.
"""

import json
from pathlib import Path

DEFAULT_MAP = "runs/fmg_sample.map"


def master_seed(path=DEFAULT_MAP):
    lines = Path(path).read_text(encoding="utf-8").splitlines()
    try:
        return int(json.loads(lines[1]).get("seed", 0))
    except (ValueError, IndexError, TypeError, json.JSONDecodeError):
        return 0


def load_arrays(path=DEFAULT_MAP):
    lines = Path(path).read_text(encoding="utf-8").splitlines()
    out = []
    for line in lines[2:]:
        s = line.strip()
        if not s.startswith("["):
            continue
        try:
            value = json.loads(s)
        except (ValueError, json.JSONDecodeError):
            continue
        if isinstance(value, list):
            out.append(value)
    return out


def _first_key(arrays, predicate):
    for arr in arrays:
        if arr and isinstance(arr[0], dict) and predicate(arr[0]):
            return arr
    return []


def states(arrays):
    return _first_key(arrays, lambda x: "salesTax" in x and "treasury" in x and "name" in x)


def burgs(arrays):
    for arr in arrays:
        if arr and isinstance(arr[0], dict) and "removed" in arr[0]:
            return [b for b in arr if isinstance(b, dict) and b.get("name") and "population" in b]
    return _first_key(arrays, lambda x: {"cell", "x", "y", "name", "population"} <= set(x))


def goods(arrays):
    return _first_key(arrays, lambda x: "demandCoverage" in x and "name" in x)


def markets(arrays):
    return _first_key(arrays, lambda x: "centerBurgId" in x and "goods" in x)


def deals(arrays):
    return _first_key(arrays, lambda x: {"seller", "buyer", "good", "units"} <= set(x))


def _num(value, default=0.0):
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _limit(n, default=5, high=30):
    try:
        return max(1, min(high, int(n)))
    except (TypeError, ValueError):
        return default


def _find(arr, name):
    """Match a state/burg by exact (case-insensitive) name or integer id."""
    target = str(name).strip().lower()
    for item in arr:
        if str(item.get("name", "")).lower() == target:
            return item
        if target.isdigit() and str(item.get("i")) == target:
            return item
    return None


def top_states(path=DEFAULT_MAP, metric="treasury", limit=5):
    arrays = load_arrays(path)
    key = metric if metric in ("treasury", "population", "urban", "rural", "salesTax", "pollTax") else "treasury"
    items = sorted((s for s in states(arrays) if s.get("name")), key=lambda s: _num(s.get(key)), reverse=True)
    return [
        {"name": s.get("name"), "fullName": s.get("fullName", ""), "i": s.get("i"),
         "treasury": round(_num(s.get("treasury")), 2), "population": round(_num(s.get("urban")) + _num(s.get("rural")), 1),
         "salesTax": round(_num(s.get("salesTax")), 3), "pollTax": round(_num(s.get("pollTax")), 3),
         key: round(_num(s.get(key)), 3)}
        for s in items[:_limit(limit)]
    ]


def top_burgs(path=DEFAULT_MAP, limit=5):
    arrays = load_arrays(path)
    items = sorted((b for b in burgs(arrays) if b.get("name")), key=lambda b: _num(b.get("population")), reverse=True)
    return [{"name": b.get("name"), "i": b.get("i"),
             "population": round(_num(b.get("population")), 2),
             "state": b.get("state")} for b in items[:_limit(limit)]]


def top_goods(path=DEFAULT_MAP, limit=5):
    arrays = load_arrays(path)
    totals = {}
    for d in deals(arrays):
        g = str(d.get("good"))
        totals[g] = totals.get(g, 0.0) + _num(d.get("units"))
    names = {str(g.get("i")): g.get("name") for g in goods(arrays)}
    rows = [{"good": names.get(gid, gid), "units": round(units, 1)} for gid, units in totals.items()]
    return sorted(rows, key=lambda r: r["units"], reverse=True)[:_limit(limit)]


def trade_partners(path=DEFAULT_MAP, state="", limit=5):
    """Burg-level sales, grouped by the partner state of buyer/seller burgs."""
    arrays = load_arrays(path)
    selected = _find(states(arrays), state)
    if selected is None:
        return {"error": f"unknown state: {state}", "known": [s.get("name") for s in states(arrays)][:12]}
    sid = str(selected.get("i"))
    burg_state = {str(b.get("i")): str(b.get("state")) for b in burgs(arrays)}
    partner = {}
    for d in deals(arrays):
        seller = burg_state.get(str(d.get("seller")))
        buyer = burg_state.get(str(d.get("buyer")))
        if seller == sid and buyer and buyer != sid:
            partner[state_name(arrays, buyer)] = partner.get(state_name(arrays, buyer), 0.0) + _num(d.get("units"))
        elif buyer == sid and seller and seller != sid:
            partner[state_name(arrays, seller)] = partner.get(state_name(arrays, seller), 0.0) + _num(d.get("units"))
    rows = [{"partner": name, "units": round(units, 1)} for name, units in partner.items()]
    return {"state": selected.get("name"), "partners": sorted(rows, key=lambda r: r["units"], reverse=True)[:_limit(limit)]}


def state_name(arrays, sid):
    item = _find(states(arrays), str(sid))
    return item.get("name", str(sid)) if item else str(sid)


def market_details(path=DEFAULT_MAP, limit=5):
    arrays = load_arrays(path)
    bnames = {str(b.get("i")): b.get("name") for b in burgs(arrays)}
    gnames = {str(g.get("i")): g.get("name") for g in goods(arrays)}
    rows = []
    for m in markets(arrays):
        stock = sum(_num(v.get("stock")) for v in (m.get("goods") or {}).values())
        top = sorted(((gnames.get(k, k), _num(v.get("stock"))) for k, v in (m.get("goods") or {}).items()),
                     key=lambda r: r[1], reverse=True)[:3]
        rows.append({"market": m.get("name", bnames.get(str(m.get("centerBurgId")), "?")),
                     "centerBurg": bnames.get(str(m.get("centerBurgId")), ""),
                     "stock": round(stock, 1), "topGoods": [{"good": g, "stock": round(v, 1)} for g, v in top]})
    return sorted(rows, key=lambda r: r["stock"], reverse=True)[:_limit(limit)]


def summary(path=DEFAULT_MAP):
    arrays = load_arrays(path)
    top = top_states(path, "treasury", 5)
    return {
        "states": len(states(arrays)), "burgs": len(burgs(arrays)),
        "markets": len(markets(arrays)), "goods": len(goods(arrays)), "deals": len(deals(arrays)),
        "tradeUnits": round(sum(_num(d.get("units")) for d in deals(arrays)), 1),
        "richestStates": top,
    }


def set_state_tax(path=DEFAULT_MAP, state="", sales_tax=None, poll_tax=None, output=None):
    """Write a new .map with bounded tax changes; never modifies the source file."""
    arrays = load_arrays(path)
    target = _find(states(arrays), state)
    if target is None:
        return {"error": f"unknown state: {state}"}
    for key, value in (("salesTax", sales_tax), ("pollTax", poll_tax)):
        if value is not None:
            try:
                number = float(value)
            except (TypeError, ValueError):
                return {"error": f"{key} must be a number"}
            target[key] = max(0.0, min(1.0, number))
    lines = Path(path).read_text(encoding="utf-8").splitlines(keepends=True)
    replaced = 0
    for idx, line in enumerate(lines):
        s = line.strip()
        if not s.startswith("["):
            continue
        try:
            value = json.loads(s)
        except (ValueError, json.JSONDecodeError):
            continue
        if value and isinstance(value[0], dict) and "salesTax" in value[0] and "treasury" in value[0]:
            lines[idx] = json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n"
            replaced += 1
    safe = "".join(c for c in str(output or "edited") if c.isalnum() or c in "-_")[:40] or "edited"
    out = Path("runs/fmg_world/edited") / f"{safe}.map"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("".join(lines), encoding="utf-8")
    return {"saved": str(out), "state": target.get("name"),
            "salesTax": target.get("salesTax"), "pollTax": target.get("pollTax"),
            "arraysReplaced": replaced}
