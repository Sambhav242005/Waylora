"""Exercise the local director without requiring a running Ollama server."""

import json
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from stw.core.audit import file_sha256
from stw.fmg import forecast
from stw.llm.client import LLMCallError


CONDITIONS = {
    "title": "Alder Reach", "story": "The northern slopes are soaked.", "seed": 31821,
    "hour": 16, "seal": "storm", "floodedRoads": 5, "shards": 3, "dominant": "Magic",
    "lastHazard": "wildfire",
}
RESULT = {"weather": "storm", "hazard": "landslide", "reason": "The broken seal brings rain to the slopes."}


def mock_ollama(monkeypatch, result):
    calls = []

    def chat(**kwargs):
        calls.append(kwargs)
        if isinstance(result, Exception):
            raise result
        return SimpleNamespace(message=SimpleNamespace(content=json.dumps(result)))

    def local_client(host, timeout):
        assert host == "http://127.0.0.1:11434"
        assert 0 < timeout < 18
        return SimpleNamespace(chat=chat)

    monkeypatch.setattr(forecast, "Client", local_client)
    return calls


def test_director_receives_the_story_and_decisions_and_records_a_verified_forecast(tmp_path, monkeypatch):
    calls = mock_ollama(monkeypatch, RESULT)
    assert forecast.forecast_world(CONDITIONS, tmp_path) == RESULT
    assert len(calls) == 1
    call = calls[0]
    assert json.loads(call["messages"][-1]["content"]) == CONDITIONS
    assert forecast.SEAL_EFFECT["storm"] in call["messages"][0]["content"]
    assert forecast.SEAL_EFFECT["crown"] not in call["messages"][0]["content"]
    assert set(call["format"]["properties"]) == {"weather", "hazard", "reason"}
    assert call["format"]["additionalProperties"] is False
    directory, = tmp_path.iterdir()
    assert json.loads((directory / "llm_calls.jsonl").read_bytes())["attempts"] == 1
    decision = json.loads((directory / "decisions.jsonl").read_bytes())
    assert decision["reason"] == RESULT["reason"]
    assert set(decision["alternatives_rejected"]) == {"seasonal", "dry", "wildfire"}
    output = directory / "forecast.json"
    assert json.loads(output.read_bytes()) == RESULT
    assert json.loads((directory / "hashes.json").read_bytes()) == {output.name: file_sha256(output)}
    forecast.forecast_world(CONDITIONS, tmp_path)
    forecast.forecast_world({**CONDITIONS, "hour": 32, "story": ""}, tmp_path)
    assert calls[0]["options"]["seed"] == calls[1]["options"]["seed"] != calls[2]["options"]["seed"]


@pytest.mark.parametrize("update", [
    {"story": "x" * 1801}, {"title": ""}, {"seed": -1}, {"seed": True}, {"hour": 17},
    {"seal": "broken"}, {"floodedRoads": -1}, {"shards": "1"}, {"dominant": "Fire"},
    {"lastHazard": "wind"}, {"coords": [1, 1]},
])
def test_bad_world_state_never_reaches_the_director(update, tmp_path, monkeypatch):
    calls = mock_ollama(monkeypatch, RESULT)
    with pytest.raises(ValidationError):
        forecast.forecast_world({**CONDITIONS, **update}, tmp_path)
    assert not calls and not list(tmp_path.iterdir())


@pytest.mark.parametrize("update", [
    {"weather": "extreme"}, {"hazard": "tornado"}, {"reason": "  "}, {"reason": "<b>Rain</b>"},
    {"reason": "a" * 161}, {"coordinates": [2, 3]}, {"reason": "two\nlines"},
])
def test_untrusted_forecasts_cannot_change_the_world(update, tmp_path, monkeypatch):
    calls = mock_ollama(monkeypatch, {**RESULT, **update})
    with pytest.raises(LLMCallError):
        forecast.forecast_world(CONDITIONS, tmp_path)
    assert len(calls) == 1
    directory, = tmp_path.iterdir()
    assert not (directory / "forecast.json").exists()
    assert json.loads((directory / "decisions.jsonl").read_bytes())["error"] == "LLMCallError"


def test_offline_ollama_reports_failure_without_a_fabricated_forecast(tmp_path, monkeypatch):
    mock_ollama(monkeypatch, ConnectionError("offline"))
    with pytest.raises(ConnectionError):
        forecast.forecast_world(CONDITIONS, tmp_path)
    directory, = tmp_path.iterdir()
    assert json.loads((directory / "decisions.jsonl").read_bytes())["error"] == "ConnectionError"
    assert not (directory / "forecast.json").exists()


def test_explicit_climate_is_a_prompt_cue_and_the_seal_takes_precedence():
    current = forecast.Conditions.model_validate({**CONDITIONS, "seal": "sealed", "story": "Wet highlands."})
    assert "seasonal rainfall" in forecast.local_conditions(current)
    assert "wildfire" in forecast.local_conditions(current.model_copy(update={"story": "Dry woods."}))
    assert forecast.local_conditions(current.model_copy(update={"seal": "crown"})) == forecast.SEAL_EFFECT["crown"]
    for ambiguous in ("A wet winter and dry summer.", "No heavy rain."):
        assert forecast.local_conditions(current.model_copy(update={"story": ambiguous})) == forecast.SEAL_EFFECT["sealed"]
