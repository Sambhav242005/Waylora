"""Risk and cost fields (SPEC 9.1).

Layers: slope, flood, ambush, story hazard, guard coverage, combined
risk_raw (probabilistic OR) and risk_eff (after guards).
"""

import numpy as np
from scipy.ndimage import distance_transform_edt, maximum_filter

from stw.story.anchors import anchor_to_cell


def hazard_layer(hazards, shape, master_seed):
    """Story hazards → Gaussian-falloff raster, combined by max (SPEC 5.3)."""
    out = np.zeros(shape)
    for hz in hazards:
        col, row = anchor_to_cell(hz.anchor, shape, master_seed, hz.name)
        yy, xx = np.ogrid[: shape[0], : shape[1]]
        r = max(1.0, hz.radius_frac * min(shape))
        out = np.maximum(
            out, hz.severity * np.exp(-((xx - col) ** 2 + (yy - row) ** 2) / (2 * r * r))
        )
    return out


def risk_fields(height, water, river, forest, hazard, settlements, slope,
                flood_scale_frac=0.03, guard_scale_frac=0.08, hazard_contrast=1.0,
                risk_exponent=1.0):
    """Return dict of [0,1] risk layers (SPEC 9.1).

    All three extra parameters are (default) calibration knobs:
    - flood_scale_frac: smaller = flood risk hugs rivers more tightly
    - guard_scale_frac: larger = guard coverage less globally suppressive
    - hazard_contrast: >1 sharpens story hazard (low severities fall faster)
    """
    shape = height.shape
    wet = np.asarray(water, dtype=bool) | np.asarray(river, dtype=bool)
    dist = distance_transform_edt(~wet)
    scale = max(2.0, flood_scale_frac * min(shape))
    flood = np.exp(-dist / scale) * (1.0 - np.clip(height, 0.0, 1.0))
    enclosure = (maximum_filter(height, size=9) - height)
    if enclosure.max() > 0:
        enclosure = enclosure / enclosure.max()
    ambush = 0.6 * np.asarray(forest, dtype=float) + 0.4 * enclosure
    hazard = np.clip(np.asarray(hazard, dtype=float) ** hazard_contrast, 0.0, 1.0)

    guard = np.zeros(shape)
    d_guard = max(2.0, guard_scale_frac * min(shape))
    for st in settlements:
        yy, xx = np.ogrid[: shape[0], : shape[1]]
        w = 0.5 + 0.5 * (st["pop"] / 10000.0)
        guard = np.maximum(guard, w * np.exp(-np.hypot(xx - st["col"], yy - st["row"]) / d_guard))
    guard = np.clip(guard, 0.0, 1.0)

    risk_raw = 1.0 - (1.0 - flood) * (1.0 - ambush) * (1.0 - hazard)
    risk_eff = np.clip(risk_raw, 0.0, 1.0) ** risk_exponent * (1.0 - 0.6 * guard)
    return {
        "slope": np.clip(slope, 0.0, 1.0),
        "flood": np.clip(flood, 0.0, 1.0),
        "ambush": np.clip(ambush, 0.0, 1.0),
        "hazard": np.clip(hazard, 0.0, 1.0),
        "guard": guard,
        "risk_raw": np.clip(risk_raw, 0.0, 1.0),
        "risk_eff": np.clip(risk_eff, 0.0, 1.0),
    }
