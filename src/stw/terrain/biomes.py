"""Biomes and forest density (SPEC 7.4).

Simple temperature (latitude + height bias) and moisture (distance to
water + noise) → biome enum. Forest density ∈ [0,1] from biome and noise.
"""

from typing import Literal

import numpy as np
from scipy.ndimage import distance_transform_edt

from .noise import fbm

Biome = Literal["plains", "forest", "desert", "swamp"]


def temperature(shape, height=None, lat_bias=0.5):
    """Latitude gradient + optional height bias, normalised to [0,1]."""
    n, m = shape
    t = np.broadcast_to(1.0 - np.linspace(0.0, 1.0, n)[:, None], shape).astype(float) * lat_bias
    if height is not None:
        t = t + 0.3 * np.asarray(height, dtype=float)
    lo, hi = float(t.min()), float(t.max())
    if hi > lo:
        t = (t - lo) / (hi - lo)
    return t


def moisture(shape, seed, water_mask=None, noise_frac=0.3):
    """Moisture: distance to water + FBM noise, normalised to [0,1]."""
    shape = tuple(shape)
    if water_mask is None:
        water_mask = np.zeros(shape, dtype=bool)
    dist = distance_transform_edt(~water_mask)
    if dist.max() > 0:
        moist = 1.0 - dist / dist.max()
    else:
        moist = np.zeros(shape)
    moist = moist + noise_frac * fbm(shape, seed=seed + 1, octaves=2)
    lo, hi = float(moist.min()), float(moist.max())
    if hi > lo:
        moist = (moist - lo) / (hi - lo)
    return moist


def biome_of(t, m_):
    """Biome from temperature and moisture (SPEC 7.4; defaults are
    (default) calibration targets)."""
    if m_ > 0.6:
        return "swamp" if t < 0.4 else "forest"
    if m_ > 0.35:
        return "forest"
    if t < 0.3:
        return "plains"
    return "desert" if t > 0.6 else "plains"


def biome_map(temperature_map, moisture_map):
    """Elementwise `biome_of` over the two maps → object array of strings."""
    t = np.asarray(temperature_map)
    m_ = np.asarray(moisture_map)
    out = np.empty(t.shape, dtype=object)
    for idx in np.ndindex(t.shape):
        out[idx] = biome_of(t[idx], m_[idx])
    return out


def forest_density(biomes, seed):
    """Forest density ∈ [0,1] from biome and noise (SPEC 7.4)."""
    is_forest = np.asarray(biomes) == "forest"
    noise = fbm(np.shape(biomes), seed=seed + 2, octaves=2)
    dens = np.where(is_forest, 0.6 + 0.3 * noise, 0.1 + 0.05 * noise)
    return np.clip(dens, 0.0, 1.0)
