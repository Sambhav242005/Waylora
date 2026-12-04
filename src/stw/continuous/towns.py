"""Fit Watabou MFCG GeoJSON town geometry onto FMG land polygons."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

from shapely.geometry import LineString, Point, Polygon
from shapely.prepared import prep


def _transform_point(pt: list[float], cx: float, cy: float, scale: float, theta: float) -> list[float]:
    wx, wy = float(pt[0]), float(pt[1])
    cos_t, sin_t = math.cos(theta), math.sin(theta)
    x = cx + scale * (wx * cos_t - wy * sin_t)
    y = cy + scale * (wx * sin_t + wy * cos_t)
    return [round(x, 4), round(y, 4)]


def _transform_ring(ring: list[list[float]], cx: float, cy: float, scale: float, theta: float) -> list[list[float]]:
    return [_transform_point(p, cx, cy, scale, theta) for p in ring]


def _closest_vertex_index(coords: list[list[float]], target: tuple[float, float]) -> int:
    tx, ty = target
    return min(range(len(coords)), key=lambda i: (coords[i][0] - tx) ** 2 + (coords[i][1] - ty) ** 2)


def _segment_projection(pt: tuple[float, float], line: list[list[float]]) -> tuple[int, list[float]]:
    """Return (nearest_vertex_index, closest_point_on_polyline)."""
    ls = LineString(line)
    proj = ls.interpolate(ls.project(Point(pt)))
    best_idx = _closest_vertex_index(line, (proj.x, proj.y))
    return best_idx, [round(proj.x, 4), round(proj.y, 4)]


def _slice_to_endpoint(coords: list[list[float]], idx_a: int, idx_b: int) -> list[list[float]]:
    if idx_a <= idx_b:
        return [list(p) for p in coords[idx_a : idx_b + 1]]
    return [list(p) for p in reversed(coords[idx_b : idx_a + 1])]


def fit_town(
    watabou_path: str | Path,
    name: str,
    anchor_xy: tuple[float, float],
    scale: float,
    theta_rad: float,
    land_poly: Polygon,
    gate_road_index: int = 0,
    house_target_local: tuple[float, float] = (-220.0, -40.0),
    house_label: str = "House",
) -> dict[str, Any]:
    """Transform a Watabou MFCG GeoJSON town into FMG coordinates, verified on land.

    Returns world-space streets, walls, buildings (filtered to land), fields,
    plazas, rivers/planks, primary gate coordinates, and an anchored
    house-to-gate path.
    """
    gj = json.loads(Path(watabou_path).read_text(encoding="utf-8"))
    cx, cy = float(anchor_xy[0]), float(anchor_xy[1])
    land_prep = prep(land_poly)

    feats = {f.get("id"): f for f in gj.get("features", []) if f.get("id")}

    # Roads (arteries)
    roads_raw = feats.get("roads", {}).get("geometries", [])
    streets: list[dict[str, Any]] = []
    for idx, g in enumerate(roads_raw):
        pts = _transform_ring(g["coordinates"], cx, cy, scale, theta_rad)
        streets.append({
            "index": idx,
            "width": round(float(g.get("width", 8)) * scale, 4),
            "points": pts,
        })

    # Walls
    walls_raw = feats.get("walls", {}).get("geometries", [])
    walls: list[list[list[float]]] = []
    wall_polys: list[Polygon] = []
    for g in walls_raw:
        ring = _transform_ring(g["coordinates"][0], cx, cy, scale, theta_rad)
        walls.append(ring)
        if len(ring) >= 3:
            wall_polys.append(Polygon(ring))

    # Buildings (filter strictly to FMG land)
    bldgs_raw = feats.get("buildings", {}).get("coordinates", [])
    buildings: list[list[list[float]]] = []
    dropped_water = 0
    for poly in bldgs_raw:
        ring = _transform_ring(poly[0], cx, cy, scale, theta_rad)
        if len(ring) < 3:
            continue
        shp = Polygon(ring)
        if not shp.is_valid:
            shp = shp.buffer(0)
        if shp.is_empty or not land_prep.contains(shp):
            dropped_water += 1
            continue
        buildings.append(ring)

    # Squares, greens, fields
    def _extract_polys(fid: str, land_only: bool = False) -> list[list[list[float]]]:
        out = []
        for poly in feats.get(fid, {}).get("coordinates", []):
            ring = _transform_ring(poly[0], cx, cy, scale, theta_rad)
            if len(ring) < 3:
                continue
            if land_only and not land_prep.contains(Polygon(ring)):
                continue
            out.append(ring)
        return out

    squares = _extract_polys("squares", land_only=True)
    greens = _extract_polys("greens", land_only=True)
    fields = _extract_polys("fields", land_only=True)

    # Local Watabou rivers & planks
    local_rivers = [
        _transform_ring(g["coordinates"], cx, cy, scale, theta_rad)
        for g in feats.get("rivers", {}).get("geometries", [])
        if g.get("coordinates")
    ]
    planks = [
        _transform_ring(g["coordinates"], cx, cy, scale, theta_rad)
        for g in feats.get("planks", {}).get("geometries", [])
        if g.get("coordinates")
    ]

    # Pick gate along `gate_road_index`: wall intersection if walled, else outer road end inside land
    chosen_street = streets[min(gate_road_index, len(streets) - 1)]["points"]
    gate_idx = len(chosen_street) - 1
    gate_xy = chosen_street[-1]
    if wall_polys:
        ls = LineString(chosen_street)
        inter = wall_polys[0].exterior.intersection(ls)
        if not inter.is_empty:
            pt = inter if inter.geom_type == "Point" else list(inter.geoms)[0]
            gate_xy = [round(pt.x, 4), round(pt.y, 4)]
            gate_idx = _closest_vertex_index(chosen_street, (pt.x, pt.y))
    else:
        # Unwalled village: pick the outermost street point within ~2.6 FMG units of center & on land
        for i in range(len(chosen_street) - 1, -1, -1):
            px, py = chosen_street[i]
            if math.hypot(px - cx, py - cy) <= 2.6 and land_prep.contains(Point(px, py)):
                gate_idx = i
                gate_xy = [px, py]
                break

    # Pick anchor house closest to house_target_local AND on land
    target_world = _transform_point(list(house_target_local), cx, cy, scale, theta_rad)
    street_line = LineString(chosen_street[: gate_idx + 1] if gate_idx >= 1 else chosen_street)
    best_house: list[list[float]] | None = None
    best_score = float("inf")
    for ring in buildings:
        c = Polygon(ring).centroid
        d_target = math.hypot(c.x - target_world[0], c.y - target_world[1])
        d_street = street_line.distance(c)
        # Prefer houses close to target_world and right along the chosen street (but not overlapping it)
        if d_street < 0.015:
            continue
        score = d_target + 1.5 * d_street
        if score < best_score:
            best_score = score
            best_house = ring
    if best_house is None and buildings:
        best_house = buildings[0]

    house_centroid = Polygon(best_house).centroid
    house_xy = [round(house_centroid.x, 4), round(house_centroid.y, 4)]

    # Build doorstep-to-street lane + street-to-gate path
    house_join_idx, street_join_pt = _segment_projection((house_xy[0], house_xy[1]), chosen_street)
    # Closest edge point on the house polygon facing street_join_pt
    house_poly = Polygon(best_house)
    door_pt = house_poly.exterior.interpolate(house_poly.exterior.project(Point(street_join_pt)))
    door_xy = [round(door_pt.x, 4), round(door_pt.y, 4)]

    # Street walk from house_join_idx to gate_idx
    if house_join_idx <= gate_idx:
        street_walk = [street_join_pt] + _slice_to_endpoint(chosen_street, min(house_join_idx + 1, gate_idx), gate_idx)
    else:
        street_walk = [street_join_pt] + _slice_to_endpoint(chosen_street, max(house_join_idx - 1, gate_idx), gate_idx)
    # Replace last vertex with exact gate_xy
    if street_walk:
        street_walk[-1] = list(gate_xy)
    house_to_gate = [house_xy, door_xy] + street_walk

    return {
        "name": name,
        "center": [round(cx, 4), round(cy, 4)],
        "scale": scale,
        "theta_rad": round(theta_rad, 6),
        "gate": gate_xy,
        "gate_street_index": gate_road_index,
        "house": {
            "label": house_label,
            "centroid": house_xy,
            "door": door_xy,
            "polygon": best_house,
        },
        "house_to_gate": house_to_gate,
        "streets": streets,
        "walls": walls,
        "buildings": buildings,
        "squares": squares,
        "greens": greens,
        "fields": fields,
        "local_rivers": local_rivers,
        "planks": planks,
        "stats": {
            "buildings_kept": len(buildings),
            "buildings_dropped_water": dropped_water,
            "streets": len(streets),
        },
    }
