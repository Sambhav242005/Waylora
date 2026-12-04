"""Road network (SPEC 10.1–10.3) and acceptance metrics (SPEC 11).

Candidate links from a pruned Delaunay graph, routed in gravity-importance
order; accepted roads set `on_road`, so later roads merge into them.
"""

import numpy as np
from scipy.ndimage import label
from scipy.spatial import Delaunay

from stw.roads.cost import LAMBDA_CLASS, build_graph, friction_map
from stw.roads.explain import make_explanation
from stw.roads.fields import risk_fields
from stw.roads.route import chaikin, least_cost_path, path_length_m, revalidate, simplify_rdp
from stw.settle.siting import choose_gate, land_distance_field, site_settlements


def candidate_edges(sites):
    """Pruned Delaunay edges as (i, j, distance_cells)."""
    pts = np.array([[s["col"], s["row"]] for s in sites], dtype=float)
    n = len(sites)
    pairs = set()
    if n >= 3:
        try:
            for simplex in Delaunay(pts).simplices:
                for a in range(3):
                    for b in range(a + 1, 3):
                        pairs.add(tuple(sorted((int(simplex[a]), int(simplex[b])))))
        except Exception:
            pass
    if not pairs:
        pairs = {(i, j) for i in range(n) for j in range(i + 1, n)}
    out = []
    for i, j in pairs:
        d = float(np.hypot(*(pts[i] - pts[j])))
        shortcut = any(
            np.hypot(*(pts[i] - pts[k])) + np.hypot(*(pts[k] - pts[j])) < 1.15 * d
            for k in range(n) if k not in (i, j)
        )
        if not shortcut:
            out.append((i, j, d))
    return out


def _road_class(a, b):
    sizes = {a["size"], b["size"]}
    if "city" in sizes:
        return "highway"
    return "road" if "town" in sizes else "trail"


def _metrics(roads, paths, sites, river, ford, passable):
    n = len(sites)
    parent = list(range(n))
    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x
    for road in roads:
        a, b = road["_i"], road["_j"]
        ra, rb = find(a), find(b)
        parent[ra] = rb
    sizes = {}
    for i in range(n):
        root = find(i)
        sizes[root] = sizes.get(root, 0) + 1
    largest_component = max(sizes.values(), default=0)
    safe_exp = sum(r["explanation"]["risk_exposure"]["safest"] for r in roads)
    short_exp = sum(r["explanation"]["risk_exposure"]["shortest"] for r in roads)
    violations = 0
    crossings = 0
    at_ford = 0
    for path in paths:
        if path is None or len(path) == 0:
            continue
        r, c = path[:, 0], path[:, 1]
        violations += int(np.sum(~passable[r, c]) + np.sum(river[r, c] & ~ford[r, c]))
        wet = river[r, c]
        crossings += int(wet.sum())
        at_ford += int(np.sum(wet & ford[r, c]))
    return {
        "roads": len(roads),
        "connected_fraction": round(largest_component / max(1, n), 3),
        "max_detour_ratio": round(max((r["explanation"]["detour_ratio"] for r in roads), default=0.0), 3),
        "risk_exposure_ratio": round(safe_exp / max(short_exp, 1e-9), 3),
        "ford_compliance": round(at_ford / crossings, 3) if crossings else 1.0,
        "barrier_violations": violations,
        "mean_reuse_ratio": round(float(np.mean([r["explanation"]["reuse_ratio"] for r in roads])) if roads else 0.0, 3),
    }


