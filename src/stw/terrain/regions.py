"""Compile story regions into terrain masks (SPEC 5.3).

Mountains raise land, marsh flattens toward sea level, plains flatten;
forest/badlands/desert nudge height. All effects are Gaussian falloff from
an anchor resolved by code — the LLM never touches pixels.
"""

import numpy as np

from stw.story.anchors import anchor_to_cell


def region_mask(region, shape, master_seed):
    """Gaussian falloff mask for one region, scaled by its strength."""
    col, row = anchor_to_cell(region.anchor, shape, master_seed, region.name)
    yy, xx = np.ogrid[: shape[0], : shape[1]]
    r = max(1.0, region.radius_frac * min(shape))
    mask = np.exp(-(((xx - col) ** 2 + (yy - row) ** 2) / (2 * r * r)))
    return np.clip(mask * region.strength, 0.0, 1.0)


def apply_regions(height, regions, shape, master_seed, level):
    """Height after region masks; `level` is the pre-mask sea level."""
    out = np.asarray(height, dtype=float).copy()
    for region in regions:
        mask = region_mask(region, shape, master_seed)
        if region.kind == "mountains":
            out += 0.30 * mask
        elif region.kind == "marsh":
            out = out * (1.0 - 0.55 * mask) + level * 0.55 * mask
        elif region.kind == "plains":
            out = out * (1.0 - 0.45 * mask) + float(np.median(out)) * 0.45 * mask
        elif region.kind == "badlands":
            out += 0.06 * mask
        elif region.kind == "coast":
            out -= 0.08 * mask
        elif region.kind == "desert":
            out -= 0.02 * mask
    return np.clip(out, 0.0, 1.0)


def region_biome_overrides(biomes, regions, shape, master_seed):
    """Forest/marsh/mountain regions override the latitude-based biome."""
    out = np.asarray(biomes).copy()
    for region in regions:
        mask = region_mask(region, shape, master_seed)
        strong = mask > 0.45
        if region.kind == "forest":
            out[strong] = "forest"
        elif region.kind == "marsh":
            out[strong] = "swamp"
        elif region.kind == "mountains":
            out[strong] = "hills" if "hills" in np.unique(out) else out[strong]
    return out
