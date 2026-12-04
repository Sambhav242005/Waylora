# SPEC — Story-to-World 2D

> Human design reference, **not** auto-loaded agent instructions. Code is the source of truth:
> `src/stw/core/schemas.py`, `src/stw/roads/cost.py`, `tests/`.
> Every number marked **(default)** was an initial value; calibrated values are pinned in
> `tests/test_agent_rules.py`.

---

## 1. Scope

In scope: Python pipeline that turns a premise into a world (terrain, rivers, settlements, roads, settlement layouts, shops) plus engine-neutral export files for a 2D game.
Out of scope for this spec: game-engine code, art, quest scripting.

Terms
- **WorldSpec:** validated, bounded JSON that is the *only* channel from the LLM into the generators.
- **Anchor:** a symbolic location (`N`, `NE`, … `CENTER`) the code resolves to coordinates.
- **Gate:** the point where a road meets a settlement boundary.
- **λ (lambda):** weight on risk in the road cost function. λ = 0 means pure travel time.

---

## 2. Architecture and data flow

| Stage | Name | Uses LLM? | Main output |
|---|---|---|---|
| S0 | Intake | no | premise, world size, master seed |
| S1 | Story Bible | **yes** | `story_bible.json` |
| S2 | WorldSpec compile | **yes** (extraction) + validator | `world_spec.json` (cached) |
| S3 | Terrain | no | `height.npy` |
| S4 | Hydrology and biomes | no | `rivers`, `flow_acc`, `biome`, `forest` |
| S5 | Settlement siting | no | `settlements.json` |
| S6 | Risk and cost fields | no | `risk_*.npy`, `friction.npy` |
| S7 | Road network | no | `roads.geojson`, `road_explain/*.json` |
| S8 | Settlement layouts and shops | partly (shop text) | `settlement_*.json`, `shops.json` |
| S9 | Export | no | engine-neutral bundle |

**Hard rule:** only S1, S2 and the shop text in S8 may call the LLM. All geometry stages are LLM-free.

---

## 3. Determinism and audit

### 3.1 Seeds
`stage_seed = int.from_bytes(sha256(f"{master_seed}:{stage_name}").digest()[:8], "big")`
Why: stages stay independent. Adding a random call in S5 must not change S3's terrain.

### 3.2 Run folder
```
runs/<run_id>/
  00_intake/        params.json
  01_story/         prompt.txt  raw_response.txt  story_bible.json  llm_meta.json
  02_worldspec/     world_spec.json  repairs.jsonl
  03_terrain/       params.json  height.npy  preview.png  hashes.json
  ...
  07_roads/         roads.geojson  road_explain/<road_id>.json  metrics.csv  decisions.jsonl
```
Every stage folder has:
- `params.json`: all inputs and the stage seed
- `decisions.jsonl`: one JSON object per decision, see 3.3
- `hashes.json`: SHA-256 of each output file
- `preview.png` where visual

### 3.3 Decision log line
```json
{"stage":"07_roads","road_id":"R3","step":"cross_river","at":[412,230],
 "reason":"ford","evidence":{"flow_acc":38,"ford_max":60},
 "alternatives_rejected":[{"at":[430,228],"why":"flow_acc 410 > ford_max 60"}]}
```
Why: a plain log says *what* happened; this says *why* and *what else was considered*. That is what you need to audit.

### 3.4 LLM calls
Log: model name and digest, options (temperature, seed), schema version, full prompt, raw response, validated object, every repair applied. Re-runs load the cached `world_spec.json`, they do not re-ask the LLM. (Even at temperature 0, output may differ across hardware or versions, so the cache is the source of truth.)

---

## 4. Coordinates and scale

### 4.1 World grid
`(row, col)` integer cells, origin top-left. **Defaults:** 1024 × 1024 cells, 100 m per cell (≈ 102 km across). Parameters live in `params.json`.

### 4.2 Settlement local frames
Each settlement layout uses its own metre-based frame, anchored to the world with `(world_x, world_y, rotation, scale)`.

### 4.3 Gates (the connector contract)
Every `SettlementLayout` exposes `gates: [{id, x, y, facing}]` in its local frame. Inter-settlement roads are routed **to a gate**, not to the settlement centre. The gate is chosen by lowest path cost from the other end.
Why: otherwise roads end at a point in the middle of a town and the two map scales do not join.

---

