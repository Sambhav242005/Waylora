"""Seed derivation (SPEC 3.1).

`stage_seed = int.from_bytes(sha256(f"{master_seed}:{stage_name}").digest()[:8], "big")`
Stages stay independent: adding a random call in one stage must not change
another stage's seed.
"""

import hashlib


def stage_seed_from(master_seed: int, stage_name: str) -> int:
    digest = hashlib.sha256(f"{master_seed}:{stage_name}".encode("utf-8")).digest()
    return int.from_bytes(digest[:8], "big")
