import json
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from stw.fmg import generation


def model_draft():
    return {
        "title": "Ember March",
        "region": "mountains",
        "terrain": {"land_fraction": 0.7, "roughness": 0.8, "river_density": 0.4},
        "direction": {"layout": "citadel", "dominant": "Machines", "hazard": "wildfire", "threat": "high"},
    }


def test_model_controls_world_and_cache(monkeypatch, tmp_path):
    calls = []

    def chat(self, **kwargs):
        calls.append(kwargs)
        return SimpleNamespace(message=SimpleNamespace(content=json.dumps(model_draft())))

    monkeypatch.setattr(generation.Client, "chat", chat)
    design = generation.design_world("An empire of the iron sun.", 27, tmp_path)
    repeat = generation.design_world("An empire of the iron sun.", 27, tmp_path)
    assert len(calls) == 1 and calls[0]["options"]["seed"] == 27
    assert calls[0]["format"]["additionalProperties"] is False
    assert design["source"] == "model"
    assert design["direction"] == model_draft()["direction"]
    assert design["controls"]["template"] == "highIsland"
    assert design["run"] != repeat["run"]
    assert {**design, "run": repeat["run"]} == repeat
    assert json.loads((tmp_path / design["run"] / "design.json").read_text()) == design


def test_explicit_cues_repair_conflicting_direction():
    draft = generation.ExplorerDraft.model_validate(model_draft())
    controls, decision = generation.compile_recipe(
        draft, "Peaceful farming villages in a wet archipelago. Alchemists guard the hills after landslides."
    )
    assert controls["template"] == "archipelago"
    assert controls["precipitation"] >= 170
    assert decision["direction"] == {"layout": "hamlet", "dominant": "Alchemy", "hazard": "landslide", "threat": "low"}
    assert all(repair["reason"] for repair in decision["repairs"])
    assert draft.direction.dominant == "Machines"
    assert generation.explicit_choice(generation.STORY_CUES["dominant"], "Magic and machines") is None


@pytest.mark.parametrize("change", [
    {"direction": {**model_draft()["direction"], "dominant": "anything"}},
    {"direction": {**model_draft()["direction"], "coordinates": [13, 9]}},
    {"terrain": {**model_draft()["terrain"], "roughness": 1.1}},
    {"grid": [[1, 2]]},
])
def test_direction_schema_rejects_extra_or_unbounded_fields(change):
    with pytest.raises(ValidationError):
        generation.ExplorerDraft.model_validate({**model_draft(), **change})


@pytest.mark.parametrize("unavailable", [True, False])
def test_offline_is_explicit_and_does_not_poison_model_cache(monkeypatch, tmp_path, unavailable):
    def chat(self, **kwargs):
        if unavailable:
            raise ConnectionError("offline")
        return SimpleNamespace(message=SimpleNamespace(content='{"direction":"invalid"}'))

    monkeypatch.setattr(generation.Client, "chat", chat)
    story = "Call this world Dawn. Hostile monks patrol a dry fortress in the desert during wildfires."
    first = generation.design_world(story, 53, tmp_path)
    repeat = generation.design_world(story, 53, tmp_path)
    assert first["source"] == "offline" and first["title"] == "Dawn"
    assert first["controls"]["template"] == "taklamakan"
    assert first["direction"] == {"layout": "citadel", "dominant": "Aura", "hazard": "wildfire", "threat": "high"}
    assert first["direction"] == repeat["direction"]
    assert not (tmp_path / "design_cache").exists()
