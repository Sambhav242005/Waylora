"""LLM eval harness: cases → run → score → report (SPEC 6.5, S5).

Measures what matters for this project: schema-valid extraction, quote
grounding, fact recall, noise, and latency. Pure scoring is offline-testable;
`run_case` calls the real pipeline through the cached client.
"""

import time
from dataclasses import asdict, dataclass, field

from stw.story.extract import build_bible


@dataclass
class EvalCase:
    case_id: str
    text: str
    expected_places: list[str] = field(default_factory=list)
    expected_characters: list[str] = field(default_factory=list)
    expected_hazards: list[str] = field(default_factory=list)
    min_events: int = 0


@dataclass
class EvalResult:
    case_id: str
    model: str
    seconds: float
    places: list[str]
    characters: list[str]
    hazards: list[str]
    events: int
    quests: int
    grounded: float
    place_recall: float
    character_recall: float
    hazard_recall: float
    noise: int
    facts: int
    verify: bool = True

    def as_dict(self):
        return asdict(self)


def _names(facts):
    return [f.name for f in facts]


def _recall(expected, found):
    if not expected:
        return 1.0
    e = [x.casefold() for x in expected]
    f = [x.casefold() for x in found]
    return sum(any(x in y or y in x for y in f) for x in e) / len(e)


def score_case(case, bible, model, seconds, verify=True):
    """Score one extraction run against expected facts."""
    sources = []
    for group in (bible.places, bible.characters, bible.factions,
                  bible.hazards, bible.events, bible.quests):
        sources.extend(group)
    grounded = (
        sum(bool(f.source.quote and f.source.quote.casefold() in case.text.casefold())
            for f in sources) / len(sources) if sources else 0.0
    )
    places, chars, hazards = (_names(bible.places), _names(bible.characters),
                              _names(bible.hazards))
    expected_all = case.expected_places + case.expected_characters + case.expected_hazards
    noise = sum(
        1 for name in places + chars + hazards
        if not any(e.casefold() in name.casefold() or name.casefold() in e.casefold()
                   for e in expected_all)
    )
    return EvalResult(
        case_id=case.case_id, model=model, seconds=round(seconds, 2),
        places=places, characters=chars, hazards=hazards,
        events=len(bible.events), quests=len(bible.quests),
        grounded=round(grounded, 3),
        place_recall=round(_recall(case.expected_places, places), 3),
        character_recall=round(_recall(case.expected_characters, chars), 3),
        hazard_recall=round(_recall(case.expected_hazards, hazards), 3),
        noise=noise, facts=len(sources), verify=verify,
    )


def run_case(case, model, cache_dir=None, seed=0, verify=True):
    """Run the real extraction pipeline on a single-passage case."""
    chunk = {"id": 0, "start_line": 1, "end_line": len(case.text.splitlines()),
             "text": case.text}
    t = time.time()
    bible = build_bible([chunk], title=case.case_id, model=model,
                        cache_dir=cache_dir, seed=seed, verify=verify)
    return score_case(case, bible, model, time.time() - t, verify=verify)