## 5. WorldSpec (LLM → code interface)

### 5.1 Design rules
- Shallow schema, short enums, bounded numbers (small models handle this better than deep nested JSON; see `docs/RESEARCH.md` §E).
- **No coordinates, no paths, no pixel values.** Only anchors, enums, 0–1 scores.
- Every numeric field has min and max. The validator clamps and logs the repair.

### 5.2 Schema (abridged)
```python
from typing import Literal
from pydantic import BaseModel, Field

Anchor = Literal["N","NE","E","SE","S","SW","W","NW","CENTER"]

class TerrainKnobs(BaseModel):
    land_fraction: float = Field(0.55, ge=0.30, le=0.80)
    roughness: float     = Field(0.5,  ge=0.1,  le=0.9)    # noise persistence
    scale: float         = Field(1.0,  ge=0.5,  le=2.0)    # base frequency multiplier
    river_density: float = Field(0.5,  ge=0.1,  le=1.0)

class Region(BaseModel):
    name: str = Field(max_length=40)
    kind: Literal["mountains","marsh","forest","plains","desert","coast","badlands"]
    anchor: Anchor
    radius_frac: float = Field(ge=0.05, le=0.30)
    strength: float    = Field(ge=0.0,  le=1.0)

class Settlement(BaseModel):
    name: str = Field(max_length=40)
    role: Literal["capital","port","market_town","mining_village","farming_village","fort","shrine"]
    size: Literal["village","town","city"]
    prefers: Literal["coast","river","hills","plains","any"] = "any"

class Hazard(BaseModel):
    name: str = Field(max_length=40)
    kind: Literal["bandits","wolves","flood","haunted","plague","war_band"]
    anchor: Anchor
    radius_frac: float = Field(ge=0.03, le=0.25)
    severity: float    = Field(ge=0.0,  le=1.0)

class WorldSpec(BaseModel):
    title: str = Field(max_length=60)
    setting: Literal["fantasy_medieval","low_fantasy","modern"]
    terrain: TerrainKnobs
    regions:     list[Region]     = Field(max_length=8)
    settlements: list[Settlement] = Field(min_length=3, max_length=20)
    hazards:     list[Hazard]     = Field(max_length=8)
    safety_preference: float = Field(0.6, ge=0.0, le=1.0)   # maps to λ
```

### 5.3 Compilation (code, not LLM)
- Anchor → coordinate: 3×3 compass grid cell centre + seeded jitter (±1/12 of world width).
- Region → Gaussian mask added to the height noise before sea-level thresholding. Example: `mountains` adds positive bias, `marsh` flattens and lowers near sea level.
- Hazard → Gaussian-falloff raster `hazard[x,y] = severity · exp(-(d/r)²)`.
- `safety_preference` → a **multiplier** on the per-class λ values in §9.4, from ×0.5 (at 0.0) to ×1.5 (at 1.0), linear **(default)**. λ = 0 is never produced by the story. It is reserved for the "shortest path" comparison run used in the explanation records (§10.6).
Why: the story controls the noise through *masks and knobs* that code applies. That is exactly "AI controls the noise map" without the AI touching pixels.

---

## 6. LLM interface

### 6.1 Runtime
Ollama (local) with `format=<JSON schema>`: this applies constrained decoding so output matches the schema. Community write-ups report much higher JSON validity this way, and also note some models honour the schema less reliably, so **test each model** (`docs/RESEARCH.md` §E).

```python
import ollama
from pydantic import ValidationError

def ask(model: str, system: str, user: str, schema_cls, seed: int, temp: float):
    # temp ≈ 0.7 for the story step, ≈ 0.0–0.2 for the extraction step (see 6.2)
    resp = ollama.chat(
        model=model,
        messages=[{"role":"system","content":system},{"role":"user","content":user}],
        format=schema_cls.model_json_schema(),
        options={"temperature": temp, "seed": seed},
    )
    return schema_cls.model_validate_json(resp.message.content)  # raises ValidationError
```

### 6.2 Two-step prompting
1. **Story Bible** (creative, free-ish): premise, tone, 3–6 factions, 5–12 places, 3–6 dangers, one-line history.
2. **Extraction to WorldSpec** (mechanical): read the bible, fill the schema. Low temperature.
Why: creativity and format-following compete inside a small model. Splitting them lets step 1 be creative and step 2 be strict.

