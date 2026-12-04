# PLAN — Story-to-World 2D

> Human schedule, not agent context. Phase "done when" gates are pytest checks in `tests/`;
> run `.venv/Scripts/python tools/waylore.py test`.
> Effort sizes are rough guesses: **S** ≈ 1–2 days, **M** ≈ 3–7 days, **L** ≈ 1–3 weeks (part-time).

## 0. Strategy: de-risk the hard part first

You said the painful part is connecting cities with natural, safe roads. So the plan **builds the road engine on a plain noise map before adding any LLM**. Reasons:

1. It is the highest-risk and highest-value piece. If it fails, nothing else matters.
2. Without the LLM in the loop, bugs are deterministic and reproducible. You can tell a road bug from an LLM bug.
3. Once roads work with hand-written hazards, the LLM only has to fill a small schema that feeds an already-working engine.

Order: **audit scaffolding → terrain → road spike → road network → LLM layer → settlements/shops → game slice → polish.**

---

## Phase 0 — Scaffolding and audit trail (S)

**Goal:** every later step is reproducible and explainable from day one.

Tasks
- Repo layout, Python env, pinned dependencies (`numpy`, `scipy`, `scikit-image`, `networkx`, `shapely`, `pydantic`, `ollama`, `pytest`).
- Run-folder convention `runs/<run_id>/<NN_stage>/` with `params.json`, `decisions.jsonl`, outputs, `hashes.json` (`SPEC.md` §3).
- Seed derivation: master seed → per-stage seed.
- Pydantic models for `WorldSpec`, `RoadExplain`, `SettlementLayout`.

Done when: a dummy stage writes all audit files, and re-running with the same seed gives identical hashes.

---

## Phase 1 — Terrain, rivers, biomes from noise (M)

**Goal:** a believable heightmap plus rivers and biomes, with **no LLM**, controlled only by a parameter file.

Tasks
- Fractal noise heightmap (`opensimplex` numpy arrays or own FBM), sea level, optional ridge/mountain masks.
- Depression filling, flow direction, flow accumulation, rivers by threshold.
- Simple temperature/moisture → biome map; forest density map.
- PNG previews of every layer.

Done when
- Images for height, rivers, biomes, forest are produced for 10 seeds.
- Rivers flow downhill to the sea or a lake (automated check).
- Changing one noise parameter visibly changes the map in the expected direction (octaves, sea level).

Risks: rivers pooling in pits (use priority-flood style depression handling); too-flat or too-spiky terrain (tune, keep presets).

---

## Phase 2 — Road spike: one safe road between two points (M) ⭐ most important

**Goal:** prove "safest path ≠ shortest path" and that it looks natural.

Tasks
1. Build risk layers: slope, flood, ambush, hazard (hand-placed zones), guard coverage (`SPEC.md` §9).
2. Cost function with Tobler walking speed × terrain friction × (1 + λ·risk).
3. Route A→B twice: λ = 0 (shortest/fastest) and λ > 0 (safest). Overlay both on the map.
4. River-crossing rule (ford / bridge only).
5. Smooth and simplify the path; re-validate it.
6. **Divergence analysis:** find where safest and shortest differ and which cost term caused each difference. This becomes the explanation record.
7. λ sweep → risk vs length curve (pick the "knee").

Done when
- On ≥ 20 seeds, safest path exposure < shortest path exposure and detour ratio stays within the cap.
- Every divergence has a named cause in the explanation record.
- You look at 10 overlays and say "yes, a traveller would walk that".

Risks
- Grid artefacts (jagged diagonal paths) → smoothing, more neighbours, or a continuous method (`SPEC.md` §10.4).
- `route_through_array` uses a per-cell isotropic cost, so exact uphill/downhill asymmetry needs a custom Dijkstra later.
- Impassable cells: verify with a test that routes never cross masks (a scikit-image mailing-list thread shows that a large finite cost can still be crossed if the alternative is costlier).

---

## Phase 3 — Road network between many settlements (M–L)

**Goal:** a connected network with trunks, branches, junctions and gates.

