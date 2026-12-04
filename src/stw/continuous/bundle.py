"""Build and audit the single continuous Ashford-to-Fenstead world bundle."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

from shapely.geometry import Polygon

from stw.continuous.corridor import build_corridor_fields, route_corridor_state
from stw.continuous.towns import fit_town
from stw.core import audit

ROOT = Path(__file__).resolve().parents[3]
RAW_DIR = ROOT / "runs/continuous_world/raw"
BUNDLE_DIR = ROOT / "runs/continuous_world/bundle"


def build_continuous_bundle(
    raw_dir: str | Path = RAW_DIR,
    out_dir: str | Path = BUNDLE_DIR,
) -> dict[str, Any]:
    """Assemble the unified continuous map bundle and write deterministic audit files."""
    raw = Path(raw_dir)
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)

    fmg_path = raw / "fmg_world.json"
    ash_path = raw / "ashford_watabou.json"
    fen_path = raw / "fenstead_watabou.json"
    fmg = json.loads(fmg_path.read_text(encoding="utf-8"))

    # Mainland polygon (feature 3 contains Ashford, Fenstead, Greywater)
    land3_pts = next(p["points"] for p in fmg["landPolygons"] if p["i"] == 3)
    land3 = Polygon(land3_pts)
    if not land3.is_valid:
        land3 = land3.buffer(0)

    # 1. Fit Ashford and Fenstead onto FMG land
    # Ashford FMG burg is at (7800.34, 2445.99), ~1.77 units west of bay shoreline.
    # Anchoring Watabou center at (7797.5, 2445.99) keeps waterfront along FMG's bay and walls on land.
    ashford = fit_town(
        ash_path,
        name="Ashford",
        anchor_xy=(7797.5, 2445.99),
        scale=0.0038,
        theta_rad=0.0,
        land_poly=land3,
        gate_road_index=1,  # West-Northwest road crossing the city wall toward Fenstead
        house_target_local=(-220.0, -55.0),
        house_label="Lira's House (Ashford)",
    )

    # Fenstead FMG burg is at (7705.80, 2452.98); rotate 180 deg so main road[0] faces East toward Ashford
    fenstead = fit_town(
        fen_path,
        name="Fenstead",
        anchor_xy=(7705.80, 2452.98),
        scale=0.0044,
        theta_rad=math.pi,
        land_poly=land3,
        gate_road_index=0,
        house_target_local=(-180.0, -35.0),
        house_label="Elder's Cottage (Fenstead)",
    )

    # 2. Build corridor terrain & route all 3 bounded story states
    fields = build_corridor_fields(fmg, land3)
    routes = {
        state: route_corridor_state(fields, ashford["gate"], fenstead["gate"], state)
        for state in ("open", "bridge_closed", "blocked")
    }

    # Compose complete continuous house-to-house paths for each state
    for state, rdata in routes.items():
        if rdata["reachable"]:
            full_pts = (
                ashford["house_to_gate"]
                + rdata["points"][1:-1]
                + list(reversed(fenstead["house_to_gate"]))
            )
        else:
            full_pts = ashford["house_to_gate"] + rdata["points"][1:]
        rdata["full_journey_points"] = full_pts

    # 3. Compact world context for seamless zoom out across the entire FMG continent
    # Keep nearby burgs, world routes, world states, and simplified coastline polygons
    world_context = {
        "width": fmg["width"],
        "height": fmg["height"],
        "landPolygons": [
            {"i": p["i"], "points": p["points"]}
            for p in fmg["landPolygons"]
            if len(p["points"]) >= 6
        ],
        "rivers": fields["river_polylines"],
        "worldRoutes": [
            {"i": r["i"], "group": r["group"], "points": [[p[0], p[1]] for p in r["points"]]}
            for r in fmg["worldRoutes"]
            if r["i"] != 381
        ],
        "burgs": [
            {
                "i": b["i"],
                "name": (
                    "Ashford" if b["i"] == 1
                    else "Greywater" if b["i"] == 148
                    else "Fenstead" if b["i"] == 254
                    else b["name"]
                ),
                "x": b["x"],
                "y": b["y"],
                "capital": bool(b.get("capital")),
                "population": b.get("population", 0),
                "story": b["i"] in (1, 148, 254),
            }
            for b in fmg["worldBurgs"]
        ],
        "states": fmg["worldStates"],
    }

    # Named camera presets (center_x, center_y, span_x in FMG units)
    bridge_xy = next(c["xy"] for c in fields["crossings"] if c["id"] == "fenstead_bridge")
    ford_xy = next(c["xy"] for c in fields["crossings"] if c["id"] == "wetheas_ford")
    presets = {
        "whole_road": {
            "label": "Whole road",
            "x": round((ashford["center"][0] + fenstead["center"][0]) / 2, 3),
            "y": round((ashford["center"][1] + fenstead["center"][1]) / 2 - 4.0, 3),
            "span": 122.0,
        },
        "bridge_crossing": {
            "label": "Bridge crossing",
            "x": bridge_xy[0],
            "y": bridge_xy[1],
            "span": 26.0,
        },
        "ashford_house": {
            "label": "Ashford house",
            "x": ashford["house"]["centroid"][0],
            "y": ashford["house"]["centroid"][1],
            "span": 1.6,
        },
        "fenstead_houses": {
            "label": "Fenstead houses",
            "x": fenstead["house"]["centroid"][0],
            "y": fenstead["house"]["centroid"][1],
            "span": 2.4,
        },
        "world": {
            "label": "World",
            "x": 7755.0,
            "y": 2455.0,
            "span": 950.0,
        },
    }

    bundle = {
        "version": 1,
        "world": world_context,
        "corridor": {
            "terrain": fields["terrain_sample"],
            "crossings": [
                {k: v for k, v in c.items() if k != "patch"}
                for c in fields["crossings"]
            ],
            "ford_xy": ford_xy,
            "bridge_xy": bridge_xy,
        },
        "towns": {
            "ashford": ashford,
            "fenstead": fenstead,
        },
        "routes": routes,
        "presets": presets,
    }

    # Audit trail
    decisions_file = out / "decisions.jsonl"
    if decisions_file.exists():
        decisions_file.unlink()
    audit.write_params(out, {
        "stage": "continuous_bundle",
        "inputs": {
            p.name: audit.file_sha256(p) for p in (fmg_path, ash_path, fen_path)
        },
        "ashford_fit": {"anchor": ashford["center"], "scale": ashford["scale"], "theta_rad": ashford["theta_rad"]},
        "fenstead_fit": {"anchor": fenstead["center"], "scale": fenstead["scale"], "theta_rad": fenstead["theta_rad"]},
    })
    audit.append_decision(out, {
        "stage": "town_fitting",
        "town": "Ashford",
        "stats": ashford["stats"],
        "reason": "Anchored west of FMG bay shoreline and filtered buildings strictly inside FMG land polygon 3",
        "alternatives_rejected": ["place at exact burg point without shoreline offset (drowns port buildings)"],
    })
    audit.append_decision(out, {
        "stage": "town_fitting",
        "town": "Fenstead",
        "stats": fenstead["stats"],
        "reason": "Rotated 180 deg so village main street road[0] faces East toward the Old Stone Bridge",
        "alternatives_rejected": ["unrotated orientation facing away from Ashford"],
    })
    for state, rdata in routes.items():
        audit.append_decision(out, rdata["decision"])

    out_file = out / "world_bundle.json"
    out_file.write_text(json.dumps(bundle, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    hashes = audit.write_hashes(out, [out_file])
    bundle["edition"] = hashes[out_file.name]
    return bundle


if __name__ == "__main__":
    b = build_continuous_bundle()
    print("Built continuous bundle:", b["edition"])
    for k, t in b["towns"].items():
        print(" ", k, t["stats"], "gate=", t["gate"], "house=", t["house"]["centroid"])
    for k, r in b["routes"].items():
        print(" ", k, "reachable=", r["reachable"], "crossing=", r["crossing_used"], "pts=", len(r["full_journey_points"]))
