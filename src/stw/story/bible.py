"""Story Bible + plot/quest fact models (Phase 4 prep).

Facts are bounded and carry a SourceRef back to the novel passage they came
from. This is the bridge from "full plot adaptation" to a WorldSpec: the
LLM extracts these facts, a human reviews them, then code compiles the
WorldSpec the rest of the pipeline already consumes.
"""

from typing import Literal

from pydantic import BaseModel, Field


class SourceRef(BaseModel):
    chunk_id: int
    start_line: int
    quote: str = Field(max_length=300)


class CharacterFact(BaseModel):
    name: str = Field(max_length=60)
    role: str = Field("", max_length=80)
    traits: list[str] = Field(default_factory=list, max_length=12)
    goals: list[str] = Field(default_factory=list, max_length=8)
    source: SourceRef


class FactionFact(BaseModel):
    name: str = Field(max_length=60)
    goal: str = Field("", max_length=200)
    allies: list[str] = Field(default_factory=list, max_length=12)
    enemies: list[str] = Field(default_factory=list, max_length=12)
    source: SourceRef


class PlaceFact(BaseModel):
    name: str = Field(max_length=60)
    kind: Literal["city", "village", "region", "landmark", "ruin"] = "region"
    description: str = Field("", max_length=300)
    source: SourceRef


class HazardFact(BaseModel):
    name: str = Field(max_length=60)
    kind: Literal["bandits", "wolves", "flood", "haunted", "plague", "war_band"] = "bandits"
    severity: float = Field(0.5, ge=0.0, le=1.0)
    source: SourceRef


class PlotEvent(BaseModel):
    """One node of the plot graph, with causal links to other events."""
    event_id: str = Field(max_length=40)
    summary: str = Field(max_length=400)
    characters: list[str] = Field(default_factory=list, max_length=12)
    location: str = Field("", max_length=60)
    prerequisites: list[str] = Field(default_factory=list, max_length=8)
    consequences: list[str] = Field(default_factory=list, max_length=8)
    source: SourceRef


class QuestHook(BaseModel):
    title: str = Field(max_length=80)
    description: str = Field(max_length=400)
    involved: list[str] = Field(default_factory=list, max_length=12)
    event_id: str = Field("", max_length=40)
    source: SourceRef


class StoryBible(BaseModel):
    """Aggregated facts extracted from a novel; ready for human review."""
    title: str = Field(max_length=100)
    characters: list[CharacterFact] = Field(default_factory=list)
    factions: list[FactionFact] = Field(default_factory=list)
    places: list[PlaceFact] = Field(default_factory=list)
    hazards: list[HazardFact] = Field(default_factory=list)
    events: list[PlotEvent] = Field(default_factory=list)
    quests: list[QuestHook] = Field(default_factory=list)


def merge_by_name(facts):
    """Deduplicate facts by casefolded name, keeping the first occurrence."""
    out, seen = [], set()
    for fact in facts:
        key = fact.name.casefold()
        if key not in seen:
            seen.add(key)
            out.append(fact)
    return out
