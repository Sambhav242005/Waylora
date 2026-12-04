"""Deterministic light-novel-style narration from stored facts (Phase 4 prep).

Every sentence is templated from a fact or a road explanation record — no
invented geography, per project rules. An LLM can later rewrite this into
prose, but the facts (and their provenance) stay the source of truth.
"""


def narrate_bible(bible):
    """Render a detailed Markdown manuscript from a StoryBible."""
    lines = [f"# {bible.title}", "", "## Part I — The World", ""]
    lines.append(f"### Places ({len(bible.places)})")
    for p in bible.places:
        lines.append(f"- **{p.name}** ({p.kind}). {p.description}".rstrip())
    lines.append("")
    lines.append(f"### Factions ({len(bible.factions)})")
    for f in bible.factions:
        lines.append(f"- **{f.name}** — {f.goal}".rstrip())
        if f.allies:
            lines.append(f"  Allies: {', '.join(f.allies)}.")
        if f.enemies:
            lines.append(f"  Enemies: {', '.join(f.enemies)}.")
    lines += ["", f"### Dangers ({len(bible.hazards)})"]
    for h in bible.hazards:
        lines.append(f"- **{h.name}** ({h.kind}), severity {h.severity:.2f}.")
    lines += ["", "## Part II — The People", ""]
    for c in bible.characters:
        lines.append(f"### {c.name}")
        if c.role:
            lines.append(f"Known as {c.role}.")
        if c.traits:
            lines.append(f"Traits: {', '.join(c.traits)}.")
        if c.goals:
            lines.append(f"Seeks: {'; '.join(c.goals)}.")
        lines.append("")
    lines += ["## Part III — The Plot", ""]
    for e in bible.events:
        lines.append(f"### {e.event_id}: {e.summary}")
        if e.characters:
            lines.append(f" Involves {', '.join(e.characters)}.")
        if e.location:
            lines.append(f" Set in {e.location}.")
        if e.prerequisites:
            lines.append(f" After: {', '.join(e.prerequisites)}.")
        if e.consequences:
            lines.append(f" Leads to: {', '.join(e.consequences)}.")
        lines.append("")
    if bible.quests:
        lines.append("## Part IV — Quests")
        for q in bible.quests:
            lines.append(f"- **{q.title}**: {q.description}")
    return "\n".join(lines)


def narrate_world(explanations, sites=None):
    """Chapter about the generated world, grounded in RoadExplain records."""
    lines = ["## Part V — Roads and Why They Bend", ""]
    names = {s["name"]: s for s in (sites or [])}
    for rec in explanations:
        origin, dest = rec["origin"], rec["destination"]
        line = f"- The road from {origin} to {dest} runs {rec['length_km']} km"
        if rec.get("detour_ratio", 1.0) > 1.1:
            line += f" — {rec['detour_ratio']}× the direct distance"
        if rec["divergences"]:
            terms = rec["divergences"][0]["decisive_terms"]
            if terms:
                line += " because it avoids " + ", ".join(
                    f"{name} ({delta})" for name, delta in terms.items()
                )
            else:
                line += " to follow safer ground"
        exposure = rec.get("risk_exposure", {})
        if exposure:
            line += (f". Exposure {exposure.get('safest', 0):.2f} vs "
                     f"{exposure.get('shortest', 0):.2f} on the shortest line")
        lines.append(line + ".")
    return "\n".join(lines)


def write_manuscript(path, bible, explanations=None, sites=None):
    """Write the full novel-style manuscript to `path`."""
    text = narrate_bible(bible)
    if explanations:
        text += "\n\n" + narrate_world(explanations, sites)
    from pathlib import Path
    Path(path).write_text(text + "\n", encoding="utf-8")
    return Path(path)
