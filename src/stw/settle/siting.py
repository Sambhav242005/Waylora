"""Settlement siting (SPEC 8).

score = w1·flat + w2·water_access + w3·defensibility + w4·fertility
        + w5·role_match − w6·hazard
Weights are (default) calibration targets. Largest settlements go first,
with minimum spacing, so towns don't pile up.
"""

from collections import deque

import numpy as np
from scipy.ndimage import distance_transform_edt, label, minimum_filter


def land_distance_field(start, allowed):
    """BFS steps from `start` to every reachable passable cell (8-neighbour)."""
    h, w = allowed.shape
    dist = np.full((h, w), np.inf)
    sr, sc = int(start[0]), int(start[1])
    if not (0 <= sr < h and 0 <= sc < w) or not allowed[sr, sc]:
        return dist
    dist[sr, sc] = 0.0
    queue = deque([(sr, sc)])
    while queue:
        r, c = queue.popleft()
        step = dist[r, c] + 1.0
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                if dr == 0 and dc == 0:
                    continue
                nr, nc = r + dr, c + dc
                if (0 <= nr < h and 0 <= nc < w and allowed[nr, nc]
                        and dist[nr, nc] > step):
                    dist[nr, nc] = step
                    queue.append((nr, nc))
    return dist

POPULATION = {"village": 500, "town": 2500, "city": 10000}
_FERTILITY = {"plains": 1.0, "forest": 0.7, "swamp": 0.3, "desert": 0.2, "hills": 0.5, "coast": 0.6, "badlands": 0.2}
_SIZE_ORDER = {"city": 0, "town": 1, "village": 2}


def site_settlements(shape, settlements, height, water, river, biomes, hazard, slope):
    """Return list of sited settlements: {name, role, size, row, col, pop}."""
    h = np.asarray(height, dtype=float)
    wet = np.asarray(water, dtype=bool) | np.asarray(river, dtype=bool)
    dist = distance_transform_edt(~wet)
    scale = max(1.0, 0.03 * min(shape))
    water_access = np.exp(-dist / scale)
    flat = 1.0 - np.clip(np.asarray(slope, dtype=float) * 3.0, 0.0, 1.0)
    defensibility = np.clip((h - minimum_filter(h, size=9)) * 5.0, 0.0, 1.0)
    fert = np.array([[_FERTILITY.get(str(b), 0.5) for b in row] for row in biomes])
    valid = ~wet & (np.asarray(hazard) < 0.6)
    placed = []
    fields = []  # land-path distance from each already-placed settlement
    land = ~wet
    spacing = max(3.0, 0.06 * min(shape))
    yy, xx = np.ogrid[: shape[0], : shape[1]]

    for st in sorted(settlements, key=lambda s: _SIZE_ORDER.get(s.size, 3)):
        role = st.role
        if role == "port":
            role_match = water_access
        elif role == "fort":
            role_match = defensibility
        elif role in ("market_town", "farming_village"):
            role_match = fert
        elif role == "mining_village":
            role_match = 1.0 - flat
        elif role == "shrine":
            role_match = 0.5 * defensibility + 0.5 * h
        else:
            role_match = 0.5 * fert + 0.5 * defensibility
        score = (
            0.8 * flat + 1.0 * water_access + 0.8 * defensibility
            + 1.0 * fert + 1.2 * role_match - 2.0 * np.asarray(hazard)
        )
        unmasked = score.copy()  # last resort: allow wet ground
        score[~valid] = -np.inf
        # Keep towns on the main landmass so their gates can be connected.
        land_labels, _ = label(~wet)
        sizes = np.bincount(land_labels.ravel())
        sizes[0] = 0
        score[land_labels != int(np.argmax(sizes))] = -np.inf
        without_spacing = score.copy()
        for other in placed:
            d2 = (xx - other["col"]) ** 2 + (yy - other["row"]) ** 2
            score[d2 < spacing ** 2] = -np.inf
        # Roads should be plausible: don't put a town across a bay from an
        # existing one where the land path is >~2x the straight distance.
        for other, field in fields:
            euclid = np.hypot(xx - other["col"], yy - other["row"])
            score[field > 2.2 * euclid + 5.0] = -np.inf
        if not np.isfinite(score).any():  # relax spacing before giving up
            score = without_spacing
        if not np.isfinite(score).any():  # still impossible: allow wet ground
            score = unmasked
        idx = int(np.argmax(score))
        if not np.isfinite(score.ravel()[idx]):
            continue
        row, col = divmod(idx, shape[1])
        placed.append({
            "name": st.name, "role": role, "size": st.size,
            "row": row, "col": col, "pop": POPULATION.get(st.size, 500),
        })
        fields.append((placed[-1], land_distance_field((row, col), land)))
    return placed


def settlement_gates(site, radius, shape):
    """Four boundary gates (N/E/S/W) as (row, col) pairs (SPEC 4.3)."""
    row, col = site["row"], site["col"]
    raw = {
        "N": (row - radius, col), "E": (row, col + radius),
        "S": (row + radius, col), "W": (row, col - radius),
    }
    return {
        k: (int(np.clip(r, 0, shape[0] - 1)), int(np.clip(c, 0, shape[1] - 1)))
        for k, (r, c) in raw.items()
    }


def choose_gate(site, target_rowcol, radius, shape, allowed=None, labels=None,
                component=None, distance_field=None):
    """Passable gate facing `target` — roads meet gates, not town centres.

    Searches the settlement boundary ring (16 directions × several radii);
    falls back to any nearby passable cell, then the (passable) centre.
    """
    r0, c0 = site["row"], site["col"]
    dr, dc = target_rowcol[0] - r0, target_rowcol[1] - c0
    norm = np.hypot(dr, dc) or 1.0
    candidates = []
    for rad in (radius, max(1, radius - 1), max(1, radius - 2), max(1, radius // 2)):
        for k in range(16):
            ang = 2 * np.pi * k / 16
            gr = int(round(r0 + rad * np.sin(ang)))
            gc = int(round(c0 + rad * np.cos(ang)))
            if not (0 <= gr < shape[0] and 0 <= gc < shape[1]):
                continue
            if allowed is not None and not allowed[gr, gc]:
                continue
            if labels is not None and component is not None and labels[gr, gc] != component:
                continue  # only gates connected to the far side of the road
            facing = ((gr - r0) * dr + (gc - c0) * dc) / norm
            if distance_field is not None:
                path_steps = distance_field[gr, gc]
                if not np.isfinite(path_steps):
                    continue
                candidates.append((-path_steps, facing, gr, gc))  # shortest land route first
            else:
                candidates.append((facing, -abs(rad - radius), gr, gc))
    if candidates:
        _, _, gr, gc = max(candidates)
        return (gr, gc)
    # fallback: closest passable cell in a small neighbourhood
    best = None
    for gr in range(max(0, r0 - radius), min(shape[0], r0 + radius + 1)):
        for gc in range(max(0, c0 - radius), min(shape[1], c0 + radius + 1)):
            if allowed is not None and not allowed[gr, gc]:
                continue
            if labels is not None and component is not None and labels[gr, gc] != component:
                continue
            d = (gr - target_rowcol[0]) ** 2 + (gc - target_rowcol[1]) ** 2
            if best is None or d < best[0]:
                best = (d, gr, gc)
    if best:
        return (best[1], best[2])
    return (r0, c0)
