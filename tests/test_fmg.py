"""FMG importer checks (synthetic .map fixture)."""

import json

from stw.fmg.importer import parse_map, write_viewer


def _fixture(path):
    meta = {"seed": "s1", "graph": {"width": 800, "height": 400}}
    biomes = [{"i": 1, "name": "Grassland", "color": "#8fa", "habitability": 0.9}]
    burgs = [{"removed": True}] + [
        {"cell": 1, "x": 10.0, "y": 20.0, "name": "Ashford", "state": 1, "population": 100},
        {"cell": 2, "x": 30.0, "y": 40.0, "name": "Greywater", "state": 1, "population": 200},
    ] * 4
    rivers = [{"name": "Tern", "source": 1, "mouth": 2, "cells": [[1, 1], [2, 2]]}]
    routes = [{"group": "roads", "points": [[1, 1, 1], [2, 2, 2], [3, 3, 3]]}]
    lines = [
        "1.154.0|fixture",
        json.dumps(meta),
        "<svg id='map' width='800' height='400' xmlns='http://www.w3.org/2000/svg'>",
        "</svg>",
        json.dumps(biomes),
        json.dumps(burgs),
        json.dumps(rivers),
        json.dumps(routes),
    ]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def test_parse_and_write_fmg(tmp_path):
    source = tmp_path / "world.map"
    _fixture(source)
    fmg = parse_map(source)
    assert fmg.width == 800 and fmg.height == 400
    assert len(fmg.burgs) == 8 and len(fmg.rivers) == 1 and len(fmg.routes) == 1
    assert "<svg" in fmg.svg

    out = write_viewer(tmp_path / "out", fmg)
    geo = json.loads((out / "map.geojson").read_text(encoding="utf-8"))
    assert any(f["properties"]["kind"] == "burg" for f in geo["features"])
    assert any(f["properties"]["kind"] == "route" for f in geo["features"])
    assert (out / "index.html").is_file()
