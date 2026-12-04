# AGENTS.md — Waylore

Root instructions are intentionally minimal; the blinded ablation found no measurable benefit
from extra prose (see `DOC_AUDIT.md`). All mechanically enforceable rules live in code:
`tests/test_agent_rules.py`, `tools/lint_agent_rules.py`, `.github/workflows/checks.yml`.
Run `.venv/Scripts/python tools/waylore.py check`.

`README.md`, `VISION.md`, `PLAN.md`, `SPEC.md`, `CONTEXT.md`, `docs/RESEARCH.md`, `PLAY.md` and
`DOC_AUDIT.md` are human reference, not context to load into every session.
