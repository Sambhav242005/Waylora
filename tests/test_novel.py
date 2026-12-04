"""Novel ingestion + grounded narration checks (Phase 4 prep)."""

from stw.story.bible import PlaceFact, SourceRef, StoryBible, merge_by_name
from stw.story.narrate import narrate_bible, narrate_world
from stw.story.novel import chunk_novel


def test_chunk_novel_splits_on_chapters_with_line_provenance():
    text = "Chapter 1\nAlpha\nBeta\n\nChapter 2\nGamma\n"
    chunks = chunk_novel(text, max_chars=1000)
    assert len(chunks) == 2
    assert chunks[0]["start_line"] == 1 and "Alpha" in chunks[0]["text"]
    assert chunks[1]["start_line"] == 5 and "Gamma" in chunks[1]["text"]


def test_chunk_novel_is_deterministic_and_bounded():
    text = "line of text\n" * 1000
    a = chunk_novel(text, max_chars=300, overlap=50)
    b = chunk_novel(text, max_chars=300, overlap=50)
    assert a == b and len(a) > 1
    assert all(len(c["text"]) <= 350 for c in a)


def test_merge_facts_by_name():
    src = SourceRef(chunk_id=0, start_line=1, quote="Ashford stood by the river.")
    facts = [
        PlaceFact(name="Ashford", kind="city", source=src),
        PlaceFact(name="ashford", kind="village", source=src),
    ]
    assert [f.name for f in merge_by_name(facts)] == ["Ashford"]


def test_narration_is_grounded_in_facts_and_explanations():
    src = SourceRef(chunk_id=0, start_line=1, quote="Ashford stood by the river.")
    bible = StoryBible(title="The Blackmarsh", places=[PlaceFact(name="Ashford", kind="city", source=src)])
    text = narrate_bible(bible)
    assert "The Blackmarsh" in text and "Ashford" in text

    rec = {
        "origin": "Ashford", "destination": "Greywater", "length_km": 12.0,
        "detour_ratio": 1.4,
        "risk_exposure": {"safest": 0.5, "shortest": 2.0},
        "divergences": [{"decisive_terms": {"hazard": 0.6}}],
    }
    world_text = narrate_world([rec], sites=[{"name": "Ashford"}])
    assert "avoids hazard" in world_text and "Exposure" in world_text
