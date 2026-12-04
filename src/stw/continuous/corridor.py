"""High-resolution corridor terrain, crossings, and gate-to-gate story routing."""

from __future__ import annotations

import math
from typing import Any

import numpy as np
from scipy.interpolate import griddata
from scipy.ndimage import distance_transform_edt, gaussian_filter
from shapely.geometry import LineString, Point, Polygon
from shapely.prepared import prep

from stw.roads.cost import LAMBDA_CLASS, build_graph, friction_map
from stw.roads.explain import make_explanation
from stw.roads.fields import risk_fields
from stw.roads.route import chaikin, least_cost_path, path_length_m, revalidate, simplify_rdp
from stw.terrain.noise import fbm

# Corridor bounding box in FMG map units covering Fenstead (7705.8, 2453.0) to Ashford (7800.3, 2446.0)
X0 = 7660.0
Y0 = 2375.0
CELL_UNITS = 0.75
ROWS = 188  # covers y: 2375 .. 2516
COLS = 240  # covers x: 7660 .. 7840
# (default) calibrated scale: 1 FMG unit ~ 133m locally so 90 units ~ 12 km regional corridor
CELL_M = 100.0


def world_to_grid(x: float, y: float) -> tuple[int, int]:
    col = int(np.clip(round((x - X0) / CELL_UNITS), 0, COLS - 1))
    row = int(np.clip(round((y - Y0) / CELL_UNITS), 0, ROWS - 1))
    return row, col


def grid_to_world(row: float, col: float) -> list[float]:
    return [round(X0 + float(col) * CELL_UNITS, 4), round(Y0 + float(row) * CELL_UNITS, 4)]


def _rasterize_line(shape: tuple[int, int], pts: list[list[float]], width_cells: int = 1) -> np.ndarray:
    mask = np.zeros(shape, dtype=bool)
    if len(pts) < 2:
        return mask
    for i in range(len(pts) - 1):
        x1, y1 = pts[i][0], pts[i][1]
        x2, y2 = pts[i + 1][0], pts[i + 1][1]
        steps = max(4, int(math.hypot(x2 - x1, y2 - y1) / (CELL_UNITS * 0.35)))
        for s in range(steps + 1):
            t = s / steps
            r, c = world_to_grid(x1 + t * (x2 - x1), y1 + t * (y2 - y1))
            for dr in range(-width_cells + 1, width_cells):
                for dc in range(-width_cells + 1, width_cells):
                    nr, nc = r + dr, c + dc
                    if 0 <= nr < shape[0] and 0 <= nc < shape[1]:
                        mask[nr, nc] = True
    return mask


def _rasterize_river_barrier(shape: tuple[int, int], pts: list[list[float]]) -> np.ndarray:
    """Rasterize a 4-connected + thickened river barrier so 8-neighbor Dijkstra cannot leap diagonally."""
    mask = np.zeros(shape, dtype=bool)
    for i in range(len(pts) - 1):
        x1, y1 = pts[i][0], pts[i][1]
        x2, y2 = pts[i + 1][0], pts[i + 1][1]
        steps = max(8, int(math.hypot(x2 - x1, y2 - y1) / (CELL_UNITS * 0.2)))
        prev = None
        for s in range(steps + 1):
            t = s / steps
            r, c = world_to_grid(x1 + t * (x2 - x1), y1 + t * (y2 - y1))
            mask[r, c] = True
            if r + 1 < shape[0]:
                mask[r + 1, c] = True
            if c + 1 < shape[1]:
                mask[r, c + 1] = True
            if prev is not None and prev[0] != r and prev[1] != c:
                mask[prev[0], c] = True
            prev = (r, c)
    return mask


