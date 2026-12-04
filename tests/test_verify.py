"""Verifier + correction-pass checks (K4 feedback loop)."""

from types import SimpleNamespace

from stw.llm.verify import candidate_names, danger_cues, verification_feedback
from stw.story.extract import _extract_type


TEXT = "Rhea sent scouts. Lira, a scribe of Ashford, wrote it down. Bandits hid there."


def _resp(content):
    return SimpleNamespace(message=SimpleNamespace(content=content))


def test_verifier_finds_candidates_and_cues():
    names = candidate_names(TEXT)
    assert "Rhea" in names and "Lira" in names
    assert "bandit" in danger_cues(TEXT)
    fb = verification_feedback("characters", TEXT, [], 0, exclude=["Ashford"])
    assert "Rhea" in fb and "Lira" in fb and "Ashford" not in fb


def test_correction_pass_uses_verifier_feedback():
    calls = []
    def fake(model, messages, format, options, think, **kwargs):
        calls.append((messages[0]["content"], messages[-1]["content"]))
        if len(calls) == 1:
            return _resp('{"items": []}')
        return _resp('{"items": [{"name": "Rhea", "quote": "Rhea sent scouts"}]}')
    facts = _extract_type("characters",
                          {"id": 0, "start_line": 1, "end_line": 1, "text": TEXT},
                          model="fake", cache_dir=None, client=fake, seed=0, verify=True)
    assert len(calls) == 2
    assert [f.name for f in facts] == ["Rhea"]
    assert "VERIFICATION" in calls[1][0]


def test_no_verify_means_single_call():
    calls = []
    def fake(model, messages, format, options, think, **kwargs):
        calls.append(1)
        return _resp('{"items": []}')
    _extract_type("characters",
                  {"id": 0, "start_line": 1, "end_line": 1, "text": TEXT},
                  model="fake", cache_dir=None, client=fake, seed=0, verify=False)
    assert len(calls) == 1
