"""LLM story-writer checks (offline fake client)."""

from types import SimpleNamespace

from stw.story.bible import StoryBible
from stw.story.write import write_chapters, write_manuscript


def _resp(title, prose):
    import json
    content = json.dumps({"title": title, "prose": prose, "facts_used": ["Ashford"]})
    return SimpleNamespace(message=SimpleNamespace(content=content))


def test_write_chapters_are_grounded_in_the_bible():
    bible = StoryBible(title="Test Tale")
    calls = []
    def fake(model, messages, format, options, think, keep_alive=None):
        calls.append(messages)
        return _resp(f"Chapter {len(calls)}", "Ashford stood by the river.")
    chapters = write_chapters(bible, model="fake", client=fake, chapters=2, seed=0)
    assert len(chapters) == 2
    assert chapters[0].title == "Chapter 1"
    assert "Ashford" in chapters[0].prose
    assert any("FACTS:" in m["content"] for m in calls[0])


def test_write_manuscript_file(tmp_path):
    bible = StoryBible(title="Test Tale")
    def fake(model, messages, format, options, think, keep_alive=None):
        return _resp("The Marsh", "Bandits waited in the reeds.")
    path = write_manuscript(tmp_path / "novel.md", bible, model="fake", client=fake, chapters=1)
    text = path.read_text(encoding="utf-8")
    assert "# Test Tale" in text and "Bandits waited" in text