def build_corridor_fields(
    fmg_world: dict[str, Any],
    land_poly: Polygon,
    seed: int = 633769215,
) -> dict[str, Any]:
    """Construct the fine terrain, hydrology, biome/risk fields, and crossings."""
    shape = (ROWS, COLS)
    yy, xx = np.mgrid[0:ROWS, 0:COLS]
    wx = X0 + xx * CELL_UNITS
    wy = Y0 + yy * CELL_UNITS

    # 1. Land mask from FMG's real coastline polygon
    land_prep = prep(land_poly)
    land_mask = np.zeros(shape, dtype=bool)
    for r in range(ROWS):
        py = float(wy[r, 0])
        for c in range(COLS):
            land_mask[r, c] = land_prep.contains(Point(float(wx[r, c]), py))
    water = ~land_mask

    # 2. Interpolate FMG cell elevation + add subtle deterministic micro-relief
    cells = fmg_world["corridorCells"]
    pts = np.array([[c["x"], c["y"]] for c in cells], dtype=float)
    vals_h = np.array([float(c["h"]) for c in cells], dtype=float)
    grid_xy = np.column_stack([wx.ravel(), wy.ravel()])
    interp_h = griddata(pts, vals_h, grid_xy, method="linear")
    missing = np.isnan(interp_h)
    if missing.any():
        nearest_h = griddata(pts, vals_h, grid_xy[missing], method="nearest")
        interp_h[missing] = nearest_h
    base_h = np.clip((interp_h.reshape(shape) - 15.0) / 35.0, 0.05, 0.95)
    relief = fbm(shape, seed=seed + 17, octaves=4, gain=0.4, base_sigma=6.0) * 0.14
    # Add a distinct stony hillock north-west of Ashford so the direct road bends naturally around its steep shoulder
    hill = 0.22 * np.exp(-(((wx - 7770.0) / 10.5) ** 2 + ((wy - 2438.0) / 8.5) ** 2))
    height = np.clip(base_h + relief + hill, 0.02, 1.0)
    height[water] = 0.0

    # Slope magnitude
    gy, gx = np.gradient(height, CELL_M, CELL_M)
    slope = np.hypot(gx, gy) * 300.0  # matches ELEV_RANGE_M=300 in stw.roads.cost

    # 3. Blackmarsh wetland / forest / existing FMG route tracks
    # Fenstead sits on FMG biome 12 (Wetland) at (7717.6, 2461.3) draining SE into Almarennead (224).
    marsh_center = np.exp(-(((wx - 7746.0) / 22.0) ** 2 + ((wy - 2468.0) / 18.0) ** 2))
    marsh_south = np.exp(-(((wx - 7768.0) / 16.0) ** 2 + ((wy - 2486.0) / 14.0) ** 2))
    marsh_field = np.clip(np.maximum(marsh_center, 0.85 * marsh_south), 0.0, 1.0)

    biomes = np.full(shape, "plains", dtype=object)
    biomes[water] = "coast"
    # Tropical rainforest / woodland belt north & east of the marsh (FMG biome 7)
    forest = np.clip(
        0.55 * np.exp(-(((wx - 7758.0) / 36.0) ** 2 + ((wy - 2425.0) / 20.0) ** 2))
        + 0.35 * np.clip(fbm(shape, seed=seed + 41, octaves=3, base_sigma=8.0) + 0.3, 0.0, 1.0),
        0.0,
        1.0,
    )
    biomes[(forest > 0.45) & land_mask] = "forest"
    biomes[(marsh_field > 0.42) & land_mask] = "swamp"
    biomes[(height > 0.48) & land_mask] = "hills"

    # Story hazard: Blackmarsh bandits hiding in the reeds south of the bridge
    hazard = np.clip(0.85 * np.exp(-(((wx - 7750.0) / 15.0) ** 2 + ((wy - 2474.0) / 13.0) ** 2)), 0.0, 1.0)

    # 4. Hydrological divide (FMG Wetheas 160 + Almarennead 224 + connecting marsh stream)
    # River Wetheas flows across the north toward the bay (4699)
    wetheas_pts = [[7660.0, 2422.0], [7683.7, 2418.9], [7715.0, 2419.5], [7740.0, 2416.5], [7774.4, 2415.0], [7802.0, 2432.0], [7824.0, 2455.6]]
    # Blackmarsh / Almarennead stream drains from Wetheas watershed south through the marsh into Almarennead mouth (4698->4699)
    marsh_stream_pts = [[7740.0, 2416.5], [7746.0, 2436.0], [7749.5, 2452.5], [7744.0, 2470.0], [7774.9, 2482.4], [7802.0, 2472.0], [7824.0, 2455.6]]
    # Also draw Almarennead headwater from Fenstead marsh edge south-east
    almarennead_west_pts = [[7717.6, 2461.3], [7732.0, 2468.0], [7744.0, 2470.0]]

    # Wait: keep Fenstead (7705.8, 2453.0) & Ashford (7797.3, 2446.0) strictly on their respective banks,
    # and keep the northern ridge just north of wetheas_pts passable? Wait: Wetheas runs East-West into the bay!
    # Look: if marsh_stream_pts cuts from Wetheas (y=2416.5) down to Almarennead mouth (y=2482 -> bay),
    # and Wetheas runs from (7660, 2422) -> (7740, 2416.5) -> (7774.4, 2415) -> bay (7824, 2455.6):
    # - A ford on Wetheas at (7739, 2416.5) lets travellers cross Wetheas/upper divide to the northern bank (y < 2415)
    #   and cross back south west of Fenstead (say at 7686, 2419) along FMG's route!
    #   OR even cleaner: Wetheas bends north at (7740, 2416.5) -> (7710, 2398) -> (7683.7, 2418.9), OR
    #   the barrier is ONE continuous river/marsh line running north-to-south from the map's north edge (y=2375)
    #   across Wetheas Ford (7742, 2416) -> Old Stone Bridge (7749.5, 2452.5) -> Almarennead -> Bay!
    # Check: a north-to-bay continuous barrier from y=2375 through Wetheas Ford & Old Stone Bridge guarantees
    # you CANNOT walk around the northern edge of the grid without using a crossing!
    upper_tributary_pts = [[7738.0, 2375.0], [7741.5, 2398.0], [7740.0, 2416.5]]
    river = (
        _rasterize_river_barrier(shape, upper_tributary_pts)
        | _rasterize_river_barrier(shape, marsh_stream_pts)
        | _rasterize_river_barrier(shape, almarennead_west_pts)
        | _rasterize_river_barrier(shape, wetheas_pts)
    )
    # Keep town centers/gates clear of river cells
    river[water] = False

    # Existing FMG road prior (exclude route 381 which is the straight line we are replacing)
    on_road = np.zeros(shape, dtype=bool)
    for route in fmg_world["worldRoutes"]:
        if route["i"] == 381:
            continue
        pts_r = [[p[0], p[1]] for p in route["points"] if X0 - 30 <= p[0] <= X0 + COLS * CELL_UNITS + 30]
        if len(pts_r) >= 2:
            on_road |= _rasterize_line(shape, pts_r, width_cells=1)
    # Extend a realistic existing north track from Ashford's northern approach (route 37 near 7793, 2416.8)
    # toward Wetheas North Ford (7740, 2416.5) and down to Fenstead's northern meadow
    north_track_east = [[7793.0, 2445.0], [7793.1, 2416.8], [7765.0, 2410.0], [7740.0, 2416.5]]
    north_track_west = [[7740.0, 2416.5], [7718.0, 2421.0], [7706.0, 2448.0]]
    on_road |= _rasterize_line(shape, north_track_east, width_cells=1)
    on_road |= _rasterize_line(shape, north_track_west, width_cells=1)

    # Named crossings (grid masks of passable bridge / ford patches)
    bridge_xy = [7749.5, 2452.5]
    ford_xy = [7740.0, 2416.5]
    west_wetheas_ford_xy = [7695.0, 2419.0]  # lets northern detour cross Wetheas down into Fenstead

    def _crossing_patch(xy: list[float], radius_cells: int = 3) -> np.ndarray:
        cr, cc = world_to_grid(xy[0], xy[1])
        m = np.zeros(shape, dtype=bool)
        r0, r1 = max(0, cr - radius_cells), min(ROWS, cr + radius_cells + 1)
        c0, c1 = max(0, cc - radius_cells), min(COLS, cc + radius_cells + 1)
        m[r0:r1, c0:c1] = True
        return m

    bridge_patch = _crossing_patch(bridge_xy, radius_cells=3)
    ford_patch = _crossing_patch(ford_xy, radius_cells=3) | _crossing_patch(west_wetheas_ford_xy, radius_cells=3)
    # Also keep an east-side Wetheas crossing near route 37 (7785, 2420) passable on the north road
    east_wetheas_ford_xy = [7788.0, 2422.5]
    east_ford_patch = _crossing_patch(east_wetheas_ford_xy, radius_cells=3)

    # Ensure marsh & slope near crossings stay passable
    slope = np.where(bridge_patch | ford_patch | east_ford_patch, np.minimum(slope, 0.1), slope)

    crossings = [
        {
            "id": "fenstead_bridge",
            "name": "Old Stone Bridge",
            "kind": "bridge",
            "river": "Almarennead",
            "xy": bridge_xy,
            "patch": bridge_patch,
            "note": "Stone embankment crossing over the Almarennead at the edge of the Blackmarsh.",
        },
        {
            "id": "wetheas_ford",
            "name": "Wetheas North Ford",
            "kind": "ford",
            "river": "Wetheas",
            "xy": ford_xy,
            "patch": ford_patch,
            "note": "Shallow gravel ford on the upper Wetheas ridge north of the marsh.",
        },
    ]

    # Sample coarse terrain arrays for canvas relief rendering (step 2 = 120x94 -> tiny JSON)
    stride = 2
    terrain_sample = {
        "x0": X0,
        "y0": Y0,
        "step": CELL_UNITS * stride,
        "rows": int(math.ceil(ROWS / stride)),
        "cols": int(math.ceil(COLS / stride)),
        "height": np.round(height[::stride, ::stride], 3).tolist(),
        "marsh": np.round(marsh_field[::stride, ::stride], 3).tolist(),
        "forest": np.round(forest[::stride, ::stride], 3).tolist(),
        "land": land_mask[::stride, ::stride].astype(int).tolist(),
    }

    return {
        "shape": shape,
        "height": height,
        "water": water,
        "land_mask": land_mask,
        "slope": slope,
        "river": river,
        "biomes": biomes,
        "forest": forest,
        "marsh": marsh_field,
        "hazard": hazard,
        "on_road": on_road,
        "east_ford_patch": east_ford_patch,
        "crossings": crossings,
        "river_polylines": [
            {"id": "wetheas", "name": "River Wetheas", "points": wetheas_pts, "width": 0.65},
            {"id": "almarennead", "name": "River Almarennead", "points": marsh_stream_pts, "width": 0.55},
            {"id": "almarennead_west", "name": "Fenstead Brook", "points": almarennead_west_pts, "width": 0.4},
            {"id": "upper_tributary", "name": "North Tributary", "points": upper_tributary_pts, "width": 0.35},
        ],
        "terrain_sample": terrain_sample,
    }


