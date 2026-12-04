"""PNG previews of every layer (SPEC 7.1) plus a composite world map.

Writes standard PNGs with the stdlib (zlib + struct); no extra dependencies.
"""

import struct
import zlib
from pathlib import Path

import numpy as np

_WATER = (25, 65, 125)
_RIVER = (70, 145, 230)
_BIOME_PALETTE = {
    "plains": (139, 181, 154),
    "forest": (34, 77, 44),
    "desert": (210, 180, 140),
    "swamp": (100, 130, 86),
}


def write_png(path, pixels):
    """Write a 2-D uint8 or (h, w, 3) uint8 array as PNG at `path`."""
    arr = np.asarray(pixels)
    if arr.dtype != np.uint8:
        arr = np.clip(arr, 0, 255).astype(np.uint8)
    if arr.ndim == 2:
        color = 0
    elif arr.ndim == 3 and arr.shape[2] == 3:
        color = 2
    else:
        raise ValueError("expected a 2-D or (h, w, 3) uint8 array")
    h, w = arr.shape[:2]

    def chunk(tag, data):
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    scanlines = b"".join(b"\x00" + arr[r].tobytes() for r in range(h))
    ihdr = struct.pack(">IIBBBBB", w, h, 8, color, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(scanlines))
        + chunk(b"IEND", b"")
    )
    Path(path).write_bytes(png)
    return Path(path)


def preview_height(height, path, water=None):
    """Height preview: ocean in blue, land shaded by elevation."""
    h = np.asarray(height, dtype=float)
    lo, hi = float(h.min()), float(h.max())
    elev = np.clip((h - lo) / max(hi - lo, 1e-9), 0, 1)
    g = (60 + elev * 180).astype(np.uint8)
    rgb = np.empty(h.shape + (3,), dtype=np.uint8)
    for channel in range(3):
        rgb[..., channel] = g
    if water is not None:
        rgb[np.asarray(water, dtype=bool)] = _WATER
    return write_png(path, rgb)


def preview_rivers(rivers_mask, path, water=None):
    """River preview: ocean blue, rivers bright blue, land light gray."""
    river = np.asarray(rivers_mask, dtype=bool)
    rgb = np.empty(river.shape + (3,), dtype=np.uint8)
    rgb[:] = (225, 225, 215)
    rgb[river] = _RIVER
    if water is not None:
        rgb[np.asarray(water, dtype=bool)] = _WATER
    return write_png(path, rgb)


def preview_biomes(biomes, path):
    """Biome preview as a small RGB palette image."""
    b = np.asarray(biomes)
    rgb = np.zeros(b.shape + (3,), dtype=np.uint8)
    for name, (r, g, bl) in _BIOME_PALETTE.items():
        rgb[b == name] = (r, g, bl)
    return write_png(path, rgb)


def draw_roads(rgb, paths, color=(55, 48, 40)):
    """Draw road cells onto an RGB map (fine dark lines)."""
    out = np.asarray(rgb).copy()
    h, w = out.shape[:2]
    for path in paths or []:
        for r, c in np.asarray(path, dtype=int):
            for dr, dc in ((0, 0), (0, 1), (1, 0), (-1, 0), (0, -1)):
                rr, cc = int(r) + dr, int(c) + dc
                if 0 <= rr < h and 0 <= cc < w:
                    out[rr, cc] = color
    return out


def draw_settlements(rgb, sites):
    """Small bright markers for settlement locations."""
    out = np.asarray(rgb).copy()
    h, w = out.shape[:2]
    for site in sites or []:
        r, c = int(site["row"]), int(site["col"])
        for dr in range(-2, 3):
            for dc in range(-2, 3):
                rr, cc = r + dr, c + dc
                if 0 <= rr < h and 0 <= cc < w:
                    out[rr, cc] = (250, 250, 235) if max(abs(dr), abs(dc)) <= 1 else (35, 35, 35)
    return out


def preview_risk(risk, path):
    """Risk heatmap (black → red) for visual checking."""
    r = np.clip(np.asarray(risk, dtype=float), 0.0, 1.0)
    rgb = np.empty(r.shape + (3,), dtype=np.uint8)
    rgb[..., 0] = (255 * r).astype(np.uint8)
    rgb[..., 1] = (90 * (1 - r)).astype(np.uint8)
    rgb[..., 2] = (60 * (1 - r)).astype(np.uint8)
    return write_png(path, rgb)


def terrain_rgb(height, water, rivers_mask, biomes, forest, roads=None, sites=None):
    """Composite world RGB: biomes shaded by forest/elevation, rivers,
    roads and settlements drawn over them. Returns an (h, w, 3) array."""
    h = np.asarray(height, dtype=float)
    water = (
        np.asarray(water, dtype=bool)
        if water is not None
        else np.zeros(h.shape, dtype=bool)
    )
    river = np.asarray(rivers_mask, dtype=bool) & ~water
    rgb = np.zeros(h.shape + (3,), dtype=np.uint8)
    b = np.asarray(biomes)
    for name, col in _BIOME_PALETTE.items():
        rgb[b == name] = col
    f = np.asarray(forest, dtype=float)[..., None]
    elev = np.clip((h - h.min()) / max(h.max() - h.min(), 1e-9), 0, 1)[..., None]
    rgb = np.clip(rgb * (0.65 + 0.35 * f) * (0.8 + 0.3 * elev), 0, 255).astype(np.uint8)
    rgb[river] = _RIVER
    rgb[water] = _WATER
    rgb = draw_roads(rgb, roads)
    rgb = draw_settlements(rgb, sites)
    return rgb


def preview_map(height, water, rivers_mask, biomes, forest, path, roads=None, sites=None):
    """Composite world map (terrain_rgb) written to `path`."""
    return write_png(path, terrain_rgb(height, water, rivers_mask, biomes, forest,
                                       roads=roads, sites=sites))


def write_layer_previews(dir_path, height, rivers_mask, biomes, forest, water=None,
                         roads=None, sites=None, risk=None):
    """Write map.png + layer PNGs into `dir_path`."""
    dir_path = Path(dir_path)
    dir_path.mkdir(parents=True, exist_ok=True)
    out = [
        preview_map(height, water, rivers_mask, biomes, forest, dir_path / "map.png",
                    roads=roads, sites=sites),
        preview_height(height, dir_path / "height.png", water=water),
        preview_rivers(rivers_mask, dir_path / "rivers.png", water=water),
        preview_biomes(biomes, dir_path / "biomes.png"),
        write_png(dir_path / "forest.png", np.asarray(forest, dtype=float) * 255),
    ]
    if risk is not None:
        out.append(preview_risk(risk, dir_path / "risk.png"))
    return out
