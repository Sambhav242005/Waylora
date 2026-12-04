"""Hand-written WorldSpec for the demo world (Phase 4 story slice).

Everything here is symbolic: names, roles, compass anchors, severities and
bounded scores. Code turns these into geometry (SPEC 5.1–5.3).
"""

from stw.core.schemas import Hazard, Region, Settlement, TerrainKnobs, WorldSpec


def example_worldspec():
    return WorldSpec(
        title="The Blackmarsh",
        setting="fantasy_medieval",
        terrain=TerrainKnobs(land_fraction=0.62, roughness=0.5, scale=1.0, river_density=0.5),
        regions=[
            Region(name="The Spine", kind="mountains", anchor="N", radius_frac=0.22, strength=0.9),
            Region(name="Elderwood", kind="forest", anchor="W", radius_frac=0.20, strength=0.8),
            Region(name="Blackmarsh", kind="marsh", anchor="S", radius_frac=0.20, strength=0.95),
            Region(name="The Wastes", kind="badlands", anchor="SE", radius_frac=0.16, strength=0.7),
        ],
        settlements=[
            Settlement(name="Ashford", role="market_town", size="town", prefers="river"),
            Settlement(name="Greywater", role="port", size="city", prefers="coast"),
            Settlement(name="Stonewatch", role="fort", size="village", prefers="hills"),
            Settlement(name="Fenstead", role="farming_village", size="village", prefers="plains"),
        ],
        hazards=[
            Hazard(name="Bandit Lands", kind="bandits", anchor="S", radius_frac=0.16, severity=0.85),
            Hazard(name="Wolf Country", kind="wolves", anchor="W", radius_frac=0.13, severity=0.45),
        ],
        safety_preference=0.6,
    )