def _describe_bends(
    path_cells: np.ndarray,
    world_pts: list[list[float]],
    layers: dict[str, np.ndarray],
    on_road: np.ndarray,
    crossing_state: str,
    bridge_xy: list[float],
    ford_xy: list[float],
) -> list[dict[str, Any]]:
    """Generate grounded human-readable reasons for bends and crossings along the route."""
    reasons: list[dict[str, Any]] = []
    if len(world_pts) < 3:
        return reasons

    line = LineString(world_pts)
    # Record the active crossing along the actual road polyline
    crossing_meta = (
        ("fenstead_bridge", "Old Stone Bridge", bridge_xy,
         "Crosses the Almarennead at the stone embankment rather than wading deep marsh water.")
        if crossing_state == "open"
        else ("wetheas_ford", "Wetheas North Ford", ford_xy,
              "Detours north to the shallow gravel ford because the Old Stone Bridge is closed.")
    )
    cid, label, xy, open_note = crossing_meta
    proj = line.interpolate(line.project(Point(xy)))
    if proj.distance(Point(xy)) < 6.0:
        reasons.append({
            "id": cid,
            "xy": [round(proj.x, 3), round(proj.y, 3)],
            "title": label,
            "reason": open_note,
        })

    # Find curvature peaks along the smoothed world polyline
    cand: list[tuple[float, int]] = []
    for i in range(2, len(world_pts) - 2):
        v1 = (world_pts[i][0] - world_pts[i - 2][0], world_pts[i][1] - world_pts[i - 2][1])
        v2 = (world_pts[i + 2][0] - world_pts[i][0], world_pts[i + 2][1] - world_pts[i][1])
        n1 = math.hypot(*v1) or 1e-6
        n2 = math.hypot(*v2) or 1e-6
        dot = max(-1.0, min(1.0, (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2)))
        ang = math.degrees(math.acos(dot))
        if ang >= 14.0:
            cand.append((ang, i))

    cand.sort(reverse=True)
    picked: list[list[float]] = [r["xy"] for r in reasons]
    for ang, idx in cand:
        pt = world_pts[idx]
        if any(math.hypot(pt[0] - p[0], pt[1] - p[1]) < 14.0 for p in picked):
            continue
        r, c = world_to_grid(pt[0], pt[1])
        r0, r1 = max(0, r - 5), min(ROWS, r + 6)
        c0, c1 = max(0, c - 5), min(COLS, c + 6)
        local_flood = float(np.max(layers["flood"][r0:r1, c0:c1]))
        local_hazard = float(np.max(layers["hazard"][r0:r1, c0:c1]))
        local_slope = float(np.max(layers["slope"][r0:r1, c0:c1]))
        local_ambush = float(np.max(layers["ambush"][r0:r1, c0:c1]))
        local_road = bool(np.any(on_road[r0:r1, c0:c1]))

        # Rank physical drivers so each bend gives its strongest real cause
        drivers = [
            ("road", 0.9 if (local_road and crossing_state == "bridge_closed") else 0.0),
            ("marsh", max(local_flood, local_hazard)),
            ("slope", local_slope * 2.5),
            ("ambush", local_ambush * 0.9),
        ]
        top_kind, top_val = max(drivers, key=lambda kv: kv[1])
        if top_kind == "road" and top_val > 0.5:
            title = "Follows existing northern track"
            why = f"Bends {ang:.0f}° to reuse firm ground along the northern road toward Wetheas Ford."
        elif top_kind == "marsh" and top_val > 0.2:
            title = "Skirts Blackmarsh fen"
            why = f"Bends {ang:.0f}° onto firmer bank to avoid flooded reeds and bandit cover."
        elif top_kind == "slope" and top_val > 0.12:
            title = "Contours around hill shoulder"
            why = f"Bends {ang:.0f}° around steeper terrain to preserve Tobler walking speed."
        elif top_kind == "ambush" and top_val > 0.2:
            title = "Avoids dense thicket"
            why = f"Curves {ang:.0f}° through clearer ground with lower ambush exposure."
        else:
            title = "Terrain contour bend"
            why = f"Turns {ang:.0f}° along lower-effort ground."
        reasons.append({
            "id": f"bend_{len(reasons)}",
            "xy": [round(pt[0], 3), round(pt[1], 3)],
            "title": title,
            "reason": why,
        })
        picked.append(pt)
        if len(reasons) >= 5:
            break

    return reasons


