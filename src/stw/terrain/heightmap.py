"""Heightmap (SPEC 7.1): FBM + sea level."""

import numpy as np

from .noise import fbm


def heightmap(shape, seed, octaves=6, lacunarity=2.0, gain=0.35):
    """FBM height field, normalised to [0, 1] (SPEC 7.1)."""
    h = fbm(shape, seed, octaves=octaves, lacunarity=lacunarity, gain=gain)
    lo, hi = float(h.min()), float(h.max())
    if hi > lo:
        h = (h - lo) / (hi - lo)
    return h


def sea_level(heights, land_fraction=0.55):
    """Sea level: the quantile above which ~`land_fraction` of cells are
    land (SPEC 7.1; `land_fraction` is a (default) to calibrate)."""
    heights = np.asarray(heights)
    if heights.size == 0:
        raise ValueError("heights must be non-empty")
    return float(np.quantile(heights, 1.0 - float(land_fraction)))


def water_mask(heights, level):
    """Ocean cells: height below sea level (SPEC 7.1)."""
    return np.asarray(heights) < level


def terrain_slope(height):
    """Gradient magnitude of the height field (SPEC 9.1).

    Central differences of the height; edge cells get 0.
    """
    h = np.asarray(height, dtype=float)
    slope = np.zeros(h.shape)
    if h.shape[0] > 2:
        slope[1:-1, :] = np.abs(h[2:, :] - h[:-2, :])
    if h.shape[1] > 2:
        slope[:, 1:-1] = np.maximum(slope[:, 1:-1], np.abs(h[:, 2:] - h[:, :-2]))
    return slope
