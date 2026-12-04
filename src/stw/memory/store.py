"""Fact memory: append-only JSONL store with name/alias recall.

Unlike a conversation log, this indexes *extracted facts* (name, kind,
description, provenance) so later chapters can be given only the facts
relevant to their text — within the 16k adaptive context budget.
"""

import json
from pathlib import Path

_GROUPS = ("characters", "factions", "places", "hazards", "events", "quests")


def _identity(item, group):
    return (getattr(item, "event_id", None) if group == "events" else
            getattr(item, "title", None) if group == "quests" else
            getattr(item, "name", "")) or ""


def _detail(item):
    return (getattr(item, "description", None) or getattr(item, "summary", None)
            or getattr(item, "goal", "") or "")


def _aliases(name):
    out = [name]
    if name.casefold().startswith("the "):
        out.append(name[4:])
    return list(dict.fromkeys(a for a in out if a))


class FactStore:
    def __init__(self, path=None):
        self.path = Path(path) if path else None
        self.facts = []
        if self.path and self.path.exists():
            with self.path.open(encoding="utf-8") as fh:
                self.facts = [json.loads(line) for line in fh if line.strip()]

    def add(self, item, kind, source=None):
        """Add one fact (or update aliases if the name is already known)."""
        name = _identity(item, kind)
        if not name:
            return None
        key = name.casefold()
        for rec in self.facts:
            if rec["name"].casefold() == key:
                for alias in _aliases(name):
                    if alias not in rec["aliases"]:
                        rec["aliases"].append(alias)
                return rec
        rec = {
            "seq": len(self.facts), "kind": kind, "name": name,
            "aliases": _aliases(name), "description": _detail(item)[:200],
            "source": {
                "chunk_id": getattr(source, "chunk_id", -1),
                "start_line": getattr(source, "start_line", -1),
                "quote": getattr(source, "quote", "")[:200],
            } if source else {},
        }
        self.facts.append(rec)
        self._append(rec)
        return rec

    def add_alias(self, name, alias):
        for rec in self.facts:
            if rec["name"].casefold() == name.casefold() or alias.casefold() in [a.casefold() for a in rec["aliases"]]:
                if alias not in rec["aliases"]:
                    rec["aliases"].append(alias)
                return
        # alias-only entry, useful when a later chapter names a variant first
        rec = {"seq": len(self.facts), "kind": "alias", "name": name,
               "aliases": _aliases(alias), "description": "", "source": {}}
        self.facts.append(rec)
        self._append(rec)

    def recall(self, text, kinds=None, limit=12):
        """Facts whose name/alias appears in `text` (nothing unrelated).

        With no text, fall back to the most recent facts (useful for a first
        chunk that has no prior passage to match against).
        """
        scored = []
        if text:
            low = text.casefold()
            for rec in self.facts:
                if kinds and rec["kind"] not in kinds:
                    continue
                if any(a and a.casefold() in low for a in rec["aliases"]):
                    scored.append((rec["seq"], rec))
        else:
            for rec in self.facts[-limit:]:
                scored.append((rec["seq"], rec))
        scored.sort(key=lambda pair: pair[0], reverse=True)
        return [rec for _, rec in scored[:limit]]

    def _append(self, rec):
        if self.path:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with self.path.open("a", encoding="utf-8") as fh:
                fh.write(json.dumps(rec, ensure_ascii=False) + "\n")


def add_bible_part(store, part):
    """Index all facts from one extracted StoryBible part."""
    for group in _GROUPS:
        for item in getattr(part, group, []) or []:
            store.add(item, group, source=getattr(item, "source", None))
