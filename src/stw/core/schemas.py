"""Pydantic models for the WorldSpec (SPEC 5.2, abridged) plus RoadExplain
and SettlementLayout (SPEC 10.6 / SPEC 12).

Conventions (SPEC 5.1):
- Shallow schemas, short enums, bounded numbers (small models handle this
  better than deep nested JSON).
- Every numeric field has min and max; the validator clamps and logs repairs.
"""

from typing import Any, Literal

from pydantic import BaseModel, Field

Anchor = Literal["N", "NE", "E", "SE", "S", "SW", "W", "NW", "CENTER"]


class TerrainKnobs(BaseModel):
    land_fraction: float = Field(0.55, ge=0.30, le=0.80)
    roughness: float = Field(0.5, ge=0.1, le=0.9)  # noise persistence
    scale: float = Field(1.0, ge=0.5, le=2.0)  # base frequency multiplier
    river_density: float = Field(0.5, ge=0.1, le=1.0)


class Region(BaseModel):
    name: str = Field(max_length=40)
    kind: Literal["mountains", "marsh", "forest", "plains", "desert", "coast", "badlands"]
    anchor: Anchor
    radius_frac: float = Field(ge=0.05, le=0.30)
    strength: float = Field(ge=0.0, le=1.0)


class Settlement(BaseModel):
    name: str = Field(max_length=40)
    role: Literal["capital", "port", "market_town", "mining_village", "farming_village", "fort", "shrine"]
    size: Literal["village", "town", "city"]
    prefers: Literal["coast", "river", "hills", "plains", "any"] = "any"


class Hazard(BaseModel):
    name: str = Field(max_length=40)
    kind: Literal["bandits", "wolves", "flood", "haunted", "plague", "war_band"]
    anchor: Anchor
    radius_frac: float = Field(ge=0.03, le=0.25)
    severity: float = Field(ge=0.0, le=1.0)


class WorldSpec(BaseModel):
    title: str = Field(max_length=60)
    setting: Literal["fantasy_medieval", "low_fantasy", "modern"]
    terrain: TerrainKnobs
    regions: list[Region] = Field(max_length=8)
    settlements: list[Settlement] = Field(min_length=3, max_length=20)
    hazards: list[Hazard] = Field(max_length=8)
    safety_preference: float = Field(0.6, ge=0.0, le=1.0)  # maps to risk lambda


# --- Road network (SPEC 10.6) ----------------------------------------------


class RoadExposure(BaseModel):
    safest: float = Field(ge=0.0)
    shortest: float = Field(ge=0.0)


class RoadDivergence(BaseModel):
    segment: list[list[float]] = Field(default_factory=list)
    extra_km: float = Field(ge=0.0)
    decisive_terms: dict[str, float] = Field(default_factory=dict)
    note: str = ""


class RoadExplain(BaseModel):
    """Explanation record per road (SPEC 10.6)."""

    road_id: str = Field(max_length=40)
    origin: str = Field(max_length=40)
    destination: str = Field(max_length=40)
    road_class: str = Field(max_length=20, default="road")
    lam: float = Field(6.0, ge=0.0, le=10.0)
    length_km: float = Field(ge=0.0)
    euclid_km: float = Field(ge=0.0)
    detour_ratio: float = Field(ge=0.0)
    risk_exposure: RoadExposure
    divergences: list[RoadDivergence] = Field(default_factory=list)
    reuse_ratio: float = Field(0.0, ge=0.0, le=1.0)


# --- Settlement layouts (SPEC 12) ------------------------------------------


class Gate(BaseModel):
    id: str = Field(max_length=40)
    x: float
    y: float
    facing: float = Field(0.0, ge=0.0, le=360.0)


class Building(BaseModel):
    id: str = Field(max_length=40)
    footprint: list[tuple[float, float]]
    kind: Literal["house", "shop", "tavern", "smithy", "temple", "market", "warehouse", "guard"]
    entrance: tuple[float, float]


class SettlementLayout(BaseModel):
    settlement: str
    bounds: list[tuple[float, float]]
    streets: list[list[tuple[float, float]]]
    buildings: list[Building]
    gates: list[Gate]
    anchor: dict[str, Any]


class ShopProfile(BaseModel):
    """Shop/POI profile filled by the LLM (SPEC 12.1)."""

    name: str = Field(max_length=40)
    owner: str = Field(max_length=40)
    goods: list[str] = Field(max_length=6)
    price_tier: Literal["poor", "fair", "rich"]
    hours: str = Field(max_length=30)
    rumour: str = Field(max_length=140)
