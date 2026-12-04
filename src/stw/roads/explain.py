"""Divergence analysis + RoadExplain records (SPEC 10.6).

Every road gets a JSON record naming the cost terms that made it bend.
The record is the audit artefact and later feeds the LLM narrator.
"""

import numpy as np

from stw.core.schemas import RoadDivergence, RoadExplain, RoadExposure
from stw.roads.route import path_length_m


def path_exposure(path, risk_eff, cell_m=100.0):
    if path is None or len(path) == 0:
        return 0.0
    return float(np.sum(risk_eff[path[:, 0], path[:, 1]]) * cell_m / 1000.0)


def _branches(safe, short):
    """Diverging pieces after the common prefix, before the common suffix."""
    if safe is None or short is None or len(safe) == 0 or len(short) == 0:
        return np.empty((0, 2), dtype=int), np.empty((0, 2), dtype=int)
    n = min(len(safe), len(short))
    start = 0
    while start < n and np.array_equal(safe[start], short[start]):
        start += 1
    end = 0
    while end < n - start and np.array_equal(safe[-1 - end], short[-1 - end]):
        end += 1
    safe_br = safe[start: len(safe) - end] if end else safe[start:]
    short_br = short[start: len(short) - end] if end else short[start:]
    return safe_br, short_br


def make_explanation(road_id, origin, destination, start_xy, end_xy,
                     road_class, lam, safe, short, risk_eff, layers, reuse_before,
                     cell_m=100.0, final=None, short_final=None):
    """Build a RoadExplain dict (SPEC 10.6). origin/destination are site dicts;
    start_xy/end_xy are the gate cells. `safe`/`short` are raw grid paths for
    divergence analysis; `final`/`short_final` are the rendered paths used for
    metrics (both must use the same representation to avoid a false ratio)."""
    measured = final if final is not None else safe
    short_measured = short_final if short_final is not None else short
    safe_km = path_length_m(measured, cell_m) / 1000.0
    short_km = path_length_m(short_measured, cell_m) / 1000.0
    dr = end_xy[0] - start_xy[0]
    dc = end_xy[1] - start_xy[1]
    euclid_km = float(np.hypot(dr, dc) * cell_m / 1000.0)
    exposure = RoadExposure(
        safest=path_exposure(measured, risk_eff, cell_m),
        shortest=path_exposure(short_measured, risk_eff, cell_m),
    )
    safe_br, short_br = _branches(safe, short)
    divergent = []
    if len(safe_br) and len(short_br):
        extra_km = (path_length_m(safe_br, cell_m) - path_length_m(short_br, cell_m)) / 1000.0
        terms = {}
        for name in ("hazard", "flood", "ambush", "slope"):
            # Compare per-cell averages: branches have different lengths.
            delta = float(np.mean(layers[name][safe_br[:, 0], safe_br[:, 1]])
                          - np.mean(layers[name][short_br[:, 0], short_br[:, 1]]))
            if delta > 0:
                terms[name] = round(delta, 3)
        top = dict(sorted(terms.items(), key=lambda kv: -kv[1])[:3])
        divergent.append(RoadDivergence(
            segment=safe_br[: min(20, len(safe_br))].tolist(),
            extra_km=round(max(0.0, extra_km), 3),
            decisive_terms=top,
            note="safest branch vs shortest branch; positive deltas are avoided risks",
        ))
    reuse = 0.0
    if measured is not None and len(measured):
        reuse = float(np.mean(reuse_before[measured[:, 0], measured[:, 1]]))
    rec = RoadExplain(
        road_id=road_id, origin=origin["name"], destination=destination["name"],
        road_class=road_class, lam=float(lam),
        length_km=round(safe_km, 3), euclid_km=round(euclid_km, 3),
        detour_ratio=round(max(1.0, safe_km / max(euclid_km, 1e-6)), 3),
        risk_exposure=exposure, divergences=divergent, reuse_ratio=round(reuse, 3),
    )
    return rec.model_dump()
