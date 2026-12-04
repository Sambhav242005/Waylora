"""Novel → Story Bible → WorldSpec using the local Ollama model (SPEC 6).

Schemas are deliberately shallow: small models handle short enums and bounded
numbers better than deep nested JSON (RESEARCH §E). Code keeps ownership of
geometry — the model only fills in symbolic facts and bounded knobs.
"""

from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from stw.core.schemas import Anchor, Hazard, Region, Settlement, TerrainKnobs, WorldSpec
from stw.llm.client import ask, write_call_log
from stw.llm.config import CONTEXT_TOKENS
from stw.llm.context import compact_context
from stw.memory.store import FactStore, add_bible_part
from stw.story.bible import (
    CharacterFact, FactionFact, HazardFact, PlaceFact, PlotEvent, QuestHook,
    SourceRef, StoryBible, merge_by_name,
)

_SYSTEM_FACTS = (
    "You extract facts from a light-novel passage for a world generator. "
    "Only use facts stated in the passage; do not invent. Return JSON matching "
    "the schema. 'quote' must be a short exact phrase from the passage."
)

_ANCHORS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW", "CENTER"]


class CharacterExtract(BaseModel):
    name: str = Field(max_length=60)
    role: str = Field("", max_length=80)
    traits: list[str] = Field(default_factory=list, max_length=8)
    goals: list[str] = Field(default_factory=list, max_length=6)
    quote: str = Field("", max_length=200)


class FactionExtract(BaseModel):
    name: str = Field(max_length=60)
    goal: str = Field("", max_length=200)
    allies: list[str] = Field(default_factory=list, max_length=8)
    enemies: list[str] = Field(default_factory=list, max_length=8)
    quote: str = Field("", max_length=200)


class PlaceExtract(BaseModel):
    name: str = Field(max_length=60)
    kind: Literal["city", "village", "region", "landmark", "ruin"] = "region"
    description: str = Field("", max_length=300)
    quote: str = Field("", max_length=200)


class HazardExtract(BaseModel):
    name: str = Field(max_length=60)
    kind: Literal["bandits", "wolves", "flood", "haunted", "plague", "war_band"] = "bandits"
    severity: float = Field(0.5, ge=0.0, le=1.0)
    quote: str = Field("", max_length=200)


class EventExtract(BaseModel):
    event_id: str = Field(max_length=40)
    summary: str = Field(max_length=400)
    characters: list[str] = Field(default_factory=list, max_length=8)
    location: str = Field("", max_length=60)
    prerequisites: list[str] = Field(default_factory=list, max_length=6)
    consequences: list[str] = Field(default_factory=list, max_length=6)
    quote: str = Field("", max_length=200)


class QuestExtract(BaseModel):
    title: str = Field(max_length=80)
    description: str = Field(max_length=400)
    involved: list[str] = Field(default_factory=list, max_length=8)
    event_id: str = Field("", max_length=40)
    quote: str = Field("", max_length=200)


class ExtractedFacts(BaseModel):
    characters: list[CharacterExtract] = Field(default_factory=list, max_length=8)
    factions: list[FactionExtract] = Field(default_factory=list, max_length=8)
    places: list[PlaceExtract] = Field(default_factory=list, max_length=8)
    hazards: list[HazardExtract] = Field(default_factory=list, max_length=6)
    events: list[EventExtract] = Field(default_factory=list, max_length=6)
    quests: list[QuestExtract] = Field(default_factory=list, max_length=6)


class TerrainDraft(BaseModel):
    land_fraction: float = Field(0.6, ge=0.3, le=0.8)
    roughness: float = Field(0.5, ge=0.1, le=0.9)
    scale: float = Field(1.0, ge=0.5, le=2.0)
    river_density: float = Field(0.5, ge=0.1, le=1.0)


class RegionDraft(BaseModel):
    name: str = Field(max_length=40)
    kind: Literal["mountains", "marsh", "forest", "plains", "desert", "coast", "badlands"]
    anchor: Anchor
    strength: float = Field(0.7, ge=0.0, le=1.0)


class WorldSpecDraft(BaseModel):
    title: str = Field(max_length=60)
    setting: Literal["fantasy_medieval", "low_fantasy", "modern"] = "fantasy_medieval"
    terrain: TerrainDraft = Field(default_factory=TerrainDraft)
    regions: list[RegionDraft] = Field(default_factory=list, max_length=8)
    safety_preference: float = Field(0.6, ge=0.0, le=1.0)


class CharacterList(BaseModel):
    items: list[CharacterExtract] = Field(default_factory=list, max_length=8)


class FactionList(BaseModel):
    items: list[FactionExtract] = Field(default_factory=list, max_length=8)


class PlaceList(BaseModel):
    items: list[PlaceExtract] = Field(default_factory=list, max_length=8)


class HazardList(BaseModel):
    items: list[HazardExtract] = Field(default_factory=list, max_length=6)


class EventList(BaseModel):
    items: list[EventExtract] = Field(default_factory=list, max_length=6)