### 6.3 Validate → repair → retry → fallback
1. Pydantic validation.
2. Clamp numbers; truncate names; drop unknown enum values (log each as a repair).
3. Retry up to 3 times with the validation error appended.
4. If still invalid, use a default WorldSpec template and mark the run `llm_fallback=true`.

### 6.4 What the LLM may and may not do
| May | May not |
|---|---|
| Invent names, roles, history, hazard types | Output coordinates, pixel values, paths, tile grids |
| Pick enums and 0–1 scores | Change schema, add fields, execute code |
| Narrate from explanation records | Invent geography not in the records |

LLM output is **untrusted input**. It is never executed or interpolated into code or file paths.

### 6.5 LLM eval harness
- 30 premises × candidate models (3B–8B) × 3 seeds.
- Metrics: schema-valid first try, valid within 3 tries, clamp count, hazard/region count within bounds, latency, name uniqueness.
- Pass threshold S5: ≥ 95% valid within 3 tries.
- Candidates to test (from `docs/RESEARCH.md` §E): Qwen3 4B, Gemma 4 E4B, Phi-4-mini, Llama 3.2 3B.

---

## 7. Terrain and hydrology (S3–S4)

### 7.1 Terrain
Input: `TerrainKnobs`, regions, stage seed.
Operation: fractal Brownian motion (sum of octaves of simplex-type noise): `h = Σ persistence^i · noise(freq·lacunarity^i · p)`. Add region masks. Normalise to [0,1]. Sea level = quantile giving `land_fraction`. **(defaults:** 6 octaves, lacunarity 2.0.)
Output: `height.npy`, preview.
Why: noise is cheap, controllable and seedable, and its few parameters are what the LLM can safely steer.
Audit: histogram and land fraction within ±2% of target.

### 7.2 Depression handling and flow
Operation: fill pits (priority-flood style), D8 flow direction, flow accumulation by processing cells from high to low.
Why: without pit filling, water gets stuck and rivers end in the middle of land.
Audit: every river cell's downstream path reaches the sea or a lake; no river flows uphill.

### 7.3 Rivers, ford map
- `river = flow_acc ≥ T_river` where T depends on `river_density`.
- `ford_ok = river & (flow_acc ≤ T_ford)` **(default T_ford = 0.15 × T_river-max-nearby; calibrate)** and slope low.
Why: wide, deep, fast water (high accumulation) is not wadable; small streams are. This gives roads a physical reason to cross at specific places.

### 7.4 Biomes and forest density
Simple temperature (latitude + height) and moisture (distance to water + noise) → biome enum. `forest_density` ∈ [0,1] from biome and noise.

---

## 8. Settlement siting (S5)

Score per candidate cell: `site = w1·flat + w2·water_access + w3·defensibility + w4·fertility + w5·role_match − w6·hazard`.
- `flat`: low slope; `water_access`: near river/coast; `defensibility`: local high ground; `fertility`: plains/moist biomes.
- Role preferences from `Settlement.prefers` (e.g., `port` needs coast).
- Place the largest first; enforce minimum spacing (default 6–10 cells between towns, scaled by size).
Why: real settlements sit where land is usable and defensible; roads then connect meaningful places.
Audit: every settlement stores its score breakdown in `decisions.jsonl`; no settlement is on water or inside a hazard with severity > 0.8.

---

## 9. Safety model (S6): the heart of "safest, not shortest"

### 9.1 Layers (all rasters in [0,1] unless stated)
| Layer | Meaning | Formula (default, to calibrate) |
|---|---|---|
| `slope` | gradient magnitude, `dh/dx` (dimensionless) | finite differences on height scaled to metres |
| `flood_risk` | low ground near rivers | `exp(-(h − h_nearest_river)/h0)` using nearest-river elevation from a distance transform with indices |
| `ambush_risk` | places an attacker can hide | `0.6·forest_density + 0.4·enclosure`, `enclosure` = (max height in radius R − h) normalised |
| `hazard` | story-declared danger | from compiled hazards (§5.3), combined by max |
| `guard_coverage` | protected by settlements and forts | `exp(-d/d_guard)` from nearest settlement/fort, weighted by size |
| `risk_raw` | combined danger | `1 − (1−flood)(1−ambush)(1−hazard)` (probabilistic OR) |
| `risk_eff` | risk after guards | `risk_raw · (1 − 0.6·guard_coverage)` |

