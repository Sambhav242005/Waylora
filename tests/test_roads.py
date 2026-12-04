"""Phase 2–3 checks: Tobler cost, safest vs shortest, network metrics."""

import numpy as np

from stw.roads.cost import build_graph, step_cost, tobler_kmh
from stw.roads.fields import risk_fields
from stw.roads.network import build_network
from stw.roads.route import least_cost_path
from stw.story.example import example_worldspec
from stw.terrain.heightmap import heightmap, sea_level, water_mask, terrain_slope
from stw.terrain.hydrology import fill_depressions, flow_accumulation, ford_ok, river_threshold, rivers
from stw.terrain.biomes import biome_map, temperature, moisture


def test_tobler_and_cost_monotonic():
    assert 5.0 < tobler_kmh(0.0) < 5.1
    base = step_cost(0.1, 0.0, 1.0, 0.0, 4.0, False)
    risky = step_cost(0.1, 0.0, 1.0, 0.9, 4.0, False)
    assert risky > base


def test_safest_route_differs_from_shortest_when_risk_is_in_the_way():
    shape = (40, 40)
    height = np.zeros(shape)
    water = np.zeros(shape, dtype=bool)
    river = np.zeros(shape, dtype=bool)
    ford = np.zeros(shape, dtype=bool)
    risk = np.zeros(shape)
    risk[14:26, 5:35] = 1.0  # band blocking the direct route, gap on the left
    on_road = np.zeros(shape, dtype=bool)
    friction = np.ones(shape)

    def route(lam):
        graph = build_graph(shape, height, friction, risk, ~water, river, ford, on_road, lam)
        path, _ = least_cost_path(graph, 20 * 40 + 2, 20 * 40 + 38, shape)
        return path

    short = route(0.0)
    safe = route(6.0)
    assert short is not None and safe is not None
    assert float(np.mean(risk[short[:, 0], short[:, 1]])) > 0.5
    assert float(np.mean(risk[safe[:, 0], safe[:, 1]])) < 0.5


def test_network_on_small_world():
    shape = (64, 64)
    seed = 0
    spec = example_worldspec()
    h = heightmap(shape, seed=seed)
    sl = sea_level(h)
    water = water_mask(h, sl)
    acc = flow_accumulation(fill_depressions(np.maximum(h, sl)))
    river = rivers(acc, river_threshold(acc)) & ~water
    ford = ford_ok(river, acc, terrain_slope(h))
    biomes = biome_map(temperature(shape, height=h), moisture(shape, seed=seed, water_mask=water))
    hazard = np.zeros(shape)
    forest = np.clip(biomes == "forest", 0, 1).astype(float)
    out = build_network(shape, h, water, river, ford, biomes, hazard, forest,
                        terrain_slope(h), spec.settlements, seed, spec.safety_preference)
    assert len(out["sites"]) >= 3
    assert len(out["roads"]) >= 2
    assert "risk_exposure_ratio" in out["metrics"]
    assert out["metrics"]["barrier_violations"] == 0
    for rec in out["explanations"]:
        assert rec["road_id"].startswith("R")
        assert rec["detour_ratio"] >= 1.0
        assert "risk_exposure" in rec
