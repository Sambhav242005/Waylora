"""Report proper nouns in LLM prose that are not in the known fact set.

This does not "fix" the prose — it flags invented names so a human can review
them (CONTEXT §4.9: report failures, don't hide them).
"""

import re
from collections import Counter

from stw.story.bible import StoryBible

_PROPER = re.compile(r"\b([A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})?)\b")
_SKIP = {
    "The", "This", "That", "These", "Those", "They", "There", "Their", "Then",
    "When", "While", "After", "Before", "But", "And", "From", "With", "For",
    "He", "She", "It", "His", "Her", "One", "Two", "If", "In", "As", "At",
    "Every", "Night", "Day", "Morning", "Evening", "Afternoon", "Winter",
    "Summer", "Autumn", "Spring", "Beyond", "Instead", "Yet", "Some",
    "Chapter", "Walled", "Market", "Shutters", "Edge", "Scouts", "Meanwhile",
    "River", "Sun", "Wind", "Gate", "Stones", "Road", "Town", "Village",
    "Forest", "Marsh", "Water", "Dawn", "Dusk", "Stone",
}


def known_names(bible, memory=None):
    """All fact names plus aliases from the memory store."""
    names = set()
    for group in ("characters", "factions", "places", "hazards", "events", "quests"):
        for fact in getattr(bible, group, []) or []:
            name = (getattr(fact, "event_id", None) if group == "events" else
                    getattr(fact, "title", None) if group == "quests" else
                    getattr(fact, "name", None))
            if name:
                names.add(name)
    if memory is not None:
        for rec in memory.facts:
            names.update(rec.get("aliases", []))
    return names


def check_prose(prose, bible, memory=None):
    """Return {unknown: {name: count}, known_count, sentences}."""
    known = {n.casefold() for n in known_names(bible, memory)}
    unknown = Counter()
    sentences = [s for s in re.split(r"(?<=[.!?])\s+", prose) if s.strip()]
    for sentence in sentences:
        for match in _PROPER.findall(sentence):
            for word in match.split():
                if word in _SKIP or word.casefold() in known:
                    continue
                unknown[word] += 1
    return {
        "unknown": dict(unknown.most_common()),
        "known_count": len(known),
        "sentences": len(sentences),
    }