Why probabilistic OR: any single serious danger should make a cell risky, and risks should not simply add past 1.

### 9.2 Walking time (effort)
Tobler's hiking function: `W = 6·exp(−3.5·|S + 0.05|)` km/h, with `S = dh/dx` in the direction of travel (flat ground ≈ 5 km/h). Off-path travel is slower by a factor of about 0.6.
```python
def tobler_kmh(S):                 # S signed slope in direction of travel
    return 6.0 * np.exp(-3.5 * np.abs(S + 0.05))
OFFPATH = 0.6                      # off-road speed factor (published rule of thumb)
```

### 9.3 Terrain friction multipliers (default)
Grass/plains 1.0 · light forest 1.3 · dense forest 1.8 · hills 1.2 · swamp 3.0 · desert/snow 2.0 · river (non-ford) **impassable** · ford 1.5 · lake/sea **impassable** · cliff (slope above limit) **impassable**.

### 9.4 Step cost
```python
def step_cost(d_km, S, friction, risk_eff, lam, on_road):
    speed = tobler_kmh(S) * (1.0 if on_road else OFFPATH)
    hours = d_km / speed
    return hours * friction * (1.0 + lam * risk_eff)
```
`lam` by road class (calibrated, pinned in `tests/test_agent_rules.py`): highway 9 · road 7 · trail 4. Trails take more risk and steeper ground; highways avoid both.
Why this shape: time is the base (people do care about effort), and risk **inflates** the time of a step. A risk-free step costs exactly its travel time, so λ = 0 gives the fastest path and larger λ buys safety with detours. Costs stay positive, which path algorithms require.

### 9.5 Crossing and barriers
- Impassable cells are **masks**, not "big numbers". A test must prove no route enters them (see Phase 2 risks in `PLAN.md`).
- Bridges: allowed for classes ≥ road at `ford_ok = False` river cells, with an extra fixed cost **(default: 3 h-equivalent)** and only where the river is narrow enough (accumulation below a bridge limit).

---

## 10. Road network (S7)

### 10.1 Candidate edges
Build a sparse proximity graph over settlements (Delaunay triangulation, then prune long edges that are shortcut by two shorter ones). Importance `I(a,b) = pop_a · pop_b / d(a,b)²` (gravity-style).
Why: connecting every pair is unrealistic and makes spaghetti. A pruned proximity graph gives plausible neighbours.

### 10.2 Order
Route edges in **descending importance**. The first roads become trunks.

### 10.3 Routing with reuse
For each edge: compute least-cost path from gate to gate over the cost field. After accepting the road, set `on_road = True` on its cells, so later roads see speed ×1.0 there instead of ×0.6 (a 1/0.6 ≈ 1.67× advantage). They merge into existing roads where that is genuinely cheaper.
Why: this gives trunk-and-branch networks and junctions without a special merge algorithm, and the reuse strength comes from a published speed factor instead of a made-up discount.

### 10.4 Routing implementation options
| Option | Pros | Cons | Use when |
|---|---|---|---|
| `skimage.graph.route_through_array` on a cost raster | Fast, tiny code | Cost is per cell (no uphill/downhill asymmetry); 8-neighbour grid bias | Phase 2 spike, v0 |
| Custom Dijkstra/A* with directional cost (numba or heapq) | Exact Tobler asymmetry; 16-neighbour moves | More code | Phase 3 |
| Fast-marching method + gradient descent | Reduces grid bias | Extra dependency; direction handling harder | If paths still look jagged |

### 10.5 Post-processing
1. Simplify (Douglas–Peucker, tolerance ≈ 1.5 cells).
2. Smooth (Chaikin or Catmull-Rom).
3. **Re-validate:** smoothed line must not enter impassable cells; if it does, snap back or reduce smoothing.

### 10.6 Explanation record (`road_explain/<id>.json`)
```json
{
 "road_id": "R3", "from": "Ashford", "to": "Greywater", "class": "road", "lambda": 4.0,
 "length_km": 41.2, "euclid_km": 29.8, "detour_ratio": 1.38,
 "risk_exposure": {"safest": 3.1, "shortest": 9.4},
 "divergences": [
   {"segment": [[210,300],[260,340]], "extra_km": 6.3,
    "decisive_terms": {"hazard:Blackmarsh": 0.61, "flood_risk": 0.27, "slope": 0.12},
    "note": "bypasses marsh with severity 0.8"},
   {"waypoint": [412,230], "reason": "ford", "flow_acc": 38}
 ],
 "reuse_ratio": 0.35
}
```
`divergences` are computed by routing the same pair at λ = 0 and comparing: where the two paths split, sum each cost term along both branches. The largest deltas are the "decisive terms".
Why: this is the audit artefact. It also feeds the LLM narrator, so lore lines come from real map facts.