Tasks
- Place N settlements by a site-scoring function (water access, flat land, defensibility) with minimum spacing.
- Candidate links from a proximity graph (Delaunay/Gabriel-style pruning) weighted by a gravity-style importance (population / distance²).
- Route in importance order. After each road, **discount the cost on its cells** (Tobler's off-path factor gives a principled value, see `SPEC.md` §10.3) so later roads merge into it.
- Road classes (highway / road / trail) with different λ and slope limits.
- Gates: roads terminate at settlement gates, not city centres (`SPEC.md` §4.3).
- Optional comparison experiment: Physarum-style adaptive network or Galin-style hierarchical network (`docs/RESEARCH.md` §C).

Done when
- Network is connected; reuse ratio and detour metrics are within targets; S2/S3/S4 from `VISION.md` pass on 50 seeds.

---

## Phase 4 — LLM layer: story → WorldSpec (M–L)

**Goal:** a small local LLM writes a story and a *bounded* WorldSpec that drives Phases 1–3.

Tasks
- Two-step prompting: (a) story bible in a small schema, (b) extraction to WorldSpec. Keep each schema shallow, since small models struggle with deep nested JSON (`docs/RESEARCH.md` §E).
- Ollama structured output with a JSON schema (`format=`), plus Pydantic validation, repair and clamping, retry ≤ 3, then fall back to a default.
- Symbolic placement only (compass anchors, region types, severities). The compiler turns anchors into masks.
- **LLM eval harness:** 30 premises × 3 models, measure schema-valid rate, constraint violations, latency (`SPEC.md` §6.5).
- Cache the validated WorldSpec; log prompt, model, raw output, repairs.
- Narrator: LLM turns **explanation records** into lore lines (grounded, validated against known names).

Done when: S5 passes; a human can read the story, look at the map, and see the story's dangers reflected in the roads.

Risks: model ignores constraints (clamp and repair, never trust); story and map disagree (compile story facts into masks instead of hoping the noise matches).

---

## Phase 5 — Settlement layouts and shops (L)

**Goal:** inside each city/village, every street and shop exists, and gates line up with the outer roads.

Tasks
- Decide **adopt vs reimplement** per generator (`docs/RESEARCH.md` §H). Licences decide a lot here: TownGeneratorOS and MapGenerator are GPL-3.0; the village generator is closed source.
- Define the `SettlementLayout` contract (streets graph, building footprints with type, entrances, gates).
- Settlement-to-world anchoring (position, rotation, scale).
- Shop/POI catalog: building type → shop profile. LLM fills name, owner, goods, price tier, a rumour, using structured facts about the town; validated, cached, template fallback.

Done when: every building of a shop type has a valid profile; every settlement has ≥ 1 gate that connects to the road network.

---

## Phase 6 — 2D game vertical slice (M–L)

Tasks: pick engine (decision pending), load exported data, camera, walking, map UI, enter shop and read its info, one quest from the story.

Done when: success criterion S7.

---

## Phase 7 — Evaluation, polish, write-up (M)

- Blind review for "naturalness" (S6), ablations (no reuse discount / no risk term / no fords) with before/after images.
- Document results. This is a natural final-year-project report if you want one.

---

## Risk register

| ID | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Roads still look odd (grid artefacts, over-long detours) | Medium | High | Phase 2 spike, smoothing, detour caps, divergence analysis |
| R2 | Small model produces invalid or bland stories | High | Medium | Shallow schemas, constrained decoding, retries, defaults, human-editable WorldSpec |
| R3 | GPL licence blocks closed-source release | Medium | Medium | Decide distribution model now; reimplement algorithms instead of copying code |
| R4 | City generators don't fit the setting (medieval vs modern) | Medium | High | Decide setting early (VISION open question 5) |
| R5 | Scope creep (story, quests, shops, engine) | High | High | Vertical-slice rule; phases have "done when" gates |
| R6 | Non-determinism from LLM or floating-point differences | Medium | Medium | Cache WorldSpec; hash outputs; log raw LLM output |
| R7 | Hardware too weak for the chosen model | Medium | Medium | Eval harness picks the smallest model that passes S5 |

---

## First-week checklist (concrete)

1. Create repo and `runs/` convention; write the stage-logging helper; test it with a dummy stage.
2. Heightmap from FBM; save PNG; make 10 seeds.
3. Rivers from flow accumulation; check they reach the sea.
4. Pick two points; route shortest (λ = 0) on terrain cost only; overlay.
5. Add one hand-drawn hazard zone and a risk term; route again; overlay both; write down what changed and why.
6. Write the first `RoadExplain` JSON by hand from the overlay, to confirm which fields you actually need.

Decision gate after week 1: does the safe road look more natural than the shortest one? If not, fix the cost model before touching any LLM code.
