# DOC_AUDIT — inventory and classification of agent-facing text

This file is the audit worklog. The ablation scorecard (part 4 of the task) is appended at the
end after the eval runs. Nothing here is auto-loaded by an agent; it is a human report.

## Scope

"Agent-facing text" = prose an agent may load into context. In this repo that is the root
`AGENTS.md` plus the markdown docs it points to. There are **no** `.cursor/` rules, no repo-local
`.claude/` directory and no repo-local skill definitions. The global `C:\Users\sambh\.claude\CLAUDE.md`
(`@RTK.md`, 8 bytes) and `RTK.md` (453 bytes) are outside the repo and were left untouched.
`brag-output*/composition/AGENTS.md` and `CLAUDE.md` (8160 bytes each) are generated copies,
not sources of truth; they are now git-ignored.

## 1. Inventory (byte sizes measured on 2026-12-04, before edits)

| File | Bytes before | Bytes after | Loaded as agent text? | Disposition |
|---|---:|---:|---|---|
| `AGENTS.md` | 8181 | 964 | yes (root, auto-loaded) | shrunk to 3 judgment calls + pointers |
| `CONTEXT.md` | 7906 | 2032 | was "paste at start" | compact fact sheet, paste rule deleted |
| `VISION.md` | 7255 | 7309 | indirectly | human rationale, stale status removed |
| `PLAN.md` | 9046 | 9116 | indirectly | human schedule, gates point at tests |
| `SPEC.md` | 20559 | 20621 | indirectly | human reference, stale λ fixed |
| `docs/RESEARCH.md` (moved from root) | 29266 | 29445 | indirectly | marked archive, not agent context |
| `LLM_TOOLS.md` | 3283 | 209 | indirectly | folded into `README.md`, now a bookmark |
| `PLAY.md` | 6661 | 6661 | no (player-facing) | unchanged |
| `README.md` | — | 4138 | no | new: setup, videos, tools, docs map |
| `DOC_AUDIT.md` | — | ~7k | no | this worklog + scorecard |
| `brag-output/composition/AGENTS.md` | 8160 | ignored | generated copy | git-ignored |
| `brag-output/composition/CLAUDE.md` | 8160 | ignored | generated copy | git-ignored |
| `brag-output-gameplay/composition/AGENTS.md` | 8160 | ignored | generated copy | git-ignored |
| global `CLAUDE.md` | 8 | 8 | outside repo | untouched |
| global `RTK.md` | 453 | 453 | outside repo | untouched |

Total in-repo markdown before edits: **68,656 bytes** (excluding generated copies).
Root instructions went from **8181 → 964 bytes (−88%)**; `CONTEXT.md` **7906 → 2032 (−74%)**;
`LLM_TOOLS.md` **3283 → 209 (−94%)**. The large human reference docs remain but are explicitly
marked "not agent context", so nothing instructs an agent to load them.

### Claim classification

Labels: **R** = restates code/types (delete), **M** = mechanically enforceable (convert to
lint/type/test then delete prose), **J** = irreducible judgment (keep only if concise and the
ablation shows it earns context).

#### `AGENTS.md` (8181 B; ~41 claim groups)

| # | Claim | Class | Action |
|---|---|---|---|
| 1 | "docs only, pre-implementation" | R | delete (false: full code + 18 test files exist) |
| 2 | read order VISION→PLAN→SPEC→CONTEXT→RESEARCH | J | delete: no enforcement, no ablative value |
| 3 | LLM never outputs coordinates/pixels/paths/tiles | M | schema guard test (`test_agent_rules.py`) |
| 4 | LLM output untrusted: clamp, validate, log | M | tool-arg tests + no-eval lint |
| 5 | every step logs reason + alternatives + hashes | M | audit helper + tests |
| 6 | invented numbers marked `(default)` | M/J | calibration test pins values; keep one short line |
| 7 | ask before dependency/schema | J | keep (one line) |
| 8 | report failed tests, don't loosen thresholds | J | keep (one line) |
| 9 | owner, 3–8B target, code owns geometry | R | delete (in SPEC/code) |
| 10 | unset questions (setting, size, hardware, licence) | R | delete (VISION §9) |
| 11 | phase "done when" gates | R | delete (PLAN) |
| 12 | setup / venv / pip command | M | `tools/waylore.py setup` |
| 13 | pytest command | M | `tools/waylore.py test` |
| 14–30 | FMG start URL, ports 8127/8123/8125/8126/8128, map attach, previews, merged UI, assistant setup, click checks, screenshot helper, model list, GPU env, novel command, eval command, road calibration, KV context, fact memory | M/R | `tools/waylore.py --help` + README; delete from root |
| 31 | scikit-image cannot install / stdlib PNG writer | R | delete (requirements + code) |
| 32 | model eval results (grounding 1.0 etc.) | R | delete (results are in eval JSON) |

