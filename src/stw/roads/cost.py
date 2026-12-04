"""Route cost (SPEC 9.2–9.4).

Step cost = hours(distance / Tobler speed × offpath) × friction × (1 + λ·risk).
Impassable cells are omitted edges in a sparse graph, never "big numbers"
(SPEC 9.5), and directed edges carry uphill/downhill Tobler asymmetry.
"""

import numpy as np
from scipy.sparse import csr_matrix

OFFPATH = 0.6
ELEV_RANGE_M = 300.0  # (default): metres spanned by normalised height 0..1
FRICTION = {
    "plains": 1.0, "forest": 1.3, "desert": 2.0, "swamp": 3.0,
    "hills": 1.2, "coast": 1.0, "badlands": 1.4,
}
# Calibrated (default): road risk exposure ≤ 0.7 on tested seeds (S3).
LAMBDA_CLASS = {"highway": 9.0, "road": 7.0, "trail": 4.0}


def tobler_kmh(slope):
    """Signed slope in travel direction → km/h (Tobler, SPEC 9.2)."""
    return 6.0 * np.exp(-3.5 * np.abs(slope + 0.05))


def step_cost(d_km, slope, friction, risk_eff, lam, on_road):
    speed = tobler_kmh(slope) * np.where(np.asarray(on_road, dtype=bool), 1.0, OFFPATH)
    hours = d_km / np.maximum(speed, 1e-6)
    return hours * friction * (1.0 + lam * risk_eff)


def friction_map(biomes):
    return np.array([[FRICTION.get(str(b), 1.0) for b in row] for row in biomes])


def build_graph(shape, height, friction, risk_eff, passable, river, ford, on_road, lam,
                cell_m=100.0, elev_range_m=ELEV_RANGE_M, risk_exponent=1.0):
    """Directed sparse graph; edge cost from source→target slope and risk."""
    idx = np.arange(shape[0] * shape[1], dtype=np.int64).reshape(shape)
    rows, cols, data = [], [], []
    for di in (-1, 0, 1):
        for dj in (-1, 0, 1):
            if di == 0 and dj == 0:
                continue
            r0, r1 = max(0, -di), min(shape[0], shape[0] - di)
            c0, c1 = max(0, -dj), min(shape[1], shape[1] - dj)
            sr, sc = np.arange(r0, r1)[:, None], np.arange(c0, c1)[None, :]
            tr, tc = sr + di, sc + dj
            s_idx, t_idx = idx[sr, sc], idx[tr, tc]
            ok = (
                passable[sr, sc] & passable[tr, tc]
                & (~river[tr, tc] | ford[tr, tc])
            )
            dist_m = cell_m * (1.0 if di == 0 or dj == 0 else np.sqrt(2))
            slope = (height[tr, tc] - height[sr, sc]) * elev_range_m / dist_m
            # Calibration: sharpen risk in the *cost* only, so preview layers
            # still show the natural risk field.
            route_risk = np.power(risk_eff[tr, tc], risk_exponent)
            costs = step_cost(
                dist_m / 1000.0, slope, friction[tr, tc], route_risk,
                lam, on_road[tr, tc],
            )
            rows.append(s_idx[ok]); cols.append(t_idx[ok]); data.append(costs[ok])
    n = shape[0] * shape[1]
    return csr_matrix(
        (np.concatenate(data), (np.concatenate(rows), np.concatenate(cols))), shape=(n, n)
    )
