"""Deterministic 2D noise (own FBM, per PLAN Phase 1: "or own FBM").

Fields must be reproducible run-to-run: same seed → same world (SPEC 3.4),
so we use seeded numpy generators rather than OS entropy.
"""

import numpy as np
from scipy.ndimage import gaussian_filter


def fbm(shape, seed, octaves=6, lacunarity=2.0, gain=0.35, base_sigma=None):
    """Fractal Brownian motion (SPEC 7.1).

    Sum of `gain**i` × smooth white noise per octave; sigma shrinks by
    `lacunarity` per octave but never below 1 cell, otherwise fine octaves
    become raw per-cell speckle and sea level cuts a salt-and-pepper coast.
    Default `base_sigma` = 4% of the grid (min 2 cells), a (default)
    calibration target (SPEC 1 reading rule).
    """
    shape = tuple(shape)
    if base_sigma is None:
        base_sigma = max(2.0, 0.04 * min(shape))
    total = np.zeros(shape)
    amplitude = 1.0
    sigma = float(base_sigma)
    for i in range(octaves):
        rng = np.random.default_rng(int(seed) + i)
        w = rng.uniform(-1.0, 1.0, size=shape)
        w = gaussian_filter(w, sigma=max(1.0, sigma))
        total += amplitude * w
        amplitude *= gain
        sigma /= lacunarity
    return total