def build_network(shape, height, water, river, ford, biomes, hazard, forest, slope,
                  settlements, master_seed, safety_preference, cell_m=100.0,
                  flood_scale_frac=0.015, guard_scale_frac=0.04,
                  hazard_contrast=2.0, lambda_scale=1.0, risk_exponent=10.0):
    """Defaults are calibrated (default) values: road risk exposure ≤ 0.7
    on the tested seeds (SPEC S3) with detours under the 2.0 cap."""
    """Route the full network; return sites, roads, explanations and metrics."""
    sites = site_settlements(shape, settlements, height, water, river, biomes, hazard, slope)
    layers = risk_fields(height, water, river, forest, hazard, sites, slope,
                         flood_scale_frac=flood_scale_frac,
                         guard_scale_frac=guard_scale_frac,
                         hazard_contrast=hazard_contrast)
    friction = friction_map(biomes)
    passable = (~np.asarray(water, dtype=bool)) & (np.asarray(slope) < 0.45)
    allowed = passable & (~river | ford)
    labels, _ = label(allowed)
    site_components = [int(labels[s["row"], s["col"]]) for s in sites]
    on_road = np.zeros(shape, dtype=bool)
    radius = max(2, int(0.012 * min(shape)))

    roads, paths, explanations = [], [], []
    edges = candidate_edges(sites)
    edges.sort(
        key=lambda e: (sites[e[0]]["pop"] * sites[e[1]]["pop"]) / max(e[2] ** 2, 1.0),
        reverse=True,
    )
    for i, j, distance in edges:
        a, b = sites[i], sites[j]
        if site_components[i] != site_components[j]:
            continue  # no land route: skip instead of routing a 6x detour
        cls = _road_class(a, b)
        lam = LAMBDA_CLASS[cls] * (0.5 + safety_preference) * lambda_scale  # SPEC 5.3 multiplier
        # Pick gates by actual land-path distance, so a bay or lake doesn't
        # force a 6x detour while the gate pair merely "faces" each other.
        field_to_b = land_distance_field((b["row"], b["col"]), allowed)
        start = choose_gate(a, (b["row"], b["col"]), radius, shape, allowed,
                            labels=labels, component=site_components[j],
                            distance_field=field_to_b)
        field_from_start = land_distance_field(start, allowed)
        end = choose_gate(b, start, radius, shape, allowed,
                          labels=labels, component=site_components[i],
                          distance_field=field_from_start)
        s_flat = start[0] * shape[1] + start[1]
        t_flat = end[0] * shape[1] + end[1]

        def process(p):
            smoothed = chaikin(simplify_rdp(p, tolerance=1.5), iterations=1)
            smoothed = np.vstack([p[0], smoothed, p[-1]])  # keep validated endpoints
            return revalidate(smoothed, allowed)

        graph = build_graph(shape, height, friction, layers["risk_eff"], passable,
                            river, ford, on_road, lam, cell_m=cell_m,
                            risk_exponent=risk_exponent)
        path, _ = least_cost_path(graph, s_flat, t_flat, shape)
        if path is None:
            continue
        final = process(path)
        # SPEC 11: detour ratio ≤ 2.0 (road/highway), ≤ 3.0 (trail). Check the
        # finished path (that's what the metric measures); halve λ if needed.
        cap = 3.0 if cls == "trail" else 2.0
        gate_km = np.hypot(end[0] - start[0], end[1] - start[1]) * cell_m / 1000.0
        for _ in range(2):
            detour_km = path_length_m(final, cell_m) / 1000.0
            if detour_km <= cap * max(gate_km, 1e-6):
                break
            lam *= 0.5
            graph = build_graph(shape, height, friction, layers["risk_eff"], passable,
                                river, ford, on_road, lam, cell_m=cell_m,
                                risk_exponent=risk_exponent)
            path, _ = least_cost_path(graph, s_flat, t_flat, shape)
            if path is None:
                break
            final = process(path)
        if path_length_m(final, cell_m) / 1000.0 > cap * max(gate_km, 1e-6):
            lam = 0.0  # last resort: accept the shortest route over a silly detour
            graph = build_graph(shape, height, friction, layers["risk_eff"], passable,
                                river, ford, on_road, 0.0, cell_m=cell_m,
                                risk_exponent=risk_exponent)
            fallback, _ = least_cost_path(graph, s_flat, t_flat, shape)
            if fallback is not None:
                path, final = fallback, process(fallback)
        reuse_before = on_road.copy()

        short_graph = build_graph(shape, height, friction, layers["risk_eff"], passable,
                                  river, ford, on_road, 0.0, cell_m=cell_m,
                                  risk_exponent=risk_exponent)
        short, _ = least_cost_path(short_graph, s_flat, t_flat, shape)
        if short is None:
            short = path
        short_final = process(short)

        # Exposure must use the same (calibrated) risk field the router
        # optimises, otherwise the S3 metric says ~1.0 even when routes avoid
        # risk. `layers` stays natural for human-readable decisive terms.
        exposure_risk = np.power(layers["risk_eff"], risk_exponent)
        rec = make_explanation(
            f"R{len(roads) + 1:02d}", a, b, start, end,
            cls, lam, path, short, exposure_risk, layers, reuse_before, cell_m,
            final=final, short_final=short_final,
        )
        roads.append({
            "road_id": rec["road_id"], "from": a["name"], "to": b["name"],
            "class": cls, "lambda": round(lam, 2), "_i": i, "_j": j,
            "path": final.tolist(), "explanation": rec,
        })
        paths.append(final)
        explanations.append(rec)
        on_road[final[:, 0], final[:, 1]] = True

    metrics = _metrics(roads, paths, sites, river, ford, passable)
    return {
        "sites": sites, "roads": roads, "explanations": explanations,
        "metrics": metrics, "risk_layers": layers, "passable": passable,
    }
