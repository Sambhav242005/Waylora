from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from stw.fmg import legends


LORE = {
    "patron": "Pia", "guild": "The Ember & Frost Keepers", "relic": "The River Star",
    "proverb": "The thaw makes neighbours of strangers.", "mystery": "counterfeit",
}


BARGAIN = {"danger": "The spring floods.", "price": "the old willow grove"}


def design(root, run="first"):
    (root / run).mkdir()
    return {"run": run, "title": "A cold coast", "source": "model", "seed": 145,
            "blueprint": {"primary": "winter"}, "direction": {"dominant": "Magic"}}


@pytest.mark.parametrize("change", [
    {"x": 1}, {"guild": "<script>"}, {"proverb": "A line\nwith a control"},
    {"patron": "P" * 25}, {"mystery": "anything"}, {"relic": "The "},
])
def test_lore_is_bounded_text_and_symbols_only(change):
    with pytest.raises(ValidationError):
        legends.Lore.model_validate({**LORE, **change})


def test_lore_cached_separately_from_map_and_scoped_to_prompt(tmp_path, monkeypatch):
    calls = []

    def ask(schema, system, text, **kwargs):
        assert kwargs["seed"] == 145
        calls.append((schema, text))
        return schema(**(LORE if schema is legends.Lore else BARGAIN)), {}

    monkeypatch.setattr(legends, "ask", ask)
    initial = design(tmp_path)
    with_lore = legends.with_lore(initial, "A snowy road", tmp_path, 40)
    assert "lore" not in initial
    assert with_lore["lore"]["guild"] == "Ember & Frost Keepers"
    assert with_lore["lore"]["proverb"].startswith("The thaw")
    cached = legends.with_lore(design(tmp_path, "second"), "A snowy road", tmp_path, 0)
    assert cached["lore"] == with_lore["lore"]
    assert (tmp_path / "second" / "lore.json").is_file()
    assert with_lore["lore"]["bargain"] == {"danger": "the spring floods", "price": "the old willow grove"}
    assert [schema for schema, _ in calls] == [legends.Lore, legends.Bargain]
    assert all("A snowy road" in text for _, text in calls)
    legends.with_lore(design(tmp_path, "third"), "The quiet hills", tmp_path, 30)
    assert len(calls) == 4


def test_missing_or_invalid_model_keeps_the_entire_visual_design(tmp_path, monkeypatch):
    original = design(tmp_path)
    calls = []

    def chat(**kwargs):
        calls.append(kwargs)
        return SimpleNamespace(message=SimpleNamespace(content='{"invalid":true}'))

    monkeypatch.setattr(legends, "Client", lambda **_: SimpleNamespace(chat=chat))
    assert legends.with_lore(original, "A snowy road", tmp_path, 0) == original
    offline = {**original, "source": "offline"}
    assert legends.with_lore(offline, "A snowy road", tmp_path, 30) == offline
    assert not calls
    assert legends.with_lore(original, "A snowy road", tmp_path, 30) == original
    assert len(calls) == 1
    assert not (tmp_path / "lore_cache").exists()
    assert "LLMCallError" in (tmp_path / "first" / "decisions.jsonl").read_text()

    def unavailable(**_):
        raise ConnectionError

    monkeypatch.setattr(legends, "Client", unavailable)
    assert legends.with_lore(original, "Anything", tmp_path, 30) == original


@pytest.mark.parametrize("change", [
    {"price": "<b>the forest</b>"}, {"danger": "shadows\nby night"}, {"price": "the spring floods"},
    {"danger": "x" * 61}, {"price": "a"}, {"choice": 1}, {"danger": "salt; fire"}, {"danger": "..."}
])
def test_bargain_accepts_only_two_short_phrases(change):
    with pytest.raises(ValidationError):
        legends.Bargain.model_validate({**BARGAIN, **change})


def test_optional_bargain_failure_does_not_discard_the_cast(tmp_path, monkeypatch):
    calls = []

    def ask(schema, system, text, **kwargs):
        calls.append(schema)
        if schema is legends.Bargain:
            raise legends.LLMCallError("invalid bargain")
        return schema(**LORE), {}

    monkeypatch.setattr(legends, "ask", ask)
    value = legends.with_lore(design(tmp_path), "River market", tmp_path, 35)
    assert calls == [legends.Lore, legends.Bargain]
    assert value["lore"]["patron"] == "Pia"
    assert "bargain" not in value["lore"]
    loaded = legends.with_lore(design(tmp_path, "second"), "River market", tmp_path, 0)
    assert value["lore"] == loaded["lore"]
    assert len(calls) == 2


def test_lore_and_finale_share_the_deadline(tmp_path, monkeypatch):
    now = [10]

    def ask(schema, system, text, **kwargs):
        assert schema is legends.Lore
        now[0] += 5
        return schema(**LORE), {}

    monkeypatch.setattr(legends, "ask", ask)
    monkeypatch.setattr(legends, "time", SimpleNamespace(monotonic=lambda: now[0]))
    value = legends.with_lore(design(tmp_path), "Floodplain", tmp_path, 6)
    assert value["lore"]["patron"] == "Pia"
    assert "bargain" not in value["lore"]
