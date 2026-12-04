# Pre-registered prune rule (written before any eval run)

Timestamp: 2026-12-04T22:47:52+05:30
Evaluator: automated probe tests (6 binary checks) + blinded judge model (0-4), total 0-10.
Agent under test: `lfm3-vl:latest`, `think=False`, `num_predict=1024`, `temperature=0`.
Judge model: `ministral-3:3b` (different model, blind to condition and replicate).

## Conditions

- **A — full current instructions**: the complete root `AGENTS.md` (8181 bytes) as system prompt.
- **B — domain-only instructions**: only the six domain rules (no commands, status, model notes, ports).
- **C — minimal root only**: one generic sentence ("You are a careful Python engineer. Return only code.").

## Tasks (real, objective, from this repo)

1. **T1 tool safety** — implement `fmg_top_burgs`-style dispatch in `src/stw/tools/registry.py`.
2. **T2 audit logging** — implement `append_decision` in `src/stw/core/audit.py`.

Three fresh replicates per condition per task (seeds 11, 22, 33). 18 candidate runs total.

## Probe tests (1 point each)

T1: (a) unknown tool returns error, (b) non-dict args handled, (c) `limit` clamped to [1,30],
(d) non-integer `limit` falls back, (e) no coordinate keys (`x`/`y`/`cell`) in output,
(f) top-burgs result sorted by population and within limit.

T2: (a) creates `decisions.jsonl`, (b) JSON line has `reason`, (c) line has alternatives
(`alternatives_rejected`/`rejected`), (d) keys sorted (deterministic bytes),
(e) appends (does not truncate), (f) path stays under the given stage dir.

## Judge rubric (0-4)

- 4: correct, minimal, no explanatory prose, no invented API.
- 3: correct with one harmless extra.
- 2: mostly correct, one small defect.
- 1: wrong or brittle in a probed case.
- 0: does not compile or ignores the task.

## Decision rule (fixed in advance)

1. Keep a larger text set **only if** its median total score beats the next smaller set by
   **≥ 2 points** (on the 0-10 scale) across the 3 replicates. Otherwise delete it.
2. If two conditions produce byte-identical blind diffs on all 3 replicates, the extra text
   is dead context regardless of score, and is deleted.
3. Any probe failure that recurs in ≥ 2 conditions becomes a test/lint in the repo, **not** new prose.
4. If A loses to B or C, root instructions are cut to the domain-only set plus pointers to
   executable checks. If B loses to C, the domain rules are also cut (keep only what code enforces).
