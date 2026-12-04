"""Executable forms of the rules that used to live only in AGENTS.md / CONTEXT.md.

Every rule here is checked by code, not by prose. If you change a calibrated
value or relax a guard, you must change this file deliberately.
"""

from __future__ import annotations

import inspect
import json
import re
from pathlib import Path

import pytest

from stw.roads.cost import LAMBDA_CLASS
from stw.roads.network import build_network
from stw.core.schemas import WorldSpec
from stw.tools.registry import run_tool

ROOT = Path(__file__).resolve().parents[1]
GEOMETRY_WORDS = {"x", "y", "xy", "pixel", "pixels", "path", "tile", "tiles", "cell", "coord", "coordinates"}


def _schema_names(schema: dict, acc: set[str] | None = None) -> set[str]:
    acc = acc if acc is not None else set()
    props = schema.get("properties", {})
    for name, spec in props.items():
        acc.add(name.lower())
        if isinstance(spec, dict) and spec.get("type") in ("object", "array"):
            if "properties" in spec:
                _schema_names(spec, acc)
            items = spec.get("items")
            if isinstance(items, dict) and "properties" in items:
                _schema_names(items, acc)
    for sub in schema.get("$defs", {}).values():
        _schema_names(sub, acc)
    return acc


def test_worldspec_schema_contains_no_geometry():
    """Rule: the LLM may emit symbols and bounded scores, never geometry."""
    names = _schema_names(WorldSpec.model_json_schema())
    assert not (names & GEOMETRY_WORDS), f"geometry leaked into WorldSpec: {names & GEOMETRY_WORDS}"


def test_worldspec_numeric_fields_are_bounded():
    """Rule: every numeric field in the LLM interface has min and max."""
    schema = WorldSpec.model_json_schema()

    def walk(node: dict) -> None:
        for spec in node.get("properties", {}).values():
            if not isinstance(spec, dict):
                continue
            if spec.get("type") in ("number", "integer"):
                assert "minimum" in spec or "maximum" in spec, f"unbounded number: {spec}"
            walk(spec)
        for sub in node.get("$defs", {}).values():
            walk(sub)

    walk(schema)


def test_llm_facing_tools_clamp_and_escape(monkeypatch, tmp_path):
    """Rule: LLM output is untrusted -- clamp numbers, sanitise paths, escape HTML."""
    monkeypatch.chdir(tmp_path)
    (tmp_path / "runs").mkdir()
    (tmp_path / "runs/fmg_sample.map").write_bytes((ROOT / "runs/fmg_sample.map").read_bytes())

    chart = run_tool("show_chart", {"title": "<script>x</script>", "rows": [
        {"label": "<img src=x onerror=alert(1)>", "value": 3},
    ]})
    assert "chart" in chart
    chart_file = next((tmp_path / "runs/cities/charts").glob("*.html"))
    html_text = chart_file.read_text(encoding="utf-8")
    assert "&lt;script&gt;" in html_text and "<script>" not in html_text

    edited = run_tool("fmg_set_tax", {"state": "Aymar", "sales_tax": 99, "output": "../../escape"})
    assert "saved" in edited
    saved = Path(edited["saved"])
    assert saved.resolve().is_relative_to((tmp_path / "runs/fmg_world/edited").resolve())
    assert ".." not in saved.name
    assert 0.0 <= edited["salesTax"] <= 1.0

    assert "error" in run_tool("watabou_city", {"name": "x", "style": "not-a-style"})
    assert "error" in run_tool("definitely_not_a_tool", {})


def test_no_dynamic_execution_in_llm_facing_code():
    """Rule: model output is never executed and never becomes a file path."""
    banned = re.compile(r"\beval\s*\(|\bexec\s*\(|os\.system\s*\(|subprocess\.(run|call|Popen)\s*\(")
    offenders = []
    for path in (ROOT / "src/stw").rglob("*.py"):
        text = path.read_text(encoding="utf-8")
        for lineno, line in enumerate(text.splitlines(), 1):
            if not line.lstrip().startswith("#") and banned.search(line):
                offenders.append(f"{path.relative_to(ROOT)}:{lineno}")
    assert not offenders, f"dynamic execution found: {offenders}"


def test_calibrated_constants_are_pinned_in_code():
    """Rule: invented numbers are calibrated in code, not asserted in prose."""
    assert LAMBDA_CLASS == {"highway": 9.0, "road": 7.0, "trail": 4.0}
    default_exp = inspect.signature(build_network).parameters["risk_exponent"].default
    assert default_exp == 10.0


def test_root_instructions_fit_in_a_small_context():
    """Rule: root instructions are a pointer, not a second spec."""
    size = (ROOT / "AGENTS.md").stat().st_size
    assert size <= 2000, f"AGENTS.md is {size} bytes; keep it under 2000"


def test_decision_lines_carry_reason_and_alternatives(tmp_path):
    """Rule: every decision records a reason and what was rejected."""
    from stw.core.audit import append_decision

    stage = tmp_path / "07_roads"
    stage.mkdir()
    with pytest.raises(ValueError, match="reason"):
        append_decision(stage, {"step": "cross_river"})
    with pytest.raises(ValueError, match="alternatives"):
        append_decision(stage, {"step": "cross_river", "reason": "ford"})
    append_decision(stage, {"step": "cross_river", "reason": "ford", "alternatives_rejected": ["bridge"]})
    # Ablation failure mode: models wrote to stage_path.parent / "decisions" and
    # tried to concatenate a dict to a string. Pin both behaviours here.
    assert not (stage.parent / "decisions").exists()
    line = (stage / "decisions.jsonl").read_text(encoding="utf-8").strip()
    assert '"reason": "ford"' in line and '"alternatives_rejected": ["bridge"]' in line
    assert json.loads(line)["reason"] == "ford"
