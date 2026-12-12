# VISION — Waylore

## A living world you can change

**[YOU]** Waylore combines the freedom to gather and build with the mystery of exploring a dangerous open world. A castle should invite you inside. A dungeon should reward curiosity. Weather has a life of its own, and the people who share the world with you respond to what happens there. Your choices leave lasting marks on the map, lead to different endings and form a visible branching history.

The story shapes the world before you arrive. Once you enter, your actions help write what happens next.

**[YOU]** Explore one continuous landscape in 3D or 2.5D. A local model steers the environment as the story unfolds. Towns connect through visible roads, wild creatures roam outside their walls, and natural disasters change the ground you travel. Characters and enemies draw from the same five disciplines of Magic, Aura, Machines, Alchemy and Summoning. A set of interchangeable body parts gives monsters distinct forms and abilities.

**First playable chapter.** In *The rain seal*, a trade cart crosses the same roads you walk. You can mine stone, raise sections of road and decide the fate of the seal. Weather and road clearance carry the consequences into later play. This is the first example of the larger sandbox described above.

## Original world-generation goals

The older 2D-only scope below records the original plan. The current game uses 3D exploration, a 2D overhead view and 2D interiors.

> Human rationale, not agent context. Rules are executable in `tests/test_agent_rules.py`.
> Companion docs: `PLAN.md` · `SPEC.md` · `CONTEXT.md` · `docs/RESEARCH.md`
> Legend: **[YOU]** = you said this. **[PROPOSED]** = Claude's suggestion, needs your approval.

---

## 1. Vision in one paragraph

A 2D, GTA-style open-world game whose **world is shaped by a story**. **[YOU]** A small local LLM writes the story (factions, places, dangers). The story does **not draw** the map. It **steers** it: it sets the knobs of a noise-based terrain generator and tells existing city / village / country generators what to build and where. **[YOU]** Roads between cities are then grown by an algorithm that asks *"what is the safest way people would really have travelled?"* instead of *"what is the shortest line?"* **[YOU]** Every road bends for a reason, and every reason is written down so you can audit it. **[PROPOSED]**

## 2. The problem we are solving

You told me: when two cities are connected, the AI produces strange paths. You want natural ones, made because they were safe, not because they were short. There are three separate causes, and each needs its own fix. **[PROPOSED analysis]**

| # | Likely cause | Why it produces "strange" roads | Fix in this project |
|---|---|---|---|
| 1 | The LLM is asked to place coordinates or draw the path | LLMs are weak at precise 2D geometry. The Word2World paper reports that LLMs struggle to generate 2D levels directly and needs algorithmic checks and repair (see `docs/RESEARCH.md` §D) | **LLM never outputs coordinates or paths.** It outputs symbolic facts (names, roles, danger zones with compass anchors). Code does all geometry. |
| 2 | Plain shortest-path on a grid | Straight lines, zig-zags from 8-direction grid movement, no reason to bend | Least-cost routing over a **cost field built from terrain + risk**, then smoothing |
| 3 | The cost map has no "reasons" and no memory | Each road is routed alone, so you get spaghetti, and rivers are crossed anywhere | Rivers crossed only at fords/bridges, **new roads are cheaper on existing roads** so they merge into a network, roads are laid in order of importance |

## 3. Core idea: "LLM writes meaning, code writes geometry"

```
 premise ──► [LLM] Story Bible ──► [validator] WorldSpec (bounded JSON)
                                         │
              ┌──────────────────────────┴───────────────────────────┐
              ▼                                                      ▼
   noise terrain + rivers + biomes                        settlements & hazards (symbolic)
              └──────────────► risk & cost fields ◄──────────────────┘
                                         │
                    road network (safest, reasons logged)
                                         │
          city/village layouts (existing generators) + shops/POIs
                                         │
                                  2D game runtime
```

The LLM influences the world only through a **narrow, validated interface** (the WorldSpec). That keeps small local models usable: they only have to fill in a small schema, not be geometers.

## 4. Principles

1. **LLM proposes, code disposes.** Anything the LLM says is untrusted until validated and clamped.
2. **Every decision has a reason on disk.** If a road bends, a log line says which cost term made it bend.
3. **Deterministic by seed.** Same story + same seed = same world. The validated WorldSpec is cached, so re-runs do not re-ask the LLM.
4. **Reuse before reinvent.** Prefer proven generators and published algorithms. Check licences before copying (`docs/RESEARCH.md` §I).
5. **Small model first.** Must work with a 3–8B local model on modest hardware **[YOU: small local LLM]**.
6. **Playable beats perfect.** Build one thin end-to-end slice, then deepen.
7. **Honest about uncertainty.** Numbers in the docs are marked as *defaults to calibrate*, not truths.

## 5. What "natural road" means here (operational definition)

A road is natural when a reviewer can answer *why* for each major bend or detour, from this list:

- It avoids steep slopes (walking effort follows a published hiking-speed model).
- It crosses rivers at shallow **fords** or **bridges**, not at random places.
- It stays out of flood-prone low ground and swamp.
- It avoids ambush-prone terrain (dense forest, enclosed valleys) and story-declared danger zones (bandit land, haunted ruins).
- It prefers staying close to settlements and watch points (guard coverage).
- It **reuses** existing roads, so the network has trunks and branches instead of parallel strands.

"Strange" is then testable: detour ratio too high, bends without a logged reason, river crossed outside a ford, and so on (`SPEC.md` §11).

## 6. Player-facing goals (GTA-like, 2D)

**[YOU]** Every pathway and every store exists on the map and has information.

- The map feels lived-in because geography has causes (the road avoids the Blackmarsh *because* the story says it floods and bandits hide there).
- Shops have names, owners, goods and a rumour or two, generated from structured facts about their town (not free-floating text).
- Travel between cities is a meaningful decision: the safe road is longer, the risky shortcut exists but is dangerous.

## 7. Non-goals for v1

- No 3D.
- No LLM drawing maps, tiles or paths.
- No cloud-LLM dependency.
- No real-time world generation while the player moves (generate, then play).
- No custom model training.
- No multiplayer.

## 8. Success criteria (measurable, to be calibrated)

| ID | Criterion | How we check |
|---|---|---|
| S1 | Same seed + same WorldSpec ⇒ byte-identical world files | Hash comparison in CI |
| S2 | 100% of river crossings on roads are at fords or bridges | Automated test over 50 seeds |
| S3 | Safest road exposes the traveller to clearly less risk than the shortest road, with a bounded detour | Metric table per road (`SPEC.md` §11) |
| S4 | Every road has an explanation record naming its decisive cost terms | Schema test |
| S5 | A 3B–8B local model produces a valid WorldSpec ≥ 95% of the time within 3 attempts | LLM eval harness (`SPEC.md` §6.5) |
| S6 | A human reviewer rates ≥ 80% of roads as "looks natural" on a blind review | Small review sheet, 20 roads |
| S7 | Vertical slice: walk from city A to city B on the generated road, enter a shop, read its info | Manual playtest |

## 9. Open questions

1. Is this for personal learning / open-source, or do you want to sell it? This decides whether GPL code can be copied (`docs/RESEARCH.md` §I).
2. Which 2D engine: Python (pygame/arcade) or Godot? (`SPEC.md` §14 keeps the data engine-neutral so this can wait.)
3. What hardware will the LLM run on (RAM/GPU)? This decides model size.
4. World scale: how many km across, and how many cities and villages?
5. Setting: fantasy-medieval (matches the available generators) or modern (GTA-like)? **This matters a lot** (see `docs/RESEARCH.md` §B: most open city generators are medieval or American-grid styles).