class QuestList(BaseModel):
    items: list[QuestExtract] = Field(default_factory=list, max_length=6)


def default_draft(title="Untitled World"):
    return WorldSpecDraft(title=title)


_TYPE_PROMPTS = {
    "characters": "List every named PERSON mentioned (a personal name such as Rhea or Lira, not a place or object).",
    "factions": "List every GROUP, company, clan or organisation mentioned.",
    "places": "List every PLACE mentioned (town, village, region, ruin).",
    "hazards": "List every DANGER or threat mentioned (bandits, wolves, flood, curse).",
    "events": "List every EVENT or important action that happens in the passage.",
    "quests": "List every TASK, mission or goal that a character pursues.",
}
_TYPE_SCHEMAS = {
    "characters": CharacterList, "factions": FactionList, "places": PlaceList,
    "hazards": HazardList, "events": EventList, "quests": QuestList,
}
_FACT_CLASSES = {
    "characters": CharacterFact, "factions": FactionFact, "places": PlaceFact,
    "hazards": HazardFact, "events": PlotEvent, "quests": QuestHook,
}


def _item_key(kind, item):
    """Identity field differs by fact type."""
    return getattr(item, "event_id" if kind == "events" else
                   "title" if kind == "quests" else "name")


_PROMPT_ARTIFACTS = (
    "verification", "known facts", "passage", "return json", "items=[]",
    "danger or threat mentioned", "use only", "exact quote", "each item",
)


def _to_facts(kind, items, chunk):
    """Convert extracted items to facts, dropping prompt echoes and bad quotes."""
    facts, dropped = [], 0
    body = chunk["text"].casefold()
    for item in items:
        name = _item_key(kind, item).strip()
        if not name or any(p in name.casefold() for p in _PROMPT_ARTIFACTS):
            dropped += 1
            continue
        quote = item.quote.strip()[:200]
        if quote and quote.casefold() not in body:
            dropped += 1
            continue
        source = SourceRef(chunk_id=chunk["id"], start_line=chunk["start_line"], quote=quote)
        facts.append(_FACT_CLASSES[kind](**item.model_dump(exclude={"quote"}), source=source))
    return facts, dropped


def _extract_type(kind, chunk, model, cache_dir, client, seed, verify=True, exclude=(),
                  parts=None, prior_bible=None, memory=None):
    """One focused call per type with an adaptive, budgeted context window."""
    from stw.llm.verify import verification_feedback
    schema = _TYPE_SCHEMAS[kind]
    system = (_TYPE_PROMPTS[kind] + " Use only the passage. Return JSON with an 'items' array; "
              "each item needs a short EXACT quote copied from the PASSAGE, never from KNOWN FACTS. "
              "If none, items=[]")
    context_text, ctx_stats = compact_context(kind, prior_bible=prior_bible, parts=parts,
                                              text=chunk["text"], memory=memory)
    if context_text:
        system += "\n" + context_text  # relevant facts at the prompt's front edge
    max_chars = min(6000, max(1000, (CONTEXT_TOKENS - ctx_stats["est_tokens"] - 2500) * 4))
    user = (f"PASSAGE (chunk {chunk['id']}, lines {chunk['start_line']}-{chunk['end_line']}):\n"
            + chunk["text"][:max_chars])
    result, log = ask(schema, system, user, model=model, seed=seed,
                      cache_dir=cache_dir, client=client, fallback=schema())
    log["context"] = ctx_stats
    if cache_dir:
        write_call_log(Path(cache_dir) / "llm_calls.jsonl", log, system, user)
    items = list(result.items)

    if verify:
        _, dropped = _to_facts(kind, items, chunk)
        feedback = verification_feedback(kind, chunk["text"], [_item_key(kind, i) for i in items],
                                         dropped, exclude=exclude)
        if feedback:
            system2 = (system + "\nVERIFICATION: " + feedback +
                       "\nReturn a corrected full list; include only facts present in the passage.")
            user2 = (user + "\nYour previous JSON: " + result.model_dump_json()[:2000] +
                     "\nReturn corrected JSON only.")
            refined, log2 = ask(schema, system2, user2, model=model, seed=seed,
                                cache_dir=cache_dir, client=client, fallback=schema())
            if cache_dir:
                write_call_log(Path(cache_dir) / "llm_calls.jsonl", log2, system2, user2)
            merged = {_item_key(kind, i).casefold(): i for i in items}
            merged.update({_item_key(kind, i).casefold(): i for i in refined.items})
            items = list(merged.values())
    facts, _ = _to_facts(kind, items, chunk)
    return facts


