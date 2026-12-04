"""Least-cost path + post-processing (SPEC 10.4–10.5)."""

import numpy as np
from scipy.sparse.csgraph import dijkstra


def least_cost_path(graph, start, end, shape):
    """Return (path as (row, col) ints, cost) or (None, inf)."""
    dist, preds = dijkstra(graph, directed=True, indices=start, return_predecessors=True)
    if preds[end] == -9999:
        return None, float("inf")
    path, cur = [], end
    seen = set()
    while cur != start and cur != -9999 and cur not in seen:
        seen.add(cur)
        path.append(cur)
        cur = int(preds[cur])
    if cur != start:
        return None, float("inf")
    path.append(start)
    path.reverse()
    return np.array([divmod(i, shape[1]) for i in path], dtype=int), float(dist[end])


def simplify_rdp(points, tolerance=1.5):
    """Douglas–Peucker simplification on (row, col) points."""
    if len(points) < 3:
        return points
    a, b = points[0], points[-1]
    ab = b - a
    ap = points - a
    denom = float(np.dot(ab, ab)) or 1e-9
    d = np.abs(ab[0] * ap[:, 1] - ab[1] * ap[:, 0]) / np.sqrt(denom)
    i = int(np.argmax(d))
    if d[i] > tolerance:
        return np.vstack([simplify_rdp(points[: i + 1], tolerance)[:-1],
                          simplify_rdp(points[i:], tolerance)])
    return np.vstack([a, b])


def chaikin(points, iterations=1):
    """Chaikin corner cutting; returns float points."""
    pts = points.astype(float)
    for _ in range(iterations):
        if len(pts) < 3:
            break
        q = 0.75 * pts[:-1] + 0.25 * pts[1:]
        r = 0.25 * pts[:-1] + 0.75 * pts[1:]
        pts = np.empty((2 * len(q), 2))
        pts[0::2], pts[1::2] = q, r
    return pts


def revalidate(points, passable):
    """Snap smoothed points back to passable cells (SPEC 10.5)."""
    out = []
    for r, c in np.round(points).astype(int):
        r = int(np.clip(r, 0, passable.shape[0] - 1))
        c = int(np.clip(c, 0, passable.shape[1] - 1))
        if not passable[r, c] and out:
            out.append(out[-1])
        else:
            out.append((r, c))
    return np.array(out, dtype=int)


def path_length_m(path, cell_m=100.0):
    if path is None or len(path) < 2:
        return 0.0
    d = np.diff(np.asarray(path, dtype=float), axis=0)
    return float(np.hypot(d[:, 0], d[:, 1]).sum() * cell_m)