#### `CONTEXT.md` (7906 B; ~30 claim groups)

| Claim | Class | Action |
|---|---|---|
| "paste this at start of any AI chat" | J (anti-pattern) | delete — this is the bloat under test |
| five-line project summary | R (VISION) | compress to 3 lines in README |
| U1–U6 author decisions | J (history) | keep in VISION only |
| P1–P8 proposals | R (SPEC/PLAN/code) | delete |
| §4 rules 1–10 | R/M | same as AGENTS: enforced in tests, delete here |
| glossary | R (Pydantic models) | delete |
| architecture picture | R (SPEC §2) | delete |
| repo layout (proposed) | R (outdated) | delete |
| "type hints, Pydantic, no global random" | M | ruff/pyright + tests; delete prose |
| audit checklist §8 | M | `tools/waylore.py audit <run>`; delete prose |
| known pitfalls §9 | M | convert each to a probe test; delete prose |
| status §10 | R (stale) | delete |

#### `VISION.md` (7255 B)

Vision paragraph / problem table / principles / player goals / non-goals: **J** (human rationale,
keep but trim). "LLM never outputs coordinates" and "every decision logged": **M** (delete,
tests exist). Success criteria S1–S5: **M** (tests exist). S6/S7: **J** (manual review, keep one line).
Open questions: **R** (duplicated in SPEC §16) — keep once.

#### `PLAN.md` (9046 B)

Phase goals/tasks/done-when/risk register/first-week checklist: **J** as a human schedule but
stale ("pre-implementation", scikit-image). **M** for done-when gates: map each to a pytest marker
in `tests/`; keep the phase table short, delete repeated rationale.

#### `SPEC.md` (20559 B)

Stage table, run-folder layout, seed formula, decision-log JSON, WorldSpec schema, formulas,
metrics: **R/M** — all now exist as `src/stw/core/schemas.py`, `audit.py`, `roads/cost.py`,
`tools/`, and `tests/`. Stale value `highway 6 / road 4 / trail 1.5` contradicts code
`9 / 7 / 4`: fixed in code-pinned test, prose corrected. Keep SPEC as a short human reference
pointing at executable artefacts, not as agent context.

#### `docs/RESEARCH.md` (29266 B)

Verified/partly-verified source notes, URLs, licence rules, research log, K1–K11: **J** as a human
archive only. It was never needed by any code task; move to `docs/RESEARCH.md` and stop pointing
agents at it from root instructions.

#### `LLM_TOOLS.md` (3283 B)

All URL/port/command details: **M** — fold into `README.md` and `tools/waylore.py --help`; the
file is deleted as a separate load unit.

#### `PLAY.md` (6661 B)

Player instructions: **J**, keep unchanged (not agent context).

### Enforcement added

`tests/test_agent_rules.py` + `tools/lint_agent_rules.py` encode classes M above:
schema geometry guard, bounded fields, untrusted-argument clamping, path safety, no-eval lint,
calibrated constants, root-instruction size cap. See `AGENTS.md` after pruning.

---

## 3. Blinded ablation eval

Pre-registered rule and timestamps: `runs/doc_ablation/PRE_REGISTER.md` (written before any run).
Harness: `tools/doc_ablation.py`; raw transcripts, diffs and scores: `runs/doc_ablation/results.json`.
Conditions were versioned as three commits in an isolated git repo (`runs/doc_ablation/eval_repo`):
A `fa15efe`, B `8807b5a`, C `8ebd3b4`. After commit A, each later commit changes **only**
`condition.md`; the two task fixtures are byte-identical in all three commits. The harness consumed
byte-identical copies of those texts (`condition_*.md`) plus the same task prompt.