def extract_chunk(chunk, model, cache_dir=None, client=None, seed=0, verify=True,
                  prior_bible=None, store=None):
    """Extract all fact types with only task-relevant prior facts in context."""
    parts = {}
    for kind in ("places", "characters", "factions", "hazards", "events", "quests"):
        exclude = [p.name for p in parts.get("places", [])] if kind == "characters" else []
        parts[kind] = _extract_type(kind, chunk, model, cache_dir, client, seed,
                                    verify=verify, exclude=exclude, parts=parts,
                                    prior_bible=prior_bible, memory=store)
    # Code-side noise filter: a place is not a character; obvious group names
    # (Company, Wardens, Guild...) are not people or places. Faction extraction
    # is itself noisy, so we do NOT treat every faction name as authoritative.
    group_words = ("company", "wardens", "guild", "clan", "faction", "order",
                   "council", "army", "tribe", "band")
    is_group = lambda n: any(w in n.casefold() for w in group_words)
    place_names = {p.name.casefold() for p in parts["places"]}
    parts["characters"] = [c for c in parts["characters"]
                           if c.name.casefold() not in place_names and not is_group(c.name)]
    parts["places"] = [p for p in parts["places"] if not is_group(p.name)]
    return StoryBible(title=f"chunk {chunk['id']}", **parts)


def build_bible(chunks, title, model, cache_dir=None, client=None, max_chunks=None,
                seed=0, verify=True, prior_bible=None, store=None):
    """Extract and merge facts across chunks."""
    from pathlib import Path
    store = store or FactStore()
    bible = prior_bible or StoryBible(title=title)
    for chunk in (chunks[:max_chunks] if max_chunks else chunks):
        part = extract_chunk(chunk, model, cache_dir=cache_dir, client=client,
                             seed=seed, verify=verify, prior_bible=bible, store=store)
        add_bible_part(store, part)
        bible.characters = merge_by_name(bible.characters + part.characters)
        bible.factions = merge_by_name(bible.factions + part.factions)
        bible.places = merge_by_name(bible.places + part.places)
        bible.hazards = merge_by_name(bible.hazards + part.hazards)
        seen_events = {e.event_id for e in bible.events}
        bible.events += [e for e in part.events if e.event_id not in seen_events]
        seen_quests = {q.title.casefold() for q in bible.quests}
        bible.quests += [q for q in part.quests if q.title.casefold() not in seen_quests]
    return bible


_SYSTEM_DRAFT = (
    "You turn novel facts into a bounded world design. Use only names and kinds "
    "from the facts. Output JSON matching the schema; no prose. Anchors are "
    "compass cells N, NE, E, SE, S, SW, W, NW, CENTER."
)


def compile_worldspec(draft, bible):
    """Code builds geometry-facing WorldSpec from the model's symbolic draft."""
    settlements = []
    for i, place in enumerate([p for p in bible.places if p.kind in ("city", "village")][:20]):
        size = "city" if place.kind == "city" else "village"
        text = f"{place.name} {place.description}".lower()
        role = "port" if "port" in text or "harbor" in text else (
            "fort" if "fort" in text or "castle" in text else (
                "market_town" if size == "city" else "farming_village"))
        settlements.append(Settlement(name=place.name[:40], role=role, size=size, prefers="any"))
    if len(settlements) < 3:
        for name in ("Ashford", "Greywater", "Fenstead"):
            if len(settlements) >= 3:
                break
            settlements.append(Settlement(name=name, role="market_town", size="town", prefers="any"))
    hazards = [
        Hazard(name=h.name[:40], kind=h.kind, severity=h.severity,
               anchor=_ANCHORS[i % len(_ANCHORS)], radius_frac=0.12)
        for i, h in enumerate(bible.hazards[:8])
    ]
    regions = [Region(name=r.name[:40], kind=r.kind, anchor=r.anchor,
                      radius_frac=0.18, strength=r.strength) for r in draft.regions]
    return WorldSpec(
        title=draft.title[:60], setting=draft.setting,
        terrain=TerrainKnobs(**draft.terrain.model_dump()),
        regions=regions, settlements=settlements, hazards=hazards,
        safety_preference=draft.safety_preference,
    )


def bible_to_worldspec(bible, model, cache_dir=None, client=None, seed=0):
    """LLM supplies shallow knobs; code compiles the bounded WorldSpec."""
    facts = {
        "places": [{"name": p.name, "kind": p.kind, "description": p.description[:80]}
                   for p in bible.places[:12]],
        "hazards": [{"name": h.name, "kind": h.kind, "severity": h.severity}
                    for h in bible.hazards[:8]],
        "factions": [f.name for f in bible.factions[:8]],
        "events": [e.summary[:120] for e in bible.events[:8]],
    }
    import json
    from pathlib import Path
    user = f"Novel title: {bible.title}\nFacts:\n{json.dumps(facts, ensure_ascii=False)}"
    draft, log = ask(WorldSpecDraft, _SYSTEM_DRAFT, user, model=model, seed=seed,
                     cache_dir=cache_dir, client=client,
                     fallback=default_draft(bible.title))
    if cache_dir:
        write_call_log(Path(cache_dir) / "llm_calls.jsonl", log, _SYSTEM_DRAFT, user)
    return compile_worldspec(draft, bible)
