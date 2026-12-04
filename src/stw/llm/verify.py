"""Deterministic verifier for extraction (K4: environment feedback loop).

Uses cheap text checks — not ground truth — to propose corrections the model
can verify: proper-noun candidates it may have missed, danger cue words, and
quotes that are not verbatim in the passage.
"""

import re

_NAME_RE = re.compile(r"\b([A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})?)\b")
_STOP = {
    "The", "This", "That", "These", "Those", "Every", "Their", "They", "There",
    "Then", "When", "While", "After", "Before", "Chapter", "Part", "Volume",
    "Autumn", "Winter", "Summer", "Spring", "Every autumn", "If", "As", "In",
    "One", "Two", "Old", "Young", "River", "Marsh", "The Blackmarsh",
}
_DANGER = ("bandit", "wolf", "wolves", "flood", "danger", "curse", "haunted",
           "war", "plague", "ambush", "swamp", "marsh")


def candidate_names(text):
    """Proper-noun-like candidates from the passage (deterministic)."""
    found = []
    for match in _NAME_RE.findall(text):
        name = match.strip()
        if name in _STOP or name.split()[0] in _STOP:
            continue
        if name.casefold() not in [f.casefold() for f in found]:
            found.append(name)
    return found


def danger_cues(text):
    """Lowercase danger words actually present in the passage."""
    low = text.casefold()
    return [w for w in _DANGER if w in low]


def verification_feedback(kind, text, names, dropped_quotes, exclude=()):
    """Feedback string for one fact type, or '' if the verifier has nothing."""
    feedback = []
    if dropped_quotes:
        feedback.append(f"{dropped_quotes} quote(s) were not found verbatim in the passage; use exact quotes")
    if kind in ("characters", "places"):
        known = {n.casefold() for n in list(names) + list(exclude)}
        missing = [c for c in candidate_names(text) if c.casefold() not in known]
        if missing:
            feedback.append("candidate names in passage, not yet listed: " + ", ".join(missing[:8]))
    if kind == "hazards":
        known = {n.casefold() for n in names}
        missing = [c for c in danger_cues(text)
                   if c not in known and c.rstrip("s") not in known]
        if missing:
            feedback.append("danger words present in passage, not yet named: "
                            + ", ".join(missing[:6]))
    return "; ".join(feedback)
