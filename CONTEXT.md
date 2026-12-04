# CONTEXT — Waylore (compact fact sheet)

> Human quick reference, **not** text to paste into every agent session.
> The rules are executable: `tests/test_agent_rules.py`, `tools/lint_agent_rules.py`.

## Project

A 2D, GTA-style open world whose geography is steered by a small local LLM through a bounded
`WorldSpec`. The LLM supplies names, enums and 0–1 scores; all coordinates, roads and pixels come
from deterministic code. Roads are the safest plausible routes, not the shortest, and every
decision is logged with a reason and rejected alternatives.

## Fixed decisions

| Decision | Where it is enforced |
|---|---|
| No coordinates / pixels / paths in LLM output | `src/stw/core/schemas.py`, `test_worldspec_schema_contains_no_geometry` |
| All LLM numbers bounded and clamped | Pydantic `Field(ge/le)`, `src/stw/fmg/economy.py:_limit` |
| Model output is untrusted; no exec, no model-supplied paths | `test_no_dynamic_execution_in_llm_facing_code`, `test_llm_facing_tools_clamp_and_escape` |
| Every decision logs reason + alternatives | `src/stw/core/audit.append_decision`, `test_decision_lines_carry_reason_and_alternatives` |
| Same seed + same spec ⇒ identical files | `tests/test_scaffolding.py` |
| Calibrated constants are pinned in code | `test_calibrated_constants_are_pinned_in_code` |

## Undecided

Setting (fantasy vs modern), world scale, target hardware, personal vs commercial intent, engine.
See `VISION.md` §9 and `docs/RESEARCH.md` for the reasoning.

## Key terms

`WorldSpec` — validated LLM output. `Anchor` — compass cell resolved to coordinates by code.
`Gate` — road entry point on a settlement. `λ` — risk weight in road cost (0 = fastest).
`Risk_eff` — combined danger after guard coverage. `Reuse ratio` — share of a road on earlier roads.

## Reference docs

`VISION.md` (why) · `PLAN.md` (phases) · `SPEC.md` (design reference) · `docs/RESEARCH.md`
(source/licence archive) · `PLAY.md` (player guide) · `DOC_AUDIT.md` (text audit + scorecard).