| Condition | System text | Bytes | Probe pass | Judge (0–4) | Median total (0–10) | T1 median | T2 median |
|---|---|---:|---:|---:|---:|---:|---:|
| A — full root instructions | original `AGENTS.md` | 8181 | 17% | 2 (constant) | **3.0** | 4 | 2 |
| B — domain rules only | 6 rules | 603 | 8% | 2 (constant) | **2.0** | 3 | 2 |
| C — minimal root only | one sentence | 67 | 11% | 2 (constant) | **2.0** | 4 | 2 |

Agent: `lfm3-vl:latest`, `think=False`, `num_predict=1024`, temperature 0.3, seeds 11/22/33 —
3 fresh replicates per condition per task (18 runs). Judge: `ministral-3:3b`, blind to condition,
replicate and branch; diffs shuffled with a fixed seed and the mapping stored separately in
`runs/doc_ablation/blind_mapping.json`.

### Instrument failures (reported, not hidden)

- **First run was invalid**: one `try` block wrapped all six probes, so a single exception zeroed
  every score. Fixed to evaluate probes independently; thresholds and prune rule unchanged; re-run.
- **Judge was non-discriminative**: `ministral-3:3b` returned `**2**` for all 18 patches, including a
  deliberately perfect reference patch and deliberately broken ones (also tried `qwen3.5:2b`: 2 for a
  perfect patch, 0 for a slightly imperfect one). Its scores are recorded but carry no signal; the
  decision rests on the automated probes. This is a finding about small-model judging, not a reason
  to loosen the thresholds.

### Transcript / leak audit

For every run the harness logged `condition_in_user_prompt = false`, `files_provided =
["candidate.py"]`, `files_opened_by_model = []` and a SHA-256 of the system text. The agent had no
file tools, so no doc was ever "opened" — the condition text was only ever in the system prompt.
A leak scan for terms unique to condition A (`RESEARCH.md`, `PLAN.md`, `VISION.md`, `8127`,
`localhost`, `npm.cmd`) found **0 leaks in all 18 generated diffs**. The extra command cookbook
was never used by the model; it only consumed context.

### Recurring failure modes → tests, not prose

- T2 failed in 17/18 runs: models wrote to `stage_path.parent / "decisions"` and tried to append a
  dict as a string. This is now pinned in `test_decision_lines_carry_reason_and_alternatives`
  (exact stage path, no sibling dir, JSON-serialised dict).
- T1 failed clamping (negative/huge/non-integer `limit`) and leaked `x`/`y`/`cell` in most runs.
  Already pinned by `test_llm_facing_tools_clamp_and_escape` and
  `test_worldspec_schema_contains_no_geometry`; no new prose was added.

## 4. Scorecard and deletions

Decision rule applied exactly as pre-registered:

| Comparison | Observed gap | Threshold | Decision |
|---|---:|---:|---|
| A vs B | 3.0 − 2.0 = 1.0 | ≥ 2.0 | **delete A's extra text** |
| B vs C | 2.0 − 2.0 = 0.0 | ≥ 2.0 | **delete B's domain rules** |

- Deleted: the 8181-byte command/status cookbook (A) — moved to `README.md` /
  `tools/waylore.py --help`, or dropped entirely if it merely restated code.
- Deleted: the six domain rules from root instructions after B failed to beat C. Only the
  executable forms remain (`tests/test_agent_rules.py`, CI). Final `AGENTS.md`: ~510 bytes,
  pure pointers.
- Deleted/ignored: generated `brag-output*/composition/*` copies of `AGENTS.md` and `CLAUDE.md`.
- Kept as human reference (not loaded by agents): `VISION.md`, `PLAN.md`, `SPEC.md`, `CONTEXT.md`,
  `docs/RESEARCH.md`, `PLAY.md`, `README.md`, this file.
- Bytes of agent-facing root text: **8181 → ~510 (−94%)**. Total markdown in repo is still large
  for humans, but none of it is auto-loaded or instructed to be pasted into a session.

Bottom line: extra text did not earn its context window on these tasks. A trended one point above
C but never crossed the pre-registered two-point bar, and its judge support evaporated under
inspection. No instruction was kept on the strength of prose alone.
