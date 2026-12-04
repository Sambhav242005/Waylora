"""Adaptive context layer: give the model only what it needs.

The local Ollama context is 16k tokens. Instead of stuffing the whole Story
Bible into every extraction call, we select only the fact groups relevant to
the current task, compact each line, and cap by an estimated token budget.
Kept compact and at the front of the system prompt (K7: models use prompt
edges best; relevant facts buried in the middle are missed).

Token counts are estimates (chars/4) — no tokenizer dependency added.
"""

from stw.llm.config import CONTEXT_TOKENS

# Which fact groups help each extraction task (nothing else is sent).
_RELEVANT = {
    "characters": ("characters", "places", "factions"),
    "places": ("places", "factions"),
    "factions": ("factions", "characters"),
    "hazards": ("hazards", "places"),
    "events": ("events", "characters", "places"),
    "quests": ("quests", "events", "characters"),
}


def estimate_tokens(text):
    """Conservative heuristic: ~4 characters per token."""
    return max(1, (len(text) + 3) // 4)


def _line(item, group):
    name = (getattr(item, "name", None) or getattr(item, "event_id", None)
            or getattr(item, "title", "") or "?")
    detail = (getattr(item, "description", None) or getattr(item, "summary", None)
              or getattr(item, "goal", "") or "")
    line = f"- [{group}] {name}" + (f": {detail[:60]}" if detail else "")
    return line[:100]


def compact_context(kind, prior_bible=None, parts=None,
                    budget_tokens=CONTEXT_TOKENS, reserve_tokens=2000,
                    text="", memory=None):
    """Return (context_text, stats) with only relevant, compact prior facts.

    `memory` (FactStore) recalls facts whose name/alias appears in `text`,
    so a later chapter mentioning "Blackmarsh" can pull the fact first stored
    as "The Blackmarsh" without sending the whole Bible.
    """
    groups = {}
    if prior_bible is not None:
        for group in ("characters", "places", "factions", "hazards", "events", "quests"):
            groups[group] = list(getattr(prior_bible, group, []) or [])
    for group, items in (parts or {}).items():
        groups.setdefault(group, []).extend(items or [])

    lines = []
    for group in _RELEVANT.get(kind, ()):
        for item in groups.get(group, [])[:8]:  # cap per group
            lines.append(_line(item, group))
    if memory is not None and text:
        for rec in memory.recall(text, kinds=_RELEVANT.get(kind, ())):
            detail = rec.get("description", "")[:60]
            line = f"- [{rec['kind']}] {rec['name']}" + (f": {detail}" if detail else "")
            line = line[:100]
            if line not in lines:
                lines.append(line)

    available = max(0, budget_tokens - reserve_tokens)
    kept, used = [], 0
    for line in lines:
        cost = estimate_tokens(line)
        if used + cost > available:
            break
        kept.append(line)
        used += cost
    stats = {
        "included": len(kept), "omitted": len(lines) - len(kept),
        "est_tokens": used, "budget": budget_tokens,
    }
    text = ("KNOWN FACTS (for consistency; do not repeat them):\n" + "\n".join(kept)) if kept else ""
    return text, stats
