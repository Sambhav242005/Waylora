"""Symbolic compass anchors → cell coordinates (SPEC 5.3)."""

import numpy as np

from stw.core.seeds import stage_seed_from

ANCHOR_POS = {
    "N": (0.5, 0.12), "NE": (0.82, 0.12), "E": (0.88, 0.5), "SE": (0.82, 0.88),
    "S": (0.5, 0.88), "SW": (0.18, 0.88), "W": (0.12, 0.5), "NW": (0.18, 0.12),
    "CENTER": (0.5, 0.5),
}


def anchor_to_cell(anchor, shape, master_seed, name, jitter=True):
    """Compass cell centre + seeded jitter (±1/12 of world size).

    Returns (col, row). Deterministic for (master_seed, name).
    """
    u, v = ANCHOR_POS[anchor]
    seed = stage_seed_from(int(master_seed), f"anchor:{name}")
    rng = np.random.default_rng(seed)
    if jitter:
        u += rng.uniform(-1 / 12, 1 / 12)
        v += rng.uniform(-1 / 12, 1 / 12)
    col = int(np.clip(u * shape[1], 0, shape[1] - 1))
    row = int(np.clip(v * shape[0], 0, shape[0] - 1))
    return col, row