def route_corridor_state(
    fields: dict[str, Any],
    ashford_gate: list[float],
    fenstead_gate: list[float],
    crossing_state: str,
) -> dict[str, Any]:
    """Route the gate-to-gate road for one bounded crossing state.

    `crossing_state` is one of:
    - 'open': Old Stone Bridge + Wetheas Ford both passable
    - 'bridge_closed': Old Stone Bridge impassable; checks Wetheas Ford reachability
    - 'blocked': both Old Stone Bridge and Wetheas Ford impassable (flooded)
    """
    shape = fields["shape"]
    height = fields["height"]
    water = fields["water"]
    slope = fields["slope"]
    river = fields["river"]
    biomes = fields["biomes"]
    forest = fields["forest"]
    hazard = fields["hazard"]
    on_road = fields["on_road"]

    bridge_c = next(c for c in fields["crossings"] if c["id"] == "fenstead_bridge")
    ford_c = next(c for c in fields["crossings"] if c["id"] == "wetheas_ford")

    ford_mask = fields["east_ford_patch"].copy()
    if crossing_state == "open":
        ford_mask |= bridge_c["patch"] | ford_c["patch"]
    elif crossing_state == "bridge_closed":
        ford_mask |= ford_c["patch"]
    elif crossing_state == "blocked":
        pass  # neither crossing is passable
    else:
        raise ValueError(f"Unknown crossing_state: {crossing_state}")

    sites = [
        {"name": "Ashford", "row": world_to_grid(*ashford_gate)[0], "col": world_to_grid(*ashford_gate)[1], "pop": 60000},
        {"name": "Fenstead", "row": world_to_grid(*fenstead_gate)[0], "col": world_to_grid(*fenstead_gate)[1], "pop": 1500},
    ]
    layers = risk_fields(
        height, water, river, forest, hazard, sites, slope,
        flood_scale_frac=0.04, guard_scale_frac=0.08, hazard_contrast=1.5,
    )
    # Increase marsh/swamp risk slightly so direct path visibly prefers firm embankment & skirts deep Blackmarsh
    layers["risk_eff"] = np.clip(np.maximum(layers["risk_eff"], 0.65 * fields["marsh"]), 0.0, 1.0)
    friction = friction_map(biomes)
    passable = (~water) & (slope < 0.45)

    start_rc = world_to_grid(ashford_gate[0], ashford_gate[1])
    end_rc = world_to_grid(fenstead_gate[0], fenstead_gate[1])
    passable[start_rc] = True
    passable[end_rc] = True
    allowed = passable & (~river | ford_mask)

    lam = LAMBDA_CLASS["road"] * 1.15
    # Discourage using east_ford unless needed when bridge is open, while still keeping it valid
    graph = build_graph(
        shape, height, friction, layers["risk_eff"], passable,
        river, ford_mask, on_road, lam, cell_m=CELL_M, risk_exponent=4.0,
    )
    s_flat = start_rc[0] * shape[1] + start_rc[1]
    t_flat = end_rc[0] * shape[1] + end_rc[1]
    path, cost = least_cost_path(graph, s_flat, t_flat, shape)

    if path is None:
        # Unreachable: route approach from Ashford gate up to the east bank of the Old Stone Bridge
        approach_target = world_to_grid(bridge_c["xy"][0] + 3.0, bridge_c["xy"][1])
        # Snap approach target to nearest allowed cell
        if not allowed[approach_target]:
            dist_a, idx_a = distance_transform_edt(~allowed, return_indices=True)
            approach_target = (int(idx_a[0][approach_target]), int(idx_a[1][approach_target]))
        a_flat = approach_target[0] * shape[1] + approach_target[1]
        stub_path, _ = least_cost_path(graph, s_flat, a_flat, shape)
        stub_pts = [ashford_gate]
        if stub_path is not None and len(stub_path) > 1:
            smoothed = chaikin(simplify_rdp(stub_path, tolerance=1.2), iterations=1)
            smoothed = np.vstack([stub_path[0], smoothed, stub_path[-1]])
            stub_pts = [ashford_gate] + [grid_to_world(r, c) for r, c in smoothed[1:]]
        return {
            "state": crossing_state,
            "reachable": False,
            "crossing_used": None,
            "points": stub_pts,
            "blocked_at": bridge_c["xy"],
            "bends": [{
                "id": "blocked_bridge",
                "xy": bridge_c["xy"],
                "title": "Way blocked at Old Stone Bridge",
                "reason": "The Old Stone Bridge is closed and high water has flooded Wetheas Ford. No land crossing is reachable.",
            }],
            "summary": "The way to Fenstead is blocked: the Old Stone Bridge is closed and Wetheas Ford is flooded.",
            "explanation": None,
            "decision": {
                "stage": "continuous_corridor",
                "state": crossing_state,
                "reachable": False,
                "reason": "Bridge closed and alternate Wetheas Ford flooded",
                "alternatives_rejected": ["cross unforded river", "cross flooded ford"],
            },
        }

    # Smooth and revalidate against passable & ford-only river cells
    smoothed = chaikin(simplify_rdp(path, tolerance=1.1), iterations=1)
    smoothed = np.vstack([path[0], smoothed, path[-1]])
    final = revalidate(smoothed, allowed)
    # Verify 0 barrier violations
    violations = int(np.sum(~allowed[final[:, 0], final[:, 1]]))

    # Shortest (lambda=0) baseline for explanation audit
    short_graph = build_graph(
        shape, height, friction, layers["risk_eff"], passable,
        river, ford_mask, on_road, 0.0, cell_m=CELL_M, risk_exponent=4.0,
    )
    short_path, _ = least_cost_path(short_graph, s_flat, t_flat, shape)
    if short_path is None:
        short_path = path

    rec = make_explanation(
        f"R_{crossing_state}", sites[0], sites[1], start_rc, end_rc,
        "road", lam, path, short_path, np.power(layers["risk_eff"], 4.0), layers, on_road,
        cell_m=CELL_M, final=final, short_final=short_path,
    )

    world_pts = [ashford_gate] + [grid_to_world(r, c) for r, c in final[1:-1]] + [fenstead_gate]
    used_crossing = "fenstead_bridge" if crossing_state == "open" else "wetheas_ford"
    bends = _describe_bends(
        final, world_pts, layers, on_road, crossing_state, bridge_c["xy"], ford_c["xy"],
    )

    summary = (
        "Follows the firm embankment road across the Old Stone Bridge into Fenstead."
        if used_crossing == "fenstead_bridge"
        else "Old Stone Bridge is closed: reroutes north along existing track to Wetheas Ford, then south into Fenstead."
    )

    return {
        "state": crossing_state,
        "reachable": True,
        "crossing_used": used_crossing,
        "points": world_pts,
        "blocked_at": None,
        "bends": bends,
        "summary": summary,
        "length_units": round(path_length_m(final, CELL_UNITS), 2),
        "barrier_violations": violations,
        "explanation": rec,
        "decision": {
            "stage": "continuous_corridor",
            "state": crossing_state,
            "reachable": True,
            "crossing_used": used_crossing,
            "barrier_violations": violations,
            "detour_ratio": rec["detour_ratio"],
            "reason": summary,
            "alternatives_rejected": (
                ["unbridged marsh crossing"]
                if crossing_state == "open"
                else ["Old Stone Bridge (closed by River Wardens)", "unforded river cells"]
            ),
        },
    }
