"""Offline scoring checks for the LLM eval harness."""

from stw.llm.harness import EvalCase, score_case
from stw.story.bible import PlaceFact, SourceRef, StoryBible


def test_score_case_measures_grounding_recall_and_noise():
    text = "Ashford was a town. The Blackmarsh held bandits."
    case = EvalCase(
        case_id="c1", text=text,
        expected_places=["Ashford", "Blackmarsh"], expected_hazards=["bandits"],
    )
    src = SourceRef(chunk_id=0, start_line=1, quote="Ashford was a town")
    fake = SourceRef(chunk_id=0, start_line=1, quote="invented quote")
    bible = StoryBible(
        title="test",
        places=[PlaceFact(name="Ashford", source=src),
                PlaceFact(name="Nowhere", source=fake)],
    )
    result = score_case(case, bible, "test-model", 1.5)
    assert result.grounded == 0.5  # one of two quotes is in the text
    assert result.place_recall == 0.5  # Ashford found, Blackmarsh missed
    assert result.noise == 1  # "Nowhere" is unexpected
    assert result.seconds == 1.5
