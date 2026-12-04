"""Fact-memory store + alias recall checks."""

from stw.llm.context import compact_context
from stw.memory.store import FactStore
from stw.story.bible import PlaceFact, SourceRef


def _place(name):
    src = SourceRef(chunk_id=0, start_line=1, quote="a place")
    return PlaceFact(name=name, kind="region", source=src)


def test_store_recalls_by_alias_and_persists(tmp_path):
    store = FactStore(tmp_path / "facts.jsonl")
    fact = _place("The Blackmarsh")
    store.add(fact, "places", source=fact.source)
    found = store.recall("They crossed Blackmarsh at dawn", kinds=["places"])
    assert found and found[0]["name"] == "The Blackmarsh"
    reloaded = FactStore(tmp_path / "facts.jsonl")
    assert len(reloaded.facts) == 1


def test_compact_context_pulls_relevant_memory_fact():
    store = FactStore()
    fact = _place("The Blackmarsh")
    store.add(fact, "places", source=fact.source)
    text, stats = compact_context("characters", text="Blackmarsh again", memory=store)
    assert "Blackmarsh" in text
    assert stats["included"] == 1 and stats["est_tokens"] < 100


def test_unrelated_memory_is_not_recalled():
    store = FactStore()
    fact = _place("The Blackmarsh")
    store.add(fact, "places", source=fact.source)
    text, _ = compact_context("characters", text="A quiet village in the north", memory=store)
    assert "Blackmarsh" not in text
