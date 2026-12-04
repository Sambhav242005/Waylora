"""LLM client + story compilation checks (offline: fake Ollama client)."""

from types import SimpleNamespace

from pydantic import BaseModel, Field

from stw.llm.client import ask
from stw.story.bible import HazardFact, PlaceFact, SourceRef, StoryBible
from stw.story.extract import compile_worldspec, default_draft


class Tiny(BaseModel):
    name: str
    count: int


def _resp(content):
    return SimpleNamespace(message=SimpleNamespace(content=content))


def test_ask_repairs_invalid_json_with_retry(tmp_path):
    calls = []
    def fake(model, messages, format, options, think, **kwargs):
        calls.append(messages[-1]["content"])
        return _resp('{"name": 5}' if len(calls) == 1 else '{"name": "Ashford", "count": 2}')
    obj, log = ask(Tiny, "sys", "user", client=fake, cache_dir=tmp_path)
    assert obj == Tiny(name="Ashford", count=2)
    assert len(calls) == 2 and log["repairs"]


def test_ask_uses_cache_on_second_call(tmp_path):
    calls = []
    def fake(model, messages, format, options, think, **kwargs):
        calls.append(1)
        return _resp('{"name": "Ashford", "count": 2}')
    ask(Tiny, "sys", "user", client=fake, cache_dir=tmp_path)
    ask(Tiny, "sys", "user", client=fake, cache_dir=tmp_path)
    assert len(calls) == 1


def test_ask_fallback_when_model_never_validates(tmp_path):
    def fake(model, messages, format, options, think, **kwargs):
        return _resp("not json")
    obj, log = ask(Tiny, "sys", "user", client=fake, cache_dir=tmp_path,
                   fallback=Tiny(name="fallback", count=0))
    assert obj.name == "fallback" and log["fallback"] is True


def test_compile_worldspec_uses_bible_facts():
    src = SourceRef(chunk_id=0, start_line=1, quote="Ashford was a walled port city.")
    bible = StoryBible(
        title="Test Novel",
        places=[
            PlaceFact(name="Ashford", kind="city", description="a port city", source=src),
            PlaceFact(name="Greywater", kind="village", description="farming village", source=src),
            PlaceFact(name="Fenstead", kind="village", description="marshes nearby", source=src),
        ],
        hazards=[HazardFact(name="Bandits", kind="bandits", severity=0.7, source=src)],
    )
    spec = compile_worldspec(default_draft("Test Novel"), bible)
    assert spec.title == "Test Novel"
    assert [s.name for s in spec.settlements][:3] == ["Ashford", "Greywater", "Fenstead"]
    assert spec.settlements[0].role == "port"
    assert spec.hazards[0].severity == 0.7
