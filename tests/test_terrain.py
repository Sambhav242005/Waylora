"""Phase 1 checks: heightmap, hydrology, biomes, previews.

Covers the PLAN Phase 1 done-when: height/rivers/biomes/forest previews
for several seeds, and rivers flow downhill.
"""

import numpy as np

from stw.terrain import preview
from stw.terrain.biomes import biome_map, forest_density, moisture, temperature
from stw.terrain.heightmap import heightmap, sea_level, terrain_slope, water_mask
from stw.terrain.hydrology import (
    fill_depressions,
    flow_accumulation,
    flow_direction,
    ford_ok,
    river_threshold,
    rivers,
)


def test_heightmap_deterministic_and_bounded():
    h1 = heightmap((64, 64), seed=1)
    h2 = heightmap((64, 64), seed=1)
    h3 = heightmap((64, 64), seed=2)
    assert np.array_equal(h1, h2)
    assert not np.array_equal(h1, h3)
    assert 0.0 <= float(h1.min()) <= 1.0 >= float(h1.max())


def test_sea_level_targets_land_fraction():
    rng = np.random.default_rng(0)
    h = rng.uniform(0, 1, size=(32, 32))
    sl = sea_level(h, land_fraction=0.5)
    assert 0.0 < sl < 1.0
    assert abs(float((h > sl).mean()) - 0.5) < 0.08


def test_rivers_do_not_flow_uphill():
    h = np.ones((16, 16))
    h[5:8, 5:8] = -0.5  # a depression
    filled = fill_depressions(h)
    flow_to = flow_direction(filled)
    flat = filled.ravel()
    for i in range(filled.size):
        t = flow_to[i]
        if t != i:
            assert flat[t] <= flat[i] + 1e-9


def test_river_flow_terminates_at_no_lower_cell():
    h = np.ones((16, 16))
    h[5:8, 5:8] = -0.5
    filled = fill_depressions(h)
    flow_to = flow_direction(filled)
    i = 6 * 16 + 6
    for _ in range(filled.size + 1):
        t = flow_to[i]
        if t == i:
            break
        i = t
    else:
        raise AssertionError("flow did not terminate")
    di, dj = divmod(i, 16)
    for dd in (-1, 0, 1):
        for de in (-1, 0, 1):
            ni, nj = di + dd, dj + de
            if 0 <= ni < 16 and 0 <= nj < 16:
                assert filled[ni, nj] >= filled[di, dj] - 1e-9


def test_ford_ok_is_subset_of_rivers():
    h = np.ones((32, 32))
    h[10:20, 10:20] = -0.3
    filled = fill_depressions(h)
    acc = flow_accumulation(filled)
    slope = terrain_slope(filled)
    r_mask = rivers(acc, river_threshold(acc))
    assert np.all(ford_ok(r_mask, acc, slope)[~r_mask] == False)


def test_write_png_has_magic(tmp_path):
    p = preview.write_png(tmp_path / "h.png", np.zeros((4, 4), dtype=np.uint8))
    assert p.exists()
    assert p.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"


def test_water_mask_and_rivers_stay_on_land():
    h = heightmap((64, 64), seed=0)
    sl = sea_level(h)
    water = water_mask(h, sl)
    acc = flow_accumulation(fill_depressions(np.maximum(h, sl)))
    r_mask = rivers(acc, river_threshold(acc)) & ~water
    assert 0.3 < float((~water).mean()) < 0.8  # land fraction ≈ target
    assert not np.any(r_mask & water)
    assert 0.005 < float(r_mask.mean()) < 0.15  # a network, not all/none


def test_moisture_is_higher_near_water():
    shape = (32, 32)
    water = np.zeros(shape, dtype=bool)
    water[:, :8] = True  # ocean on the left
    moist = moisture(shape, seed=0, water_mask=water)
    assert float(moist[:, :8].mean()) > float(moist[:, -8:].mean()) + 0.1


def test_terrain_rgb_and_previews_with_water(tmp_path):
    shape = (32, 32)
    h = heightmap(shape, seed=0)
    sl = sea_level(h)
    water = water_mask(h, sl)
    acc = flow_accumulation(fill_depressions(np.maximum(h, sl)))
    r_mask = rivers(acc, river_threshold(acc)) & ~water
    b_map = biome_map(temperature(shape, height=h), moisture(shape, seed=0, water_mask=water))
    f_map = forest_density(b_map, seed=0)
    rgb = preview.terrain_rgb(h, water, r_mask, b_map, f_map)
    assert rgb.shape == shape + (3,) and rgb.dtype == np.uint8
    assert tuple(rgb[water][0]) == tuple(preview._WATER)
    d = tmp_path / "seed00"
    preview.write_layer_previews(d, h, r_mask, b_map, f_map, water=water)
    for name in ("map.png", "height.png", "rivers.png", "biomes.png", "forest.png"):
        assert (d / name).is_file(), name
