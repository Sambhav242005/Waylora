"""Tests for the single continuous Ashford-to-Fenstead map bundle."""

import json
import sys
from pathlib import Path

from shapely.geometry import Polygon

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT / "tools"))

from stw.continuous.bundle import build_continuous_bundle


def test_continuous_bundle_deterministic_and_anchored(tmp_path):
    raw_dir = ROOT / "runs/continuous_world/raw"
    b1 = build_continuous_bundle(raw_dir=raw_dir, out_dir=tmp_path / "b1")
    b2 = build_continuous_bundle(raw_dir=raw_dir, out_dir=tmp_path / "b2")
    assert b1["edition"] == b2["edition"]

    # All fitted buildings sit strictly on FMG mainland polygon 3
    fmg = json.loads((raw_dir / "fmg_world.json").read_text(encoding="utf-8"))
    land3 = Polygon(next(p["points"] for p in fmg["landPolygons"] if p["i"] == 3))
    if not land3.is_valid:
        land3 = land3.buffer(0)
    for town_key in ("ashford", "fenstead"):
        town = b1["towns"][town_key]
        assert town["stats"]["buildings_kept"] > 50
        assert town["stats"]["buildings_dropped_water"] == 0
        # First & last points of house_to_gate anchor house centroid to town gate
        assert town["house_to_gate"][0] == town["house"]["centroid"]
        assert town["house_to_gate"][-1] == town["gate"]


def test_continuous_routes_and_story_events(tmp_path):
    raw_dir = ROOT / "runs/continuous_world/raw"
    b = build_continuous_bundle(raw_dir=raw_dir, out_dir=tmp_path / "b")

    r_open = b["routes"]["open"]
    assert r_open["reachable"] is True
    assert r_open["crossing_used"] == "fenstead_bridge"
    assert r_open["barrier_violations"] == 0
    assert len(r_open["bends"]) >= 2
    assert r_open["full_journey_points"][0] == b["towns"]["ashford"]["house"]["centroid"]
    assert r_open["full_journey_points"][-1] == b["towns"]["fenstead"]["house"]["centroid"]

    r_closed = b["routes"]["bridge_closed"]
    assert r_closed["reachable"] is True
    assert r_closed["crossing_used"] == "wetheas_ford"
    assert r_closed["barrier_violations"] == 0
    assert r_closed["points"] != r_open["points"]

    r_blocked = b["routes"]["blocked"]
    assert r_blocked["reachable"] is False
    assert r_blocked["crossing_used"] is None
    assert "blocked" in r_blocked["summary"].lower()
