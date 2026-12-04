"""Depression filling + flow accumulation + rivers (SPEC 7.2–7.3).

Priority-flood style filling: pits are raised until there is a spillway to
the border. D8 flow direction and flow accumulation by processing cells
from high to low.
"""

import heapq

import numpy as np
from scipy.ndimage import maximum_filter

_NEIGHBORS8 = [(di, dj) for di in (-1, 0, 1) for dj in (-1, 0, 1) if (di, dj) != (0, 0)]


def fill_depressions(heights):
    """Priority-flood style depression filling (SPEC 7.2).

    Returns a filled copy of `heights` where no cell is lower than the
    lowest path to the border.
    """
    h = np.array(heights, dtype=float, copy=True)
    n, m = h.shape
    visited = np.zeros((n, m), dtype=bool)
    heap = []
    for i in range(n):
        for j in range(m):
            if i in (0, n - 1) or j in (0, m - 1):
                heap.append((h[i, j], i, j))
    heapq.heapify(heap)
    while heap:
        hc, i, j = heapq.heappop(heap)
        if visited[i, j]:
            continue
        visited[i, j] = True
        h[i, j] = max(h[i, j], hc)
        for di, dj in _NEIGHBORS8:
            ni, nj = i + di, j + dj
            if not (0 <= ni < n and 0 <= nj < m) or visited[ni, nj]:
                continue
            if h[ni, nj] < hc:
                h[ni, nj] = hc
            heapq.heappush(heap, (h[ni, nj], ni, nj))
    return h


def flow_direction(h):
    """D8 flow direction as flat neighbour indices (SPEC 7.2).

    Each cell points to its lowest neighbour; ties break deterministically
    (first offset wins). Cells with no lower neighbour point to themselves.
    """
    h = np.asarray(h, dtype=float)
    n, m = h.shape
    idx = np.arange(n * m, dtype=np.int64).reshape(n, m)
    flow_to = idx.copy()
    best = h.copy()  # only strictly-lower neighbours override (no uphill flow)
    if n < 3 or m < 3:
        return flow_to.ravel()
    padded = np.pad(h, 1, mode="edge")
    rows = np.arange(n)[:, None]
    cols = np.arange(m)[None, :]
    for di in (-1, 0, 1):
        for dj in (-1, 0, 1):
            if di == 0 and dj == 0:
                continue
            nb = padded[1 + di : n + 1 + di, 1 + dj : m + 1 + dj]
            valid = (rows + di >= 0) & (rows + di < n) & (cols + dj >= 0) & (cols + dj < m)
            nb_idx = (rows + di) * m + (cols + dj)
            better = valid & (nb < best)
            flow_to = np.where(better, nb_idx, flow_to)
            best = np.where(better, nb, best)
    return flow_to.ravel()


def flow_accumulation(h):
    """Flow accumulation by processing cells from high to low (SPEC 7.2)."""
    h = np.asarray(h, dtype=float)
    flow_to = flow_direction(h)
    acc = np.ones(h.size, dtype=np.int64)
    for i in np.argsort(-h.ravel(), kind="stable"):
        t = flow_to[i]
        if t != i:
            acc[t] += acc[i]
    return acc.reshape(h.shape)


def river_threshold(flow_acc, river_density=0.05):
    """T_river: accumulation above which cells are rivers (SPEC 7.3).

    Default (default): the (1 - `river_density`) quantile of the flow
    accumulation, floored at 2 so cells with no contributing area aren't
    rivers. `river_density` ≈ the fraction of the grid covered by rivers.
    Most cells have accumulation 1 on a noise heightmap, so a fraction of
    the max (the earlier approach) made rivers either all-or-nothing.
    """
    acc = np.asarray(flow_acc, dtype=float)
    if acc.size == 0:
        raise ValueError("flow accumulation must be non-empty")
    density = min(max(float(river_density), 0.0), 1.0)
    return max(2.0, float(np.quantile(acc, 1.0 - density)))


def rivers(flow_acc, threshold):
    """River cells: flow accumulation ≥ threshold (SPEC 7.3)."""
    return np.asarray(flow_acc) >= threshold


def ford_ok(river_mask, flow_acc, slope, ford_frac=0.15, slope_limit=0.1):
    """Ford map: river cells wadable at low accumulation and slope
    (SPEC 7.3). Defaults are (default) calibration targets."""
    local_max = maximum_filter(flow_acc, size=5)
    ok = (flow_acc <= ford_frac * local_max) & (slope <= slope_limit)
    return ok & np.asarray(river_mask)
