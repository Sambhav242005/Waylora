"""Bounded LLM-facing tools over FMG economy + Watabou URLs."""

import json

from stw.fmg.economy import summary, top_burgs, top_goods, top_states
from stw.tools.registry import TOOLS, run_tool, tool_schemas


def test_reads_real_fmg_economy():
    s = summary()
    assert s["states"] == 101 and s["burgs"] >= 596
    assert s["markets"] == 35 and s["deals"] >= 10_000
    assert top_states(metric="treasury")[0]["treasury"] >= top_states()[-1]["treasury"]
    assert top_burgs()[0]["population"] > 60 and len({b["name"] for b in top_burgs(limit=5)}) == 5
    assert top_goods()


def test_tool_schemas_and_untrusted_args():
    names = [t["name"] for t in TOOLS]
    assert {"fmg_summary", "fmg_top_states", "watabou_city", "show_chart"} <= set(names)
    assert tool_schemas()[0]["type"] == "function"
    assert "error" in run_tool("nope")
    assert "error" in run_tool("fmg_trade_partners", {"state": "Nowhere"})
    assert "error" in run_tool("show_chart", {"rows": "not a list"})
    assert "error" in run_tool("fmg_set_tax", {"state": "Nowhere"})


def test_safe_tax_edit_creates_new_file(tmp_path):
    from stw.fmg.economy import set_state_tax

    result = set_state_tax(state="Aymar", sales_tax=0.2, output="llm-test")
    assert "saved" in result
    assert result["salesTax"] >= 0 and result["salesTax"] <= 1
    lines = open(result["saved"], encoding="utf-8").read().splitlines()
    assert "<svg" in "\n".join(lines[:12])


def test_watabou_tool_is_local_and_seeded():
    r = run_tool("watabou_city", {"name": "Sariz", "style": "detailed", "size": 1000})
    assert "watabou/index.html" in r["url"]
    assert r["size"] == 60  # clamped
    assert r["seed"] > 0
