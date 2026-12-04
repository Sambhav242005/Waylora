"""Prose grounding report checks."""

from stw.story.bible import PlaceFact, SourceRef, StoryBible
from stw.story.grounding import check_prose


def test_flags_unknown_names_but_not_known_facts():
    src = SourceRef(chunk_id=0, start_line=1, quote="Ashford was a walled town")
    bible = StoryBible(title="t", places=[PlaceFact(name="Ashford", source=src)])
    report = check_prose("Ashford stood by the river. Zandra hid in the reeds.", bible)
    assert "Ashford" not in report["unknown"]
    assert report["unknown"]["Zandra"] == 1
    assert report["sentences"] == 2
