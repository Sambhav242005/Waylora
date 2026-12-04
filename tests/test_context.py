"""Adaptive context layer checks (token budget + relevance)."""

from stw.llm.config import CONTEXT_TOKENS
from stw.llm.context import compact_context, estimate_tokens
from stw.story.bible import PlaceFact, SourceRef, StoryBible


def _place(name):
    return PlaceFact(name=name, source=SourceRef(chunk_id=0, start_line=1, quote="x"))


def test_estimate_tokens_is_conservative():
    assert estimate_tokens("abcd") == 1
    assert estimate_tokens("abcde") == 2


def test_context_selects_only_relevant_facts():
    bible = StoryBible(
        title="t",
        places=[_place("Ashford"), _place("Greywater")],
        hazards=[],
        quests=[],
    )
    text, stats = compact_context("characters", prior_bible=bible)
    assert "Ashford" in text and "Greywater" in text
    assert stats["included"] == 2 and stats["omitted"] == 0
    assert stats["est_tokens"] < CONTEXT_TOKENS


def test_context_respects_small_budget():
    bible = StoryBible(title="t", places=[_place(f"Town{i}") for i in range(20)])
    text, stats = compact_context("characters", prior_bible=bible,
                                  budget_tokens=30, reserve_tokens=0)
    assert stats["est_tokens"] <= 30
    assert stats["omitted"] > 0
    assert "Town0" in text