### 10.7 Alternatives to compare later (experiments, not v1)
- Hierarchical road networks with Steiner junctions (Galin et al. 2011).
- Physarum-style adaptive networks that balance cost, efficiency and fault tolerance (Tero et al. 2010).
See `docs/RESEARCH.md` §C.

---

## 11. Natural-ness metrics and acceptance (defaults)

| Metric | Definition | Initial target |
|---|---|---|
| Detour ratio | path length / straight-line distance | ≤ 2.0 (highway/road), ≤ 3.0 (trail) |
| Risk exposure ratio | Σ(length·risk_eff) safest / shortest | ≤ 0.7 when shortest exposure is non-trivial |
| Max slope on path | steepest smoothed segment | ≤ 12° road, ≤ 25° trail |
| Ford compliance | river crossings at ford/bridge | 100% |
| Barrier violations | cells inside impassable mask | 0 |
| Reuse ratio | fraction of a road on earlier roads | ≥ 0.3 average for ≥ 6 settlements |
| Unexplained bends | bends above angle threshold with no logged cause | 0 |
| Connectivity | graph connected | true |

A failed metric blocks the run (or flags it) and points to the explanation record of the offending road.

---

## 12. Settlement layout contract (S8)

```python
class Gate(BaseModel):  id: str; x: float; y: float; facing: float      # local metres, degrees
class Building(BaseModel):
    id: str; footprint: list[tuple[float,float]]
    kind: Literal["house","shop","tavern","smithy","temple","market","warehouse","guard"]
    entrance: tuple[float,float]
class SettlementLayout(BaseModel):
    settlement: str; bounds: list[tuple[float,float]]
    streets: list[list[tuple[float,float]]]; buildings: list[Building]; gates: list[Gate]
    anchor: dict        # world_x, world_y, rotation, scale
```
**Adapters** convert whichever generator we use into this shape. Generator choice is a Phase 5 decision (`docs/RESEARCH.md` §H).

### 12.1 Shops and POIs
For each `Building.kind` in {shop, tavern, smithy, market}: LLM fills
```python
class ShopProfile(BaseModel):
    name: str = Field(max_length=40); owner: str = Field(max_length=40)
    goods: list[str] = Field(max_length=6); price_tier: Literal["poor","fair","rich"]
    hours: str = Field(max_length=30); rumour: str = Field(max_length=140)
```
Input facts: settlement name, size, role, nearby hazards, nearby road names. Batch several shops per call; cache by hash. Fallback: name tables and templates.
Why: grounding in facts keeps shops consistent with the world, and caching keeps it cheap with a small model.

---

## 13. Export (S9)
Engine-neutral:
- Rasters: PNG (preview), `.npy` (data).
- Vectors: GeoJSON-style files for roads, rivers, settlement polygons, gates.
- Metadata: `world_spec.json`, `settlements.json`, `shops.json`, `road_explain/`.
Why: the engine decision (Python vs Godot) stays open, and any engine can read these formats.

---

## 14. Testing

- **Unit:** noise determinism, flow accumulation on toy grids, Tobler values, cost monotonicity (more risk ⇒ never cheaper).
- **Property tests over seeds (50):** no barrier violations, fords only, connected network, hashes stable.
- **Golden images:** previews for 3 fixed seeds; reviewed by eye on change.
- **LLM eval:** §6.5, run on every model or prompt change.
- **Ablation tests:** switch off reuse, risk, fords; metrics must get worse (proves each term matters).

## 15. Performance budget (defaults)
1024² grid: terrain + hydrology < 10 s; one A→B route < 2 s (numba or skimage); full network of 12 settlements < 60 s; LLM story < 2 min on a laptop-class model. Measure and adjust.

## 16. Open issues
1. Setting (modern vs fantasy) decides the city-generator choice.
2. Engine choice.
3. Hardware, therefore model size.
4. Calibration of every **(default)** number against your taste, via the blind review in PLAN Phase 7.
5. Licence decision (personal/open-source vs commercial).
