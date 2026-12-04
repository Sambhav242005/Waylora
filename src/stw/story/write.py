"""LLM story writer: turn reviewed facts + road lore into a light novel.

Uses the local Ollama model (default lfm3-vl) via the cached, validated
client. The model may only use names/facts it is given — never invent new
geography — which keeps the output grounded in the StoryBible and the road
explanation records (project rule: LLM writes meaning, not geometry).
"""

from pathlib import Path

from pydantic import BaseModel, Field

from stw.llm.client import ask, write_call_log
from stw.llm.config import DEFAULT_MODEL
from stw.llm.context import compact_context

_SYSTEM = (
    "You write a light-novel style passage in English from the given facts. "
    "Use ONLY the names, places and dangers in FACTS and LORE. Do not invent "
    "new geography, roads or dangers. Write vivid but faithful prose. Return "
    "JSON matching the schema; prose must be under 600 words."
)


class StoryPassage(BaseModel):
    title: str = Field(max_length=80)
    prose: str = Field(max_length=6000)
    facts_used: list[str] = Field(default_factory=list, max_length=12)


def write_chapters(bible, model=DEFAULT_MODEL, cache_dir=None, explanations=None,
                   sites=None, store=None, chapters=3, seed=0, client=None):
    """Write `chapters` grounded passages from the StoryBible."""
    facts_text, _ = compact_context("events", prior_bible=bible,
                                    text=" ".join([p.name for p in bible.places]
                                                  + [c.name for c in bible.characters]))
    lore = []
    for rec in (explanations or [])[:6]:
        why = ", ".join(rec["divergences"][0]["decisive_terms"]) if rec.get("divergences") else "safer ground"
        lore.append(f"The road from {rec['origin']} to {rec['destination']} bends for {why}.")
    lore_text = "\n".join(lore) or "No roads yet."
    out = []
    for i in range(chapters):
        event = bible.events[i].summary if i < len(bible.events) else bible.title
        user = (
            f"FACTS:\n{facts_text}\n\nLORE (from road explanations):\n{lore_text}\n\n"
            f"Write chapter {i + 1} about: {event}. End with a hook for the next chapter."
        )
        passage, log = ask(StoryPassage, _SYSTEM, user, model=model, seed=seed + i,
                           cache_dir=cache_dir, client=client,
                           fallback=StoryPassage(title=f"Chapter {i + 1}", prose="", facts_used=[]))
        if cache_dir:
            write_call_log(Path(cache_dir) / "llm_calls.jsonl", log, _SYSTEM, user)
        out.append(passage)
    return out


def write_manuscript(path, bible, model=DEFAULT_MODEL, cache_dir=None,
                     explanations=None, sites=None, store=None, chapters=3,
                     seed=0, client=None):
    """Write the full LLM-authored light novel to `path`."""
    passages = write_chapters(bible, model=model, cache_dir=cache_dir,
                              explanations=explanations, sites=sites, store=store,
                              chapters=chapters, seed=seed, client=client)
    text = f"# {bible.title}\n\n" + "\n\n".join(
        f"## {p.title}\n\n{p.prose}" for p in passages
    )
    Path(path).write_text(text + "\n", encoding="utf-8")
    return Path(path)
